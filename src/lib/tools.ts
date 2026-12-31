import { createId } from "./ids";
import {
  IDOR_REQUEST,
  IDOR_RESPONSE,
  PRACTICE_LAB_API_HOST,
  PRACTICE_LAB_HOST,
  XSS_REQUEST,
  XSS_RESPONSE,
  isPracticeLabHost,
} from "./practice-lab";
import { sessionReportMarkdown } from "./report";
import { evaluateScope } from "./scope";
import type {
  EvidenceItem,
  Finding,
  HuntSession,
  Severity,
  TimelineStep,
} from "./types";

export const TOOL_DEFINITIONS = [
  {
    type: "function" as const,
    function: {
      name: "check_scope",
      description:
        "Check whether a URL or hostname is inside the user's in-scope list and not out of scope.",
      parameters: {
        type: "object",
        properties: {
          target: { type: "string", description: "URL or hostname to check" },
        },
        required: ["target"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "record_finding",
      description: "Record a confirmed finding for the current program.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          severity: {
            type: "string",
            enum: ["critical", "high", "medium", "low", "info"],
          },
          summary: { type: "string" },
          steps: { type: "string" },
          impact: { type: "string" },
          remediation: { type: "string" },
        },
        required: ["title", "severity", "summary", "steps", "impact", "remediation"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "add_evidence_note",
      description: "Attach a request/response pair, note, or screenshot placeholder.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          kind: { type: "string", enum: ["http", "note", "screenshot"] },
          request: { type: "string" },
          response: { type: "string" },
          note: { type: "string" },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "draft_report",
      description: "Generate a HackerOne-style markdown report from recorded findings.",
      parameters: {
        type: "object",
        properties: {
          finding_id: { type: "string" },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "http_request",
      description:
        "Fetch a single in-scope URL. Practice Lab returns simulated responses. Live probing of the public internet is disabled.",
      parameters: {
        type: "object",
        properties: {
          method: { type: "string" },
          url: { type: "string" },
        },
        required: ["url"],
      },
    },
  },
];

export type ToolRuntime = {
  session: HuntSession;
  patch: (updater: (current: HuntSession) => HuntSession) => void;
};

function pushTimeline(
  session: HuntSession,
  title: string,
  detail: string,
  status: TimelineStep["status"],
): HuntSession {
  const timeline = session.timeline.map((step) =>
    step.status === "running" ? { ...step, status: "done" as const } : step,
  );
  return {
    ...session,
    timeline: [
      ...timeline,
      {
        id: createId("step"),
        title,
        detail,
        status,
        createdAt: Date.now(),
      },
    ],
  };
}

function asSeverity(value: unknown): Severity {
  if (
    value === "critical" ||
    value === "high" ||
    value === "medium" ||
    value === "low" ||
    value === "info"
  ) {
    return value;
  }
  return "medium";
}

function mockLabResponse(url: string): { request: string; response: string; title: string } | null {
  const lower = url.toLowerCase();
  if (lower.includes("/search") || lower.includes("q=")) {
    return {
      title: "Reflected XSS on /search",
      request: XSS_REQUEST,
      response: XSS_RESPONSE,
    };
  }
  if (lower.includes("/notes/") || lower.includes(PRACTICE_LAB_API_HOST)) {
    return {
      title: "IDOR on GET /notes/:id",
      request: IDOR_REQUEST,
      response: IDOR_RESPONSE,
    };
  }
  if (lower.includes(PRACTICE_LAB_HOST)) {
    return {
      title: "Practice Lab homepage",
      request: `GET / HTTP/1.1\nHost: ${PRACTICE_LAB_HOST}`,
      response: `HTTP/1.1 200 OK\nContent-Type: text/html\n\n<title>Northwind Notes</title>\n<p>Practice Lab target. Try /search or the API.</p>`,
    };
  }
  return null;
}

export function executeTool(
  name: string,
  rawArgs: string,
  runtime: ToolRuntime,
): string {
  let args: Record<string, unknown> = {};
  try {
    args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
  } catch {
    return JSON.stringify({ ok: false, error: "Tool arguments were not valid JSON." });
  }

  if (name === "check_scope") {
    const target = String(args.target ?? "");
    const verdict = evaluateScope(target, runtime.session.program);
    runtime.patch((current) =>
      pushTimeline(
        current,
        verdict.allowed ? "Scope check passed" : "Scope check blocked",
        `${target} — ${verdict.reason}`,
        verdict.allowed ? "done" : "blocked",
      ),
    );
    return JSON.stringify(verdict);
  }

  if (name === "record_finding") {
    const finding: Finding = {
      id: createId("finding"),
      title: String(args.title ?? "Untitled finding"),
      severity: asSeverity(args.severity),
      summary: String(args.summary ?? ""),
      steps: String(args.steps ?? ""),
      impact: String(args.impact ?? ""),
      remediation: String(args.remediation ?? ""),
      createdAt: Date.now(),
    };
    runtime.patch((current) => {
      const next = {
        ...current,
        findings: [...current.findings, finding],
      };
      return pushTimeline(
        { ...next, reportMarkdown: sessionReportMarkdown(next) },
        "Finding recorded",
        `${finding.severity.toUpperCase()} · ${finding.title}`,
        "done",
      );
    });
    return JSON.stringify({ ok: true, finding_id: finding.id });
  }

  if (name === "add_evidence_note") {
    const item: EvidenceItem = {
      id: createId("ev"),
      kind:
        args.kind === "note" || args.kind === "screenshot" || args.kind === "http"
          ? args.kind
          : args.request || args.response
            ? "http"
            : "note",
      title: String(args.title ?? "Evidence"),
      request: typeof args.request === "string" ? args.request : undefined,
      response: typeof args.response === "string" ? args.response : undefined,
      note: typeof args.note === "string" ? args.note : undefined,
      createdAt: Date.now(),
    };
    runtime.patch((current) =>
      pushTimeline(
        { ...current, evidence: [...current.evidence, item] },
        "Evidence attached",
        item.title,
        "done",
      ),
    );
    return JSON.stringify({ ok: true, evidence_id: item.id });
  }

  if (name === "draft_report") {
    let markdown = "";
    runtime.patch((current) => {
      markdown = sessionReportMarkdown(current);
      return pushTimeline(
        { ...current, reportMarkdown: markdown },
        "Report draft ready",
        markdown ? "HackerOne-style skeleton written to the evidence panel." : "Record a finding first.",
        markdown ? "done" : "blocked",
      );
    });
    return JSON.stringify({
      ok: Boolean(markdown),
      markdown: markdown || "No findings yet.",
    });
  }

  if (name === "http_request") {
    const url = String(args.url ?? "");
    const method = String(args.method ?? "GET").toUpperCase();
    const verdict = evaluateScope(url, runtime.session.program);
    if (!verdict.allowed) {
      runtime.patch((current) =>
        pushTimeline(current, "HTTP blocked by scope guard", `${method} ${url} — ${verdict.reason}`, "blocked"),
      );
      return JSON.stringify({ ok: false, error: verdict.reason });
    }

    if (runtime.session.program.isPracticeLab && isPracticeLabHost(url)) {
      const mock = mockLabResponse(url);
      if (!mock) {
        return JSON.stringify({ ok: false, error: "Practice Lab has no fixture for that path." });
      }
      const item: EvidenceItem = {
        id: createId("ev"),
        kind: "http",
        title: mock.title,
        request: mock.request,
        response: mock.response,
        createdAt: Date.now(),
      };
      runtime.patch((current) =>
        pushTimeline(
          { ...current, evidence: [...current.evidence, item] },
          "Simulated request",
          `${method} ${url}`,
          "done",
        ),
      );
      return JSON.stringify({
        ok: true,
        simulated: true,
        request: mock.request,
        response: mock.response,
      });
    }

    runtime.patch((current) =>
      pushTimeline(
        current,
        "Live HTTP is off in this MVP",
        `${method} ${url} is in scope, but HuntDesk will not probe the public internet. Paste the request and response as evidence.`,
        "info",
      ),
    );
    return JSON.stringify({
      ok: false,
      error:
        "Live HTTP probing is disabled outside Practice Lab. Ask the user to paste request/response evidence, or continue in Practice Lab.",
    });
  }

  return JSON.stringify({ ok: false, error: `Unknown tool: ${name}` });
}
