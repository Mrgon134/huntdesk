import { cvssFor } from "@/lib/cvss";
import { createId } from "@/lib/ids";
import { describeModel } from "@/lib/providers";
import { CoverageTracker, SERVER_SCAN_TOOL_SCHEMAS, executeScanTool } from "@/lib/scan-tools";
import { extractHosts, parseScopeLines } from "@/lib/scope";
import { callServerLlm, extractJsonObject, type ServerChatMessage, type ServerLlmSettings } from "@/lib/server-llm";
import { BUG_TEMPLATES } from "@/lib/templates";
import type {
  BugType,
  Finding,
  ProgramScope,
  RankedLead,
  ScanDepthMode,
  ScanPhase,
  ScanVerdict,
  Severity,
} from "@/lib/types";

export const maxDuration = 300;

type AgentStepRequest = {
  program?: ProgramScope;
  bountySummary?: string;
  authorized?: boolean;
  settings?: ServerLlmSettings;
  mode?: ScanDepthMode;
  passNumber?: number;
  stepIndex?: number;
  history?: ServerChatMessage[];
  continuePrompt?: string;
  forceFinish?: boolean;
};

type LlmFinalReport = {
  summaryMarkdown?: string;
  verdictHeadline?: string;
  reportWorthySummary?: string;
  notCovered?: string[];
  findings?: Array<{
    title: string;
    severity: Severity;
    confidence?: "high" | "medium" | "low";
    reportWorthy?: boolean;
    reportWorthyReason?: string;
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

const DEFAULT_NOT_COVERED = [
  "Authenticated flows (dashboard, account settings, billing, or private APIs requiring login)",
  "State-changing write operations (POST/PUT/DELETE mutations) and business-logic / multi-account IDOR tests",
  "Unconfirmed candidate subdomains (such as customer/tenant sites) not explicitly toggled into scope",
];

function phaseForTool(tool: string): ScanPhase {
  if (tool === "dns_resolve" || tool === "crtsh_subdomains" || tool === "crawl_well_known" || tool === "tech_fingerprint") {
    return "recon";
  }
  return "probing";
}

function buildFinding(raw: NonNullable<LlmFinalReport["findings"]>[number], bountySummary?: string): Finding {
  const bugType: BugType = raw.bugType && raw.bugType in BUG_TEMPLATES ? raw.bugType : "misconfig";
  const template = BUG_TEMPLATES[bugType];
  const cvss = cvssFor(bugType);
  const severity: Severity = ["critical", "high", "medium", "low", "info"].includes(raw.severity)
    ? raw.severity
    : cvss.severity;
  const confidence: "high" | "medium" | "low" =
    raw.confidence === "high" || raw.confidence === "medium" || raw.confidence === "low"
      ? raw.confidence
      : "medium";
  const defaultReportWorthy = severity === "critical" || severity === "high" || severity === "medium";
  const reportWorthy = typeof raw.reportWorthy === "boolean" ? raw.reportWorthy : defaultReportWorthy;
  const reportWorthyReason =
    raw.reportWorthyReason ||
    (reportWorthy
      ? bountySummary
        ? `Likely report-worthy against program bounty table (${bountySummary.slice(0, 90)})`
        : "Likely report-worthy — verify full impact before submitting."
      : "Informational / low-impact hardening item — usually not bounty-eligible on its own.");

  const pocParts = [
    raw.steps,
    raw.evidenceRequest ? `\nRequest:\n${raw.evidenceRequest}` : "",
    raw.evidenceResponse ? `\nResponse:\n${raw.evidenceResponse}` : "",
  ].filter(Boolean);

  return {
    id: createId("finding"),
    title: raw.title,
      ...(typeof (raw as { plainLanguage?: unknown }).plainLanguage === "string"
        ? { plainLanguage: (raw as unknown as { plainLanguage: string }).plainLanguage.slice(0, 240) }
        : {}),
    severity,
    confidence,
    reportWorthy,
    reportWorthyReason,
    evidenceRequest: raw.evidenceRequest,
    evidenceResponse: raw.evidenceResponse,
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

function buildSystemPrompt(
  program: ProgramScope,
  inScopeHosts: string[],
  mode: ScanDepthMode,
  bountySummary?: string,
): string {
  const modeGuidance =
    mode === "deep"
      ? "DEEP PASS MODE: Focus on top leads and deeper passive discovery — run discover_api_docs, inspect_auth_flows, discover_js_params, check_exposed_paths, and targeted http_fetch / check_open_redirect on newly discovered in-scope routes and confirmed subdomains."
      : mode === "overnight"
        ? "OVERNIGHT HUNT MODE: Methodically rotate across in-scope hosts, API docs, auth flows, JS parameter discovery, and lead follow-ups. Keep each step focused and passive."
        : "STANDARD PASS: Run recon (dns_resolve, crtsh_subdomains as candidates only, crawl_well_known, tech_fingerprint) then probing (js_extract_endpoints, check_exposed_paths, check_security_posture, check_open_redirect) on the confirmed in-scope hosts.";

  return `You are HuntDesk's autonomous, authorized bug bounty recon & security posture agent.
You MUST use the provided tools to inspect the confirmed in-scope hosts thoroughly. Never fabricate HTTP responses, headers, or findings.

Confirmed program: ${program.name}
Bounty table: ${bountySummary || "(not specified — evaluate standard bug bounty severity)"}
In-scope hosts (ONLY test these): ${inScopeHosts.join(", ")}
Out-of-scope rules: ${program.outOfScope || "(none specified)"}

${modeGuidance}

FINAL REPORT FORMAT:
When you have gathered enough real evidence for this pass (or when asked to finalize), stop calling tools and output ONLY a valid JSON object:
{
  "verdictHeadline": "Found N potential bugs" or "No bug confirmed yet",
  "summaryMarkdown": "Concise 2-4 sentence summary of what was observed.",
  "reportWorthySummary": "Plain verdict on whether any item is worth submitting under this program's bounty table.",
  "notCovered": ["Plain bullet of what was NOT covered 1", "Plain bullet 2"],
  "findings": [
    {
      "title": "...",
      "plainLanguage": "One plain sentence a non-technical person understands",
      "severity": "critical|high|medium|low|info",
      "confidence": "high|medium|low",
      "reportWorthy": true,
      "reportWorthyReason": "Matches program High/Medium bounty tier or explains why informational",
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
    { "title": "...", "plainLanguage": "check if applicant resumes are exposed", "priority": "high|medium|low", "target": "https://...", "reason": "...", "nextStep": "..." }
  ],
  "nextManualTests": ["Concrete manual test 1...", "Concrete manual test 2..."]
}

STRICT RULES:
- Only include a finding in "findings" if backed by REAL observed request/response evidence from a tool call.
- Never invent bugs. Be honest about confidence and whether an item is report-worthy for this program's bounty table.
- Always list what was NOT covered in "notCovered".
- Order rankedLeads from highest to lowest value. Give every lead and finding a short plainLanguage description for a non-technical user, without security jargon or parameter names.
- Respect rate limits (HTTP 429). Do not contact a rate-limited host or try to bypass its limit before its retry-after window ends.
- When the user asks to chase one specific lead, investigate only that lead, keep any other still-relevant unchecked leads in the final rankedLeads, and stop by reporting the result.`;
}

export async function POST(request: Request) {
  let payload: AgentStepRequest;
  try {
    payload = (await request.json()) as AgentStepRequest;
  } catch {
    return Response.json({ ok: false, error: "Invalid step payload." }, { status: 400 });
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
  const mode: ScanDepthMode = payload.mode ?? "standard";
  const stepIndex = payload.stepIndex ?? 0;
  const inScopeHosts = [...new Set(parseScopeLines(program.inScope).flatMap((l) => extractHosts(l)))].slice(0, 10);
  const primaryHost = inScopeHosts[0];
  const modelMeta = describeModel(settings.model, settings.provider);
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: Record<string, unknown>) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          // Client disconnected.
        }
      };

      const tracker = new CoverageTracker();
      const llmStartedAt = Date.now();
      let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

      try {
        // Initialize or continue conversation history
        let messages: ServerChatMessage[] = Array.isArray(payload.history) && payload.history.length > 0
          ? [...payload.history]
          : [
              {
                role: "system",
                content: buildSystemPrompt(program, inScopeHosts, mode, payload.bountySummary),
              },
              {
                role: "user",
                content: `Start ${mode} passive scan pass #${payload.passNumber ?? 1} on ${program.name} (confirmed in-scope: ${inScopeHosts.join(", ")}).`,
              },
            ];

        if (payload.continuePrompt && payload.history?.length) {
          messages.push({ role: "user", content: payload.continuePrompt });
        }
        if (payload.forceFinish) {
          messages.push({
            role: "user",
            content:
              "Finalize this pass now. Do NOT call any more tools. Output ONLY the final JSON object with verdictHeadline, summaryMarkdown, reportWorthySummary, notCovered, findings (strictly evidence-backed), rankedLeads, and nextManualTests.",
          });
        }

        // Trim very old tool messages if overnight history grows large, keeping system + initial + recent context
        if (messages.length > 34) {
          messages = [messages[0], messages[1], ...messages.slice(-28)];
        }

        if (stepIndex === 0) {
          send({ type: "phase", phase: "scope", label: `Locking scope (${inScopeHosts.join(", ")})` });
        }

        // Emit periodic heartbeats so reasoning models never trigger proxy/browser idle timeouts
        send({ type: "thinking_start", elapsedSec: 0, model: modelMeta.displayTitle });
        heartbeatTimer = setInterval(() => {
          const elapsedSec = Math.max(1, Math.floor((Date.now() - llmStartedAt) / 1000));
          send({ type: "heartbeat", elapsedSec });
        }, 3000);

        let lastReasoningEmit = 0;
        let reasoningPreview = "";

        const llmRes = await callServerLlm({
          settings,
          messages,
          tools: payload.forceFinish ? undefined : SERVER_SCAN_TOOL_SCHEMAS,
          temperature: 0.15,
          maxTokens: 8192,
          timeoutMs: 260_000,
          signal: request.signal,
          callbacks: {
            onReasoning: (chunk) => {
              reasoningPreview = (reasoningPreview + chunk).slice(-900);
              const now = Date.now();
              if (now - lastReasoningEmit > 450) {
                lastReasoningEmit = now;
                send({ type: "thinking_delta", preview: reasoningPreview, elapsedSec: Math.floor((now - llmStartedAt) / 1000) });
              }
            },
          },
        });

        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (reasoningPreview) {
          send({ type: "thinking_delta", preview: reasoningPreview, elapsedSec: Math.floor((Date.now() - llmStartedAt) / 1000) });
        }
        send({ type: "thinking_done", elapsedSec: Math.floor((Date.now() - llmStartedAt) / 1000) });

        // Case 1: Model emitted tool calls -> execute them in this step and return control to client for next step!
        if (llmRes.toolCalls.length > 0 && !payload.forceFinish) {
          if (llmRes.text.trim()) {
            send({ type: "reasoning", text: llmRes.text.trim().slice(0, 420) });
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

          for (const tc of llmRes.toolCalls.slice(0, 6)) {
            if (request.signal.aborted) break;
            const phase = phaseForTool(tc.name);
            send({ type: "phase", phase, label: phase === "recon" ? "Running passive recon" : "Running scoped security probes" });
            const argTarget = String(tc.arguments.url ?? tc.arguments.host ?? tc.arguments.domain ?? primaryHost ?? "");
            send({ type: "tool_start", id: tc.id, tool: tc.name, label: `${tc.name} ${argTarget}`.trim(), args: tc.arguments });

            const t0 = Date.now();
            const out = await executeScanTool(tc.name, tc.arguments, program, tracker);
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
              }).slice(0, 4200),
            });
          }

          send({
            type: "step_done",
            done: false,
            history: messages,
            coverageDelta: tracker.toSummary(),
            thinkingPreview: reasoningPreview || undefined,
          });
          return;
        }

        // Case 2: Model did NOT emit native tool_calls on step 0 (e.g. model ignores tools) -> run core passive suite in step 0, then return history so next step analyzes!
        if (stepIndex === 0 && llmRes.toolCalls.length === 0 && !payload.forceFinish && primaryHost) {
          send({
            type: "reasoning",
            text: `Running core ${mode} passive tool suite on ${primaryHost} and passing real responses to ${modelMeta.name} for analysis.`,
          });
          const plan: Array<{ tool: string; args: Record<string, unknown> }> =
            mode === "deep"
              ? [
                  { tool: "discover_api_docs", args: { host: primaryHost } },
                  { tool: "inspect_auth_flows", args: { host: primaryHost } },
                  { tool: "discover_js_params", args: { url: `https://${primaryHost}` } },
                  { tool: "check_open_redirect", args: { url: `https://${primaryHost}/login` } },
                ]
              : [
                  { tool: "dns_resolve", args: { host: primaryHost } },
                  { tool: "crawl_well_known", args: { host: primaryHost } },
                  { tool: "tech_fingerprint", args: { url: `https://${primaryHost}` } },
                  { tool: "check_security_posture", args: { url: `https://${primaryHost}` } },
                  { tool: "check_exposed_paths", args: { host: primaryHost } },
                ];

          const collected: string[] = [];
          for (const item of plan) {
            if (request.signal.aborted) break;
            const phase = phaseForTool(item.tool);
            send({ type: "phase", phase, label: phase === "recon" ? "Running passive recon" : "Running scoped security probes" });
            const callId = createId("tool");
            const argTarget = String(item.args.url ?? item.args.host ?? item.args.domain ?? primaryHost);
            send({ type: "tool_start", id: callId, tool: item.tool, label: `${item.tool} ${argTarget}`, args: item.args });
            const t0 = Date.now();
            const out = await executeScanTool(item.tool, item.args, program, tracker);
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

          messages.push({
            role: "user",
            content: `Here is the real server-side tool output collected for ${program.name} (${primaryHost}). Analyze it and output ONLY the final JSON verdict object.\n\n${collected.join("\n\n")}`,
          });

          send({
            type: "step_done",
            done: false,
            forceNextFinish: true,
            history: messages,
            coverageDelta: tracker.toSummary(),
            thinkingPreview: reasoningPreview || undefined,
          });
          return;
        }

        // Case 3: Final synthesis turn -> parse verdict, findings, rankedLeads, nextManualTests, notCovered
        send({ type: "phase", phase: "analysis", label: "Synthesizing verdict & evidence" });
        const parsedReport = extractJsonObject<LlmFinalReport>(llmRes.text);
        const findings: Finding[] = (parsedReport?.findings ?? [])
          .filter((f) => Boolean(f?.title && f?.asset))
          .slice(0, 12)
          .map((f) => buildFinding(f, payload.bountySummary));

        for (const f of findings) {
          send({ type: "finding", finding: f });
        }

        const notCovered =
          parsedReport?.notCovered && parsedReport.notCovered.length > 0
            ? parsedReport.notCovered.slice(0, 6)
            : DEFAULT_NOT_COVERED;

        const bugCount = findings.length;
        const reportWorthyCount = findings.filter((f) => f.reportWorthy).length;
        const verdict: ScanVerdict = {
          status: bugCount > 0 ? "bugs_found" : "no_bug_confirmed",
          bugCount,
          headline:
            bugCount > 0
              ? `Found ${bugCount} potential bug${bugCount === 1 ? "" : "s"}`
              : "No bug confirmed yet",
          summary:
            parsedReport?.summaryMarkdown ||
            (llmRes.text && !llmRes.text.trim().startsWith("{")
              ? llmRes.text.trim().slice(0, 1200)
              : `Completed passive scan pass on ${inScopeHosts.join(", ")}. Review the coverage table and leads below.`),
          reportWorthySummary:
            parsedReport?.reportWorthySummary ||
            (reportWorthyCount > 0
              ? `${reportWorthyCount} of ${bugCount} finding(s) look report-worthy against this program's bounty scope.`
              : bugCount > 0
                ? "Findings look low-impact / informational — verify exploitability or chain before submitting."
                : "No bounty-worthy vulnerability confirmed in passive checks yet. Try Go deeper or authenticated manual testing."),
          notCovered,
        };

        messages.push({ role: "assistant", content: llmRes.text || verdict.summary });
        send({ type: "phase", phase: "report", label: "Pass complete" });
        send({
          type: "step_done",
          done: true,
          history: messages,
          coverageDelta: tracker.toSummary(),
          verdict,
          findings,
          rankedLeads: (parsedReport?.rankedLeads ?? []).slice(0, 8),
          nextManualTests: (parsedReport?.nextManualTests ?? []).slice(0, 8),
          notCovered,
          summaryMarkdown: verdict.summary,
          thinkingPreview: reasoningPreview || undefined,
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
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        send({
          type: "error",
          retryable: true,
          message: err instanceof Error ? err.message : "Agent step failed.",
          coverageDelta: tracker.toSummary(),
        });
      } finally {
        if (heartbeatTimer) clearInterval(heartbeatTimer);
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
