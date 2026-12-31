import { createId, sleep } from "./ids";
import { cvssFor } from "./cvss";
import { duplicateHint } from "./extras";
import {
  IDOR_REQUEST,
  IDOR_RESPONSE,
  PRACTICE_LAB_API_HOST,
  PRACTICE_LAB_HOST,
  XSS_REQUEST,
  XSS_RESPONSE,
} from "./practice-lab";
import { evaluateScope, extractHosts, parseScopeLines } from "./scope";
import { BUG_TEMPLATES } from "./templates";
import type { EvidenceItem, Finding, HuntSession, ScanMode, TimelineStep } from "./types";

export type ScanProgress = {
  current: number;
  total: number;
  label: string;
};

export type ScanStream = {
  timeline?: TimelineStep[];
  evidence?: EvidenceItem[];
  findings?: Finding[];
};

const MAX_HOSTS = 20;
const MAX_URLS = 80;
const SAFE_PATHS = ["/", "/.well-known/security.txt", "/robots.txt", "/sitemap.xml"];
const DEEP_PATHS = ["/admin", "/.git/HEAD", "/api", "/graphql", "/login"];

function scopedHosts(session: HuntSession): string[] {
  const hosts = parseScopeLines(session.program.inScope).flatMap((line) => extractHosts(line));
  return [...new Set(hosts)].slice(0, MAX_HOSTS);
}

function findingFromTemplate(
  title: string,
  bugType: Finding["bugType"],
  asset: string,
  steps: string,
  extras: Partial<Finding> = {},
): Finding {
  const template = BUG_TEMPLATES[bugType ?? "other"];
  const cvss = cvssFor(bugType ?? "other");
  return {
    id: createId("finding"),
    title,
    severity: extras.severity ?? cvss.severity,
    summary: extras.summary ?? template.summary,
    steps,
    impact: extras.impact ?? template.impact,
    remediation: extras.remediation ?? template.remediation,
    createdAt: Date.now(),
    bugType,
    asset,
    poc: extras.poc ?? steps,
    cvssVector: cvss.vector,
    cvssScore: cvss.score,
    businessImpact: extras.businessImpact ?? template.impact,
    layman: template.layman,
    references: extras.references,
    ...extras,
  };
}

function timelineStep(title: string, detail: string, status: TimelineStep["status"] = "done"): TimelineStep {
  return { id: createId("step"), title, detail, status, createdAt: Date.now() };
}

function throwIfStopped(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Scan stopped.", "AbortError");
}

async function pause(ms: number, signal?: AbortSignal): Promise<void> {
  throwIfStopped(signal);
  await sleep(ms);
  throwIfStopped(signal);
}

async function labScan(
  session: HuntSession,
  onProgress: (progress: ScanProgress) => void,
  onStream?: (patch: ScanStream) => void,
  signal?: AbortSignal,
): Promise<Partial<HuntSession>> {
  const steps = [
    "Reading Practice Lab scope",
    "Checking notes.northwind.lab and api.notes.northwind.lab together",
    "Replaying /search",
    "Replaying /notes/1042",
  ];
  const timeline = [...session.timeline];
  for (let i = 0; i < steps.length; i += 1) {
    throwIfStopped(signal);
    onProgress({ current: i + 1, total: steps.length, label: steps[i] });
    timeline.push(timelineStep(steps[i], "Simulated lab recon across the whole Practice Lab surface.", "running"));
    onStream?.({ timeline: [...timeline] });
    await pause(420, signal);
    timeline[timeline.length - 1] = { ...timeline[timeline.length - 1], status: "done" };
  }

  const evidence: EvidenceItem[] = [
    {
      id: createId("ev"),
      kind: "http",
      title: "Reflected XSS on /search",
      request: XSS_REQUEST,
      response: XSS_RESPONSE,
      createdAt: Date.now(),
    },
    {
      id: createId("ev"),
      kind: "http",
      title: "IDOR on GET /notes/:id",
      request: IDOR_REQUEST,
      response: IDOR_RESPONSE,
      createdAt: Date.now(),
    },
    {
      id: createId("ev"),
      kind: "note",
      title: "Safe scan notes",
      note: "Practice Lab responses are simulated. status.northwind.lab was skipped as out of scope.",
      createdAt: Date.now(),
    },
  ];

  const findings: Finding[] = [
    findingFromTemplate(
      "Reflected XSS on Northwind Notes search",
      "xss",
      `https://${PRACTICE_LAB_HOST}/search`,
      "1. Sign in as the lab user.\n2. Open https://notes.northwind.lab/search?q=<script>alert(1)</script>\n3. Observe the payload in the results heading.",
    ),
    findingFromTemplate(
      "IDOR on GET /notes/:id",
      "idor",
      `https://${PRACTICE_LAB_API_HOST}/notes/1042`,
      "1. Sign in as user-a.\n2. Request GET https://api.notes.northwind.lab/notes/1042\n3. Observe user-b's payroll draft.",
      { severity: "high" },
    ),
  ].map((finding, _, all) => ({ ...finding, duplicateHint: duplicateHint(finding, all) }));

  const nextTimeline = [
    ...timeline,
    timelineStep("Practice Lab scan finished", "Two lab findings and evidence are ready."),
  ];
  onStream?.({ timeline: nextTimeline, evidence: [...session.evidence, ...evidence], findings: [...session.findings, ...findings] });

  return {
    evidence: [...session.evidence, ...evidence],
    findings: [...session.findings, ...findings],
    selectedFindingId: findings[0]?.id ?? session.selectedFindingId,
    timeline: nextTimeline,
  };
}

