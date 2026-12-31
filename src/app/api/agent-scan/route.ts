import { cvssFor } from "@/lib/cvss";
import { createId } from "@/lib/ids";
import { describeModel } from "@/lib/providers";
import { CoverageTracker, SERVER_SCAN_TOOL_SCHEMAS, executeScanTool } from "@/lib/scan-tools";
import { extractHosts, parseScopeLines } from "@/lib/scope";
import { callServerLlm, extractJsonObject, type ServerChatMessage, type ServerLlmSettings } from "@/lib/server-llm";
import { BUG_TEMPLATES } from "@/lib/templates";
import type { BugType, Finding, ProgramScope, RankedLead, ScanPhase, Severity } from "@/lib/types";

export const maxDuration = 300;

type AgentScanRequest = {
  program?: ProgramScope;
  authorized?: boolean;
  settings?: ServerLlmSettings;
  userNotes?: string;
};

type LlmFinalReport = {
  summaryMarkdown?: string;
  findings?: Array<{
    title: string;
    severity: Severity;
    bugType?: BugType;
    asset: string;
    summary: string;
    steps: string;
    impact?: string;
    remediation?: string;
    evidenceRequest?: string;
    evidenceResponse?: string;
  }>;
  rankedLeads?: RankedLead[];
  nextManualTests?: string[];
};

function phaseForTool(tool: string): ScanPhase {
  if (tool === "dns_resolve" || tool === "crtsh_subdomains" || tool === "crawl_well_known" || tool === "tech_fingerprint") {
    return "recon";
  }
  if (
    tool === "js_extract_endpoints" ||
    tool === "check_exposed_paths" ||
    tool === "check_security_posture" ||
    tool === "check_open_redirect" ||
    tool === "http_fetch"
  ) {
    return "probing";
  }
  return "probing";
}

function buildFinding(raw: NonNullable<LlmFinalReport["findings"]>[number]): Finding {
  const bugType: BugType = raw.bugType && raw.bugType in BUG_TEMPLATES ? raw.bugType : "misconfig";
  const template = BUG_TEMPLATES[bugType];
  const cvss = cvssFor(bugType);
  const severity: Severity = ["critical", "high", "medium", "low", "info"].includes(raw.severity)
    ? raw.severity
    : cvss.severity;
  const pocParts = [
    raw.steps,
    raw.evidenceRequest ? `\nRequest:\n${raw.evidenceRequest}` : "",
    raw.evidenceResponse ? `\nResponse:\n${raw.evidenceResponse}` : "",
  ].filter(Boolean);
  return {
    id: createId("finding"),
    title: raw.title,
    severity,
    summary: raw.summary || template.summary,
    steps: raw.steps || "See recorded request/response evidence.",
    impact: raw.impact || template.impact,
    remediation: raw.remediation || template.remediation,
    createdAt: Date.now(),
    bugType,
    asset: raw.asset,
    poc: pocParts.join("\n"),
    cvssVector: cvss.vector,
    cvssScore: cvss.score,
    businessImpact: raw.impact || template.impact,
    layman: raw.summary || template.layman,
  };
}

