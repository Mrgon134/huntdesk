import type { BugType, Finding, RankedLead, RateLimitWindow, ScanRunData } from "./types";

const DEFAULT_WAIT_MS = 15 * 60 * 1000;

export function hostOf(value: string | undefined): string {
  if (!value) return "";
  try {
    return new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function parseRetryAfter(value: string | undefined, now = Date.now()): number | null {
  if (!value) return null;
  const raw = value.trim();
  if (/^\d+(?:\.\d+)?$/.test(raw)) return now + Number(raw) * 1000;
  const date = Date.parse(raw);
  return Number.isFinite(date) ? date : null;
}

export function mergeRateLimits(a: RateLimitWindow[] = [], b: RateLimitWindow[] = []): RateLimitWindow[] {
  const map = new Map<string, RateLimitWindow>();
  for (const item of [...a, ...b]) {
    const prev = map.get(item.host);
    if (!prev) {
      map.set(item.host, item);
      continue;
    }
    const prevEnd = prev.retryAt ?? prev.observedAt + DEFAULT_WAIT_MS;
    const end = item.retryAt ?? item.observedAt + DEFAULT_WAIT_MS;
    if (end >= prevEnd) map.set(item.host, item);
  }
  return [...map.values()];
}

export function leadKey(lead: RankedLead): string {
  return String(lead.target) + "|" + String(lead.title);
}

const LM = /\b429\b|rate[ -]?limit(?:ed|ing|s)?\b|retry[ -]after|too many requests/i;

function textIsLimited(text: string): boolean {
  if (!LM.test(text)) return false;
  if (/\b(?:no|not|without)\s+(?:any\s+)?(?:rate[ -]?limit(?:ed|ing)?|429)\b/i.test(text)) return false;
  return true;
}

function durationFromText(text: string): number | null {
  const retry = text.match(/retry[ -]after["'\s:=]+(\d+)/i);
  if (retry) return Number(retry[1]) * 1000;
  const hours = text.match(/(?:~|≈|about\s+)?(\d+(?:\.\d+)?)\s*[- ]?\s*(?:hours?|hrs?|h)\b/i);
  if (hours && textIsLimited(text)) return Number(hours[1]) * 3600_000;
  const minutes = text.match(/(\d+(?:\.\d+)?)\s*[- ]?\s*(?:minutes?|mins?|m)\b/i);
  if (minutes && textIsLimited(text)) return Number(minutes[1]) * 60_000;
  const seconds = text.match(/(\d+(?:\.\d+)?)\s*[- ]?\s*(?:seconds?|secs?)\b/i);
  if (seconds && textIsLimited(text)) return Number(seconds[1]) * 1000;
  return null;
}

export function collectRateLimits(scan: ScanRunData, savedAt?: number, now = Date.now()): Array<RateLimitWindow & { end: number }> {
  const base = savedAt ?? now;
  const found: RateLimitWindow[] = [...(scan.coverage?.rateLimits ?? [])];

  // When structured data exists, text-only legacy inference still helps if an older
  // session is continued. Prefer structured windows for the same host.
  const structured = new Set(found.map((r) => r.host));
  for (const lead of scan.rankedLeads ?? []) {
    if (!lead) continue;
    const text = [lead.title, lead.reason, lead.nextStep].filter(Boolean).join(" ");
    if (!textIsLimited(text)) continue;
    const own = hostOf(lead.target);
    const duration = durationFromText(text);
    const hosts = new Set<string>();
    if (own) hosts.add(own);
    // Include other hosts only when the sentence says those hosts returned a rate limit.
    for (const sentence of text.split(/\.\s+|\n/)) {
      const match = sentence.match(/(.*?)\b(?:returned|returns|responded with|gave|got|received)\s+(?:an?\s+)?(?:http\s*)?429\b/i);
      if (!match) continue;
      const mentioned: string[] = match[1].toLowerCase().match(/[a-z0-9-]+(?:\.[a-z0-9-]+)+/g) ?? [];
      for (const h of scan.coverage?.hostsCovered ?? []) {
        if (mentioned.includes(h.toLowerCase())) hosts.add(h.toLowerCase());
      }
    }
    for (const host of hosts) {
      if (structured.has(host)) continue;
      found.push({
        host,
        observedAt: base,
        retryAt: duration != null ? base + duration : null,
      });
    }
  }

  for (const call of scan.toolCalls ?? []) {
    const blob = [call.label, call.summary, call.httpStatus === 429 ? "HTTP 429" : ""].filter(Boolean).join(" ");
    const is429 = call.httpStatus === 429 || /(?:→|->|HTTP\s*|status[: ]+)\s*429\b|\b429\b.*too many/i.test(blob);
    if (!is429) continue;
    const urls = [...`${call.request ?? ""}\n${call.label}`.matchAll(/https?:\/\/[^\s)\]"']+/gi)].map((m) => m[0]);
    const host = hostOf(urls[0]);
    if (!host || structured.has(host)) continue;
    const duration = durationFromText([call.summary, call.responseExcerpt, call.detail].filter(Boolean).join(" "));
    found.push({ host, observedAt: base, retryAt: duration != null ? base + duration : null });
  }

  // Older saved scans may mention the website-wide window on only one lead.
  const knownEnd = found.reduce<number | null>(
    (max, r) => (r.retryAt != null && (max == null || r.retryAt > max) ? r.retryAt : max),
    null,
  );
  if (knownEnd != null) {
    for (let i = 0; i < found.length; i += 1) {
      if (found[i].retryAt == null && !structured.has(found[i].host)) {
        found[i] = { ...found[i], retryAt: knownEnd };
      }
    }
  }

  return mergeRateLimits([], found)
    .map((r) => ({ ...r, end: r.retryAt ?? r.observedAt + DEFAULT_WAIT_MS }))
    .filter((r) => r.end > now);
}

const priorityRank = { high: 0, medium: 1, low: 2 } as const;
const severityRank = { critical: 0, high: 1, medium: 2, low: 3, info: 4 } as const;

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      Number(Boolean(b.reportWorthy)) - Number(Boolean(a.reportWorthy)) ||
      (severityRank[a.severity] ?? 9) - (severityRank[b.severity] ?? 9),
  );
}

export function analyzeNextStep(scan: ScanRunData, savedAt?: number, now = Date.now()) {
  const rateLimits = collectRateLimits(scan, savedAt, now);
  const blocked = new Map(rateLimits.map((r) => [r.host, r]));
  const leads = (scan.rankedLeads ?? [])
    .filter((l): l is RankedLead => Boolean(l && typeof l === "object"))
    .map((lead, index) => ({ lead, index }))
    .sort((a, b) => (priorityRank[a.lead.priority] ?? 3) - (priorityRank[b.lead.priority] ?? 3) || a.index - b.index)
    .map((x) => x.lead);
  const chased = new Set(scan.chasedLeads ?? []);
  const available = leads.filter((l) => !blocked.has(hostOf(l.target)));
  const fresh = available.filter((l) => !chased.has(leadKey(l)));
  const unblocked = fresh.length ? fresh : available;
  const nextLead = unblocked[0] ?? null;
  const top = leads[0] ?? null;
  const topBlocked = Boolean(top && blocked.has(hostOf(top.target)));
  const relevantLimits = topBlocked && top ? [blocked.get(hostOf(top.target))!] : rateLimits;
  const waitUntil = relevantLimits.length ? Math.max(...relevantLimits.map((r) => r.end)) : null;
  const earliest = rateLimits.length ? Math.min(...rateLimits.map((r) => r.end)) : null;
  const findings = sortFindings(scan.findings ?? []);

  let verdict: string;
  let kind: "bugs" | "leads" | "limited" | "empty";
  if (findings.length > 0) {
    kind = "bugs";
    verdict =
      findings.length === 1
        ? "🐞 Found 1 likely bug — here's the top one"
        : `🐞 Found ${findings.length} likely bugs — here's the top one`;
  } else if (rateLimits.length > 0 && available.length === 0) {
    kind = "limited";
    verdict = "Scan was rate-limited, need to retry later";
  } else if (leads.length > 0) {
    kind = "leads";
    verdict = `No confirmed bug yet, but ${leads.length} promising lead${leads.length === 1 ? "" : "s"} to chase`;
  } else if (rateLimits.length > 0) {
    kind = "limited";
    verdict = "Scan was rate-limited, need to retry later";
  } else {
    kind = "empty";
    verdict = "No confirmed bug or new leads yet";
  }

  return { rateLimits, leads, available, nextLead, topBlocked, waitUntil, earliest, findings, verdict, kind };
}

export function formatWait(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

const JARGON =
  /idor|bola|xss|csrf|ssrf|sqli|sql injection|cve|uuid|personid|graphql|openapi|swagger|\bapi\b|endpoint|\bgcs\b|\bs3\b|bucket|chunk|manifest|payload|traversal|unauthenticated|cross[- ]tenant|tenant|cors|csp|header|token|jwt|oauth|\/.env|\.git|robots\.txt|[a-z]+_[a-z]+|[a-z]+[A-Z][A-Za-z]*|https?:\/\/|\{\}|`|```/i;

export function plainLeadAction(lead: RankedLead): string {
  const supplied = typeof lead.plainLanguage === "string" ? lead.plainLanguage.trim().replace(/[.!]+$/, "") : "";
  if (supplied && supplied.length <= 110 && !JARGON.test(supplied)) {
    return supplied.charAt(0).toLowerCase() + supplied.slice(1);
  }
  const title = `${lead.title ?? ""} ${lead.target ?? ""}`;
  const all = `${title} ${lead.reason ?? ""}`;

  const rules: Array<[RegExp, string]> = [
    [/r[ée]sum[ée]s?|\bcv\b|curriculum vitae/i, "check if applicant resumes are exposed"],
    [/open[ -]?redirect|redirect/i, "check if links can send visitors to unsafe websites"],
    [/company[_ ]?uuid|person[_ ]?uuid|cross[ -]?tenant|other (?:compan|user|account)|another (?:compan|user|account)/i, "check if one user can see another user's information"],
    [/dashboard route chunks|route chunks|js chunks|manifest|javascript bundle|\bbundles?\b/i, "look through the website's files for parts we haven't checked"],
    [/bucket|gcs|google cloud storage|\bs3\b|directory listing|storage/i, "check if the website's stored files are publicly visible"],
    [/account[ -]?disabled|disabled account|disabled user/i, "check if disabled accounts can still use the website"],
    [/application flow|job application|applicant|career/i, "check if other people's job applications are protected"],
    [/\.env|\.git|exposed|backup|secret|swagger|openapi/i, "check if the website left private files or passwords exposed"],
    [/cors/i, "check if other websites can read this website's data"],
    [/password|forgot|reset/i, "check how safely the website handles password resets"],
    [/login|sign[ -]?in|auth|session|cookie/i, "check if the website's sign-in process is safe"],
    [/upload|\bfiles?\b/i, "check if uploaded files are kept private"],
    [/xss|cross[ -]site scripting/i, "check if the website could let attackers show harmful content"],
    [/idor|access[ -]?control|authori[sz]ation|privilege/i, "check if people can access information they shouldn't"],
    [/payment|billing|checkout/i, "check if payment information is protected"],
    [/\/me\b|profile|personal data/i, "check if personal account details are protected"],
  ];
  for (const [re, text] of rules) if (re.test(title)) return text;
  for (const [re, text] of rules) if (re.test(all)) return text;

  const clean = (lead.title ?? "").replace(/[\x60"'()]/g, "").trim();
  if (clean && clean.length <= 90 && !JARGON.test(clean)) {
    return clean.charAt(0).toLowerCase() + clean.slice(1);
  }
  return "investigate the most promising clue";
}

const BUG_WORDS: Partial<Record<BugType, string>> = {
  xss: "Harmful content could be shown to visitors on this website",
  idor: "A user may be able to see or change another user's information",
  ssrf: "The website may be tricked into contacting other servers",
  sqli: "The website's database could be exposed through unsafe input",
  "auth-bypass": "Someone may be able to use the website without proper permission",
  csrf: "Another website may be able to trigger actions as a signed-in user",
  "open-redirect": "A link on this website may send visitors to an unsafe website",
  "info-disclosure": "The website may be showing information that should stay private",
  "business-logic": "A feature on this website may be misused",
  misconfig: "Some of the website's safety settings need attention",
};

export function plainFinding(f: Finding): string {
  const supplied = typeof f.plainLanguage === "string" ? f.plainLanguage.trim() : "";
  if (supplied && !JARGON.test(supplied)) return supplied.slice(0, 240);
  const layman = typeof f.layman === "string" ? f.layman.trim() : "";
  if (layman && layman.length <= 240 && !JARGON.test(layman)) return layman;
  if (f.bugType && BUG_WORDS[f.bugType]) return BUG_WORDS[f.bugType]!;
  if (f.title && !JARGON.test(f.title)) return f.title;
  return "The scan found evidence of a security problem on this website";
}