type ScanHit = {
  ok: boolean;
  url?: string;
  status?: number;
  headers?: Record<string, string>;
  body?: string;
  request?: string;
  responseText?: string;
  waf?: boolean;
  error?: string;
  blocked?: boolean;
  retryAfter?: string | null;
};

async function requestScan(session: HuntSession, url: string, signal?: AbortSignal): Promise<ScanHit> {
  const response = await fetch("/api/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      url,
      authorized: Boolean(session.authorization?.accepted),
      program: session.program,
      method: "GET",
    }),
  });
  return (await response.json()) as ScanHit;
}

function headerFinding(host: string, headers: Record<string, string>): Finding | null {
  const missing: string[] = [];
  if (!headers["content-security-policy"]) missing.push("Content-Security-Policy");
  if (!headers["strict-transport-security"]) missing.push("Strict-Transport-Security");
  if (!headers["x-content-type-options"]) missing.push("X-Content-Type-Options");
  if (missing.length === 0) return null;
  return findingFromTemplate(
    `Missing security headers on ${host}`,
    "misconfig",
    `https://${host}/`,
    `1. Request https://${host}/\n2. Inspect response headers.\n3. Note missing: ${missing.join(", ")}.`,
    {
      severity: "low",
      summary: `The homepage response is missing ${missing.join(", ")}.`,
    },
  );
}

function extractLinks(base: string, body: string, session: HuntSession): string[] {
  const found = new Set<string>();
  const matches = body.matchAll(/href=["']([^"']+)["']/gi);
  for (const match of matches) {
    try {
      const url = new URL(match[1], base);
      if (url.protocol !== "http:" && url.protocol !== "https:") continue;
      if (!evaluateScope(url.toString(), session.program).allowed) continue;
      found.add(url.toString());
    } catch {
      // Ignore bad hrefs.
    }
    if (found.size >= 8) break;
  }
  return [...found];
}

function sitemapUrls(body: string, session: HuntSession): string[] {
  const found: string[] = [];
  for (const match of body.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)) {
    const url = match[1].trim();
    if (evaluateScope(url, session.program).allowed) found.push(url);
    if (found.length >= 8) break;
  }
  return found;
}

function buildTargets(session: HuntSession, mode: ScanMode): string[] {
  const hosts = scopedHosts(session);
  const targets: string[] = [];
  for (const host of hosts) {
    for (const path of SAFE_PATHS) targets.push(`https://${host}${path === "/" ? "/" : path}`);
    if (mode === "deep") {
      for (const path of DEEP_PATHS) targets.push(`https://${host}${path}`);
    }
  }
  for (const endpoint of session.openApiEndpoints) {
    if (endpoint.startsWith("http")) targets.push(endpoint);
    else if (hosts[0]) targets.push(`https://${hosts[0]}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`);
  }
  return [...new Set(targets)].filter((url) => evaluateScope(url, session.program).allowed).slice(0, MAX_URLS);
}