export async function POST(request: Request) {
  let payload: AgentScanRequest;
  try {
    payload = (await request.json()) as AgentScanRequest;
  } catch {
    return Response.json({ ok: false, error: "Invalid scan payload." }, { status: 400 });
  }

  if (!payload.authorized) {
    return Response.json({ ok: false, error: "Confirm authorization before scanning." }, { status: 403 });
  }
  if (!payload.program || !parseScopeLines(payload.program.inScope).length) {
    return Response.json({ ok: false, error: "In-scope hosts are required." }, { status: 400 });
  }
  if (payload.program.isPracticeLab) {
    return Response.json({ ok: false, error: "Practice Lab stays simulated in the browser." }, { status: 400 });
  }
  const settings = payload.settings;
  if (!settings?.apiKey?.trim() || !settings.baseUrl?.trim() || !settings.model?.trim()) {
    return Response.json(
      { ok: false, needsKey: true, error: "An API key and model are required to run the live scan agent." },
      { status: 400 },
    );
  }

  const program = payload.program;
  const inScopeHosts = [...new Set(parseScopeLines(program.inScope).flatMap((l) => extractHosts(l)))].slice(0, 8);
  const primaryHost = inScopeHosts[0];
  const modelMeta = describeModel(settings.model, settings.provider);
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: Record<string, unknown>) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          // Stream closed by client.
        }
      };

      const tracker = new CoverageTracker();
      const startedAt = Date.now();
      const TIME_BUDGET_MS = 46_000;
      let currentPhase: ScanPhase = "scope";

      const setPhase = (phase: ScanPhase, label: string) => {
        if (currentPhase !== phase) {
          currentPhase = phase;
          send({ type: "phase", phase, label });
        }
      };

      try {
        send({ type: "phase", phase: "scope", label: `Locking scope for ${program.name} (${inScopeHosts.join(", ")})` });
        send({
          type: "reasoning",
          text: `Confirmed in-scope hosts: ${inScopeHosts.join(", ")}. Starting live passive recon and security posture checks with ${modelMeta.displayTitle}.`,
        });

        const systemPrompt = `You are HuntDesk's autonomous, authorized bug bounty recon & security posture agent.
You MUST use the provided tools to inspect the confirmed in-scope hosts thoroughly. Never fabricate HTTP responses, headers, or findings.

Confirmed program: ${program.name}
In-scope hosts (ONLY test these): ${inScopeHosts.join(", ")}
Out-of-scope rules: ${program.outOfScope || "(none specified)"}

WORKFLOW:
1. RECON: Run dns_resolve, crtsh_subdomains (treat results as unconfirmed candidates ONLY — never probe unconfirmed subdomains), crawl_well_known, and tech_fingerprint on the primary in-scope host(s).
2. PROBING: Run js_extract_endpoints, check_exposed_paths, check_security_posture, and check_open_redirect on the primary in-scope host(s) and any interesting in-scope paths discovered (such as login, api, or endpoints from robots.txt/JS).
3. ANALYSIS & REPORT: After gathering real tool output, stop calling tools and output ONLY a valid JSON object:
{
  "summaryMarkdown": "Concise 2-4 sentence summary of what was observed across the target surface.",
  "findings": [
    {
      "title": "...",
      "severity": "critical|high|medium|low|info",
      "bugType": "misconfig|info-disclosure|open-redirect|xss|idor|csrf|other",
      "asset": "https://...",
      "summary": "...",
      "steps": "1. ...\n2. ...",
      "impact": "...",
      "remediation": "...",
      "evidenceRequest": "GET https://...",
      "evidenceResponse": "HTTP 200 ..."
    }
  ],
  "rankedLeads": [
    { "title": "...", "priority": "high|medium|low", "target": "https://...", "reason": "...", "nextStep": "..." }
  ],
  "nextManualTests": ["Concrete manual test 1...", "Concrete manual test 2..."]
}

STRICT RULES:
- Only include a finding in "findings" if you have REAL observed request/response evidence from a tool call in this run.
- Do NOT invent findings. If only low-severity posture items or no confirmed vulnerabilities were found, report only what was actually observed, and provide high-value rankedLeads and nextManualTests based on the real recon data.
- Keep your reasoning between tool calls brief (1-2 sentences).`;

        const messages: ServerChatMessage[] = [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `Start the comprehensive authorized passive scan on ${program.name} (in-scope: ${inScopeHosts.join(", ")}). ${payload.userNotes ? `Notes: ${payload.userNotes}` : ""}`,
          },
        ];

        const MAX_TURNS = 10;
        let finalText = "";
        let totalToolsRun = 0;

        for (let turn = 0; turn < MAX_TURNS; turn += 1) {
          if (request.signal.aborted) break;
          if (Date.now() - startedAt > TIME_BUDGET_MS) {
            send({ type: "reasoning", text: "Approaching serverless time budget — wrapping up analysis with collected evidence." });
            break;
          }

          const remaining = TIME_BUDGET_MS - (Date.now() - startedAt);
          const llmRes = await callServerLlm({
            settings,
            messages,
            tools: SERVER_SCAN_TOOL_SCHEMAS,
            temperature: 0.15,
            maxTokens: 8192,
            timeoutMs: Math.min(22_000, Math.max(8_000, remaining)),
          });

          if (llmRes.text.trim() && llmRes.toolCalls.length > 0) {
            send({ type: "reasoning", text: llmRes.text.trim().slice(0, 400) });
          }

          if (llmRes.toolCalls.length === 0) {
            // Fallback if the model didn't emit native tool_calls on the very first turn:
            // run core passive tools server-side so real HTTP checks always execute, then ask LLM to analyze!
            if (turn === 0 && totalToolsRun === 0 && primaryHost) {
              send({
                type: "reasoning",
                text: `Model did not emit tool calls directly — running core passive recon & probing suite on ${primaryHost} and feeding real results to ${modelMeta.name} for analysis.`,
              });
              const fallbackPlan: Array<{ tool: string; args: Record<string, unknown> }> = [
                { tool: "dns_resolve", args: { host: primaryHost } },
                { tool: "crtsh_subdomains", args: { domain: primaryHost } },
                { tool: "crawl_well_known", args: { host: primaryHost } },
                { tool: "tech_fingerprint", args: { url: `https://${primaryHost}` } },
                { tool: "js_extract_endpoints", args: { url: `https://${primaryHost}` } },
                { tool: "check_exposed_paths", args: { host: primaryHost } },
                { tool: "check_security_posture", args: { url: `https://${primaryHost}` } },
                { tool: "check_open_redirect", args: { url: `https://${primaryHost}` } },
              ];
              const collected: string[] = [];
              for (const item of fallbackPlan) {
                if (request.signal.aborted || Date.now() - startedAt > TIME_BUDGET_MS - 10_000) break;
                const phase = phaseForTool(item.tool);
                setPhase(phase, phase === "recon" ? "Running passive recon" : "Running scoped security probes");
                const callId = createId("tool");
                const argTarget = String(item.args.url ?? item.args.host ?? item.args.domain ?? primaryHost);
                send({ type: "tool_start", id: callId, tool: item.tool, label: `${item.tool} ${argTarget}`, args: item.args });
                const t0 = Date.now();
                const out = await executeScanTool(item.tool, item.args, program, tracker);
                totalToolsRun += 1;
                send({
                  type: "tool_result",
                  id: callId,
                  tool: item.tool,
                  label: out.label,
                  summary: out.summary,
                  httpStatus: out.httpStatus,
                  ok: out.ok,
                  blocked: out.blocked,
                  durationMs: Date.now() - t0,
                  detail: out.detail,
                  request: out.request,
                  responseExcerpt: out.responseExcerpt,
                });
                collected.push(`[${item.tool}] ${out.label}\n${JSON.stringify(out.data).slice(0, 1200)}`);
              }

              setPhase("analysis", "Analyzing real tool output with LLM");
              const analysisRes = await callServerLlm({
                settings,
                messages: [
                  { role: "system", content: systemPrompt },
                  {
                    role: "user",
                    content: `Here is the real server-side tool output collected for ${program.name} (${primaryHost}). Produce ONLY the final JSON object with summaryMarkdown, findings (strictly backed by observed evidence), rankedLeads, and nextManualTests.\n\n${collected.join("\n\n")}`,
                  },
                ],
                temperature: 0.15,
                maxTokens: 8192,
                timeoutMs: 20_000,
              });
              finalText = analysisRes.text;
              break;
            }

            finalText = llmRes.text;
            break;
          }

          messages.push({
            role: "assistant",
            content: llmRes.text || "",
            tool_calls: llmRes.toolCalls.map((tc) => ({
              id: tc.id,
              type: "function",
              function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
            })),
          });

          for (const tc of llmRes.toolCalls) {
            if (request.signal.aborted) break;
            const phase = phaseForTool(tc.name);
            setPhase(phase, phase === "recon" ? "Running passive recon" : "Running scoped security probes");
            const argTarget = String(tc.arguments.url ?? tc.arguments.host ?? tc.arguments.domain ?? primaryHost ?? "");
            send({ type: "tool_start", id: tc.id, tool: tc.name, label: `${tc.name} ${argTarget}`.trim(), args: tc.arguments });

            const t0 = Date.now();
            const out = await executeScanTool(tc.name, tc.arguments, program, tracker);
            totalToolsRun += 1;

            send({
              type: "tool_result",
              id: tc.id,
              tool: tc.name,
              label: out.label,
              summary: out.summary,
              httpStatus: out.httpStatus,
              ok: out.ok,
              blocked: out.blocked,
              durationMs: Date.now() - t0,
              detail: out.detail,
              request: out.request,
              responseExcerpt: out.responseExcerpt,
            });

            messages.push({
              role: "tool",
              tool_call_id: tc.id,
              content: JSON.stringify({
                ok: out.ok,
                blocked: out.blocked ?? false,
                label: out.label,
                summary: out.summary,
                data: out.data,
              }).slice(0, 4500),
            });
          }
        }

        setPhase("analysis", "Synthesizing findings, ranked leads, and coverage");
        let parsedReport = extractJsonObject<LlmFinalReport>(finalText);

        // If time budget cut the loop before the model wrote its final JSON, do one quick synthesis call
        if (!parsedReport && totalToolsRun > 0 && !request.signal.aborted) {
          try {
            const synthRes = await callServerLlm({
              settings,
              messages: [
                ...messages.slice(0, 14),
                {
                  role: "user",
                  content: "Stop calling tools now. Output ONLY the final JSON object with summaryMarkdown, findings, rankedLeads, and nextManualTests based on the tool results above.",
                },
              ],
              temperature: 0.15,
              maxTokens: 8192,
              timeoutMs: 14_000,
            });
            parsedReport = extractJsonObject<LlmFinalReport>(synthRes.text);
            if (!finalText) finalText = synthRes.text;
          } catch {
            // Fall through with graceful summary built from real coverage.
          }
        }

        const findings: Finding[] = (parsedReport?.findings ?? [])
          .filter((f) => Boolean(f?.title && f?.asset))
          .slice(0, 12)
          .map(buildFinding);

        for (const f of findings) {
          send({ type: "finding", finding: f });
        }

        const coverage = tracker.toSummary();
        send({ type: "coverage", summary: coverage });

        setPhase("report", "Scan complete");
        const rankedLeads: RankedLead[] = (parsedReport?.rankedLeads ?? []).slice(0, 8);
        const nextManualTests: string[] = (parsedReport?.nextManualTests ?? []).slice(0, 8);
        const summaryMarkdown =
          parsedReport?.summaryMarkdown ||
          (finalText && !finalText.trim().startsWith("{")
            ? finalText.trim().slice(0, 1500)
            : `Completed ${coverage.httpRequests} scoped HTTP requests across ${coverage.hostsCovered.join(", ") || primaryHost}. Review the coverage table, ranked leads, and suggested manual tests below.`);

        send({
          type: "complete",
          summaryMarkdown,
          findings,
          rankedLeads,
          nextManualTests,
          coverage,
          model: {
            id: modelMeta.id,
            name: modelMeta.name,
            provider: modelMeta.provider,
            variant: modelMeta.variant,
            type: modelMeta.type,
            typeLabel: modelMeta.typeLabel,
          },
        });
      } catch (err) {
        send({
          type: "error",
          message: err instanceof Error ? err.message : "Live agent scan failed.",
          coverage: tracker.toSummary(),
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
