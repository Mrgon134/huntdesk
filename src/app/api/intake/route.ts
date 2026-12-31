import { parseProgramPaste } from "@/lib/intake";
import { domainFromInput } from "@/lib/program";
import { describeModel } from "@/lib/providers";
import { OSINT_HOSTS, SafeFetchError, safeFetch } from "@/lib/safe-fetch";
import { callServerLlm, extractJsonObject, type ServerLlmSettings } from "@/lib/server-llm";

export const maxDuration = 300;

type IntakeRequest = {
  rawText?: string;
  url?: string;
  settings?: ServerLlmSettings;
};

type LlmExtractedScope = {
  programName?: string;
  inScope?: string[];
  outOfScope?: string[];
  rules?: string[];
  bountySummary?: string;
  submitContact?: string;
  candidateNote?: string;
};

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchCrtshCandidates(apex: string): Promise<string[]> {
  try {
    const res = await safeFetch(`https://crt.sh/?q=${encodeURIComponent(`%.${apex}`)}&output=json`, {
      allowHosts: OSINT_HOSTS,
      timeoutMs: 6500,
      maxBytes: 600_000,
    });
    if (res.status >= 400) return [];
    const rows = JSON.parse(res.body) as Array<{ name_value?: string }>;
    const set = new Set<string>();
    for (const row of rows.slice(0, 350)) {
      for (const item of (row.name_value ?? "").split(/\s+/)) {
        const host = item.replace(/^\*\./, "").trim().toLowerCase();
        if (host && (host === apex || host.endsWith(`.${apex}`)) && !host.includes("*")) {
          set.add(host);
        }
      }
    }
    return [...set].sort().slice(0, 40);
  } catch {
    return [];
  }
}