export async function runScopedScan(
  session: HuntSession,
  mode: ScanMode,
  onProgress: (progress: ScanProgress) => void,
  onStream?: (patch: ScanStream) => void,
  signal?: AbortSignal,
): Promise<Partial<HuntSession>> {
  if (!session.authorization?.accepted && !session.program.isPracticeLab) {
    throw new Error("Confirm authorization before the active scan.");
  }
  if (session.program.isPracticeLab) {
    return labScan(session, onProgress, onStream, signal);
  }

  const hosts = scopedHosts(session);
  if (hosts.length === 0) {
    throw new Error("No derived in-scope hosts yet. Pick a program or paste a target first.");
  }

  const queue = buildTargets(session, mode);
  const evidence: EvidenceItem[] = [];
  const findings: Finding[] = [];
  const timeline = [
    ...session.timeline,
    ...(session.reconNotes?.length
      ? [timelineStep("Passive recon context", session.reconNotes.slice(0, 4).join(" "), "info")]
      : []),
    timelineStep(
      "Comprehensive scan started",
      `${hosts.length} in-scope hosts, ${queue.length} URLs. Safe mode stays passive; Deep is opt-in.`,
      "running",
    ),
  ];
  onStream?.({ timeline: [...timeline] });

  let stopped = "";
  const seen = new Set(queue);

  for (let i = 0; i < queue.length; i += 1) {
    throwIfStopped(signal);
    const url = queue[i];
    onProgress({ current: i + 1, total: queue.length, label: url });
    const hit = await requestScan(session, url, signal);
    if (hit.blocked) {
      evidence.push({
        id: createId("ev"),
        kind: "note",
        title: "Scope guard blocked a request",
        note: `${url} — ${hit.error}`,
        createdAt: Date.now(),
      });
    } else if (!hit.ok) {
      evidence.push({
        id: createId("ev"),
        kind: "note",
        title: "Request failed",
        note: `${url} — ${hit.error}`,
        createdAt: Date.now(),
      });
    } else {
      evidence.push({
        id: createId("ev"),
        kind: "http",
        title: `${hit.status} ${url}`,
        request: hit.request,
        response: hit.responseText,
        createdAt: Date.now(),
      });
      const host = extractHosts(url)[0];
      if (host && url.endsWith("/") && hit.headers) {
        const headerIssue = headerFinding(host, hit.headers);
        if (headerIssue) findings.push(headerIssue);
      }
      if (url.endsWith("sitemap.xml") && hit.body) {
        for (const extra of sitemapUrls(hit.body, session)) {
          if (!seen.has(extra) && queue.length < MAX_URLS) {
            seen.add(extra);
            queue.push(extra);
          }
        }
      }
      if (hit.body && (mode === "deep" || url.endsWith("/"))) {
        for (const extra of extractLinks(hit.url || url, hit.body, session)) {
          if (!seen.has(extra) && queue.length < MAX_URLS) {
            seen.add(extra);
            queue.push(extra);
          }
        }
      }
      if (hit.waf) {
        const waitMs = Math.min(5000, Math.max(800, Number(hit.retryAfter) * 1000 || 1600));
        await pause(waitMs, signal);
        stopped = "The target returned a WAF or rate-limit signal. Scan paused.";
        timeline.push(timelineStep("Scan paused", stopped, "blocked"));
        onStream?.({
          timeline: [...timeline],
          evidence: [...session.evidence, ...evidence],
          findings: [...session.findings, ...findings],
        });
        break;
      }
    }

    if (findings.length > 0) {
      onStream?.({
        timeline: [...timeline],
        evidence: [...session.evidence, ...evidence],
        findings: [...session.findings, ...findings],
      });
    } else {
      onStream?.({ timeline: [...timeline], evidence: [...session.evidence, ...evidence] });
    }
    await pause(Math.max(300, session.scanRateMs), signal);
  }

  const withDupes = findings.map((finding) => ({
    ...finding,
    duplicateHint: duplicateHint(finding, [...session.findings, ...findings]),
  }));

  const done = timelineStep(
    stopped || "Comprehensive scan finished",
    stopped || `${hosts.length} hosts checked. ${evidence.length} responses stored.`,
    stopped ? "blocked" : "done",
  );
  timeline[timeline.length - 1] = { ...timeline[timeline.length - 1], status: stopped ? "blocked" : "done" };
  timeline.push(done);

  return {
    evidence: [...session.evidence, ...evidence],
    findings: [...session.findings, ...withDupes],
    selectedFindingId: withDupes[0]?.id ?? session.selectedFindingId,
    timeline,
  };
}