export async function POST(request: Request) {
  let payload: IntakeRequest;
  try {
    payload = (await request.json()) as IntakeRequest;
  } catch {
    return Response.json({ ok: false, error: "Invalid intake request." }, { status: 400 });
  }

  const rawText = (payload.rawText ?? "").trim();
  const settings = payload.settings;
  if (!settings?.apiKey?.trim() || !settings.baseUrl?.trim() || !settings.model?.trim()) {
    return Response.json(
      { ok: false, needsKey: true, error: "Add an API key in Settings to run live program intake and scanning." },
      { status: 400 },
    );
  }

  const parsed = parseProgramPaste(rawText || payload.url || "");
  const targetUrl = payload.url?.trim() || parsed.link || (parsed.domain ? `https://${parsed.domain}` : "");
  const apex = domainFromInput(targetUrl || parsed.domain || "");

  if (!targetUrl && !apex) {
    return Response.json(
      { ok: false, error: "Could not find a program link or domain. Include the program URL or domain." },
      { status: 400 },
    );
  }

  // 1. Fetch the program page server-side + fetch crt.sh candidates in parallel
  const [pageResult, crtCandidates] = await Promise.all([
    targetUrl
      ? safeFetch(targetUrl, { timeoutMs: 8000, maxBytes: 300_000 })
          .then((res) => ({
            ok: true as const,
            url: res.url,
            status: res.status,
            text: stripHtml(res.body).slice(0, 12_000),
          }))
          .catch((err) => ({
            ok: false as const,
            url: targetUrl,
            status: 0,
            error: err instanceof SafeFetchError ? err.message : "Could not fetch program page",
            text: "",
          }))
      : Promise.resolve({ ok: false as const, url: "", status: 0, error: "No URL", text: "" }),
    apex ? fetchCrtshCandidates(apex) : Promise.resolve([] as string[]),
  ]);

  // 2. Ask the user's LLM to extract accurate in-scope / out-of-scope / rules
  const systemPrompt = `You are HuntDesk's bug bounty scope analyst.
Given a pasted bug bounty post and (if fetched) the official program page text, extract ONLY the real, explicitly stated scope and rules.

CRITICAL RULES:
- Return ONLY a valid JSON object with keys: programName (string), inScope (string[]), outOfScope (string[]), rules (string[]), bountySummary (string), submitContact (string), candidateNote (string).
- Put ONLY hosts/URLs/wildcards that genuinely match the stated program scope into inScope (e.g. apex domain, www, explicit product subdomains like dashboard/app/api if confirmed or mentioned).
- NEVER auto-include random customer or tenant subdomains (for example customer career sites like 10xfactory.betterteam.com or 110grill.betterteam.com) in inScope. Mention them in outOfScope or candidateNote as unconfirmed tenant subdomains.
- Keep inScope clean hostnames or URLs (e.g. "betterteam.com", "www.betterteam.com"). Do not invent hosts that are not justified.
- Keep rules concise (3-6 short bullets max).`;

  const userPrompt = [
    "=== USER PASTE ===",
    rawText || "(none)",
    "",
    pageResult.ok
      ? `=== FETCHED PROGRAM PAGE (${pageResult.url}, HTTP ${pageResult.status}) ===\n${pageResult.text}`
      : `=== FETCHED PROGRAM PAGE ===\nCould not fetch ${targetUrl}: ${pageResult.error}`,
    "",
    crtCandidates.length
      ? `=== CRT.SH DISCOVERED SUBDOMAINS (UNCONFIRMED CANDIDATES ONLY) ===\n${crtCandidates.slice(0, 30).join(", ")}`
      : "=== CRT.SH DISCOVERED SUBDOMAINS ===\n(none)",
  ].join("\n");

  let extracted: LlmExtractedScope | null = null;
  try {
    const llmRes = await callServerLlm({
      settings,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.1,
      maxTokens: 8192,
      timeoutMs: 260_000,
    });
    extracted = extractJsonObject<LlmExtractedScope>(llmRes.text);
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "LLM failed to extract program scope." },
      { status: 502 },
    );
  }

  const fallbackInScope = apex ? [apex, `www.${apex}`] : [];
  const rawInScope = (extracted?.inScope ?? [])
    .map((s) => String(s).trim().toLowerCase())
    .filter(Boolean);
  const inScope = [...new Set(rawInScope.length ? rawInScope : fallbackInScope)].slice(0, 12);
  const inScopeSet = new Set(inScope.map((h) => h.replace(/^https?:\/\//, "").split("/")[0]));

  // Subdomains from crt.sh NOT in confirmed inScope stay strictly as unconfirmed candidates
  const candidateSubdomains = crtCandidates.filter((h) => !inScopeSet.has(h)).slice(0, 30);
  const outOfScope = (extracted?.outOfScope ?? []).map((s) => String(s).trim()).filter(Boolean).slice(0, 12);
  const rules = (extracted?.rules ?? []).map((s) => String(s).trim()).filter(Boolean).slice(0, 8);

  const modelMeta = describeModel(settings.model, settings.provider);

  return Response.json({
    ok: true,
    programName: extracted?.programName || parsed.name || apex || "Program",
    fetchedUrl: pageResult.url || targetUrl,
    fetchedStatus: pageResult.ok ? pageResult.status : undefined,
    fetchedOk: pageResult.ok,
    bountySummary: extracted?.bountySummary || parsed.bountySummary || "",
    submitContact: extracted?.submitContact || parsed.submitEmail || parsed.submitUrl || targetUrl,
    link: targetUrl,
    inScope,
    outOfScope,
    rules,
    candidateSubdomains,
    candidateNote:
      extracted?.candidateNote ||
      (candidateSubdomains.length
        ? "Discovered via crt.sh as unconfirmed candidates (some may be customer/tenant subdomains). They will NOT be scanned unless you explicitly confirm them."
        : ""),
    model: {
      id: modelMeta.id,
      name: modelMeta.name,
      provider: modelMeta.provider,
      variant: modelMeta.variant,
      type: modelMeta.type,
      typeLabel: modelMeta.typeLabel,
    },
  });
}
