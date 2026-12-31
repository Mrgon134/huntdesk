
import fs from "node:fs/promises";
import path from "node:path";
import { createId } from "../src/lib/ids";
import { VIKEY_UNCENSORED_DEFAULT } from "../src/lib/providers";
import { CoverageTracker, SERVER_SCAN_TOOL_SCHEMAS, executeScanTool, mergeCoverage } from "../src/lib/scan-tools";
import { callServerLlm, extractJsonObject, type ServerChatMessage } from "../src/lib/server-llm";
import type { CoverageSummary, Finding, MorningSummary, RankedLead, ScanRunData, ScanToolCallLog, ScanVerdict } from "../src/lib/types";

async function runOvernightHunt(args: string[]): Promise<void> {
  const positionalUrl = args.find((a) => !a.startsWith("-") && (a.includes(".") || a.startsWith("http")));
  const url = argValue(args, "--url") ?? positionalUrl;
  const hours = Math.max(0.1, Number(argValue(args, "--hours") ?? "8") || 8);
  const outPath = argValue(args, "--out") ?? path.resolve(process.cwd(), `huntdesk-overnight-${Date.now()}.json`);
  const authorized = hasFlag(args, "--i-am-authorized");

  if (!url) {
    console.error("Usage: npx huntdesk hunt --overnight --hours 8 --i-am-authorized <program-url>");
    process.exitCode = 1;
    return;
  }
  if (!authorized) {
    console.error("Pass --i-am-authorized to confirm you have permission to test this program.");
    process.exitCode = 1;
    return;
  }

  const apiKey = (process.env.HUNTDESK_API_KEY || process.env.VIKEY_API_KEY || process.env.OPENAI_API_KEY || "").trim();
  if (!apiKey) {
    console.error("Set HUNTDESK_API_KEY or VIKEY_API_KEY in your environment to run unattended overnight hunts.");
    process.exitCode = 1;
    return;
  }
  const baseUrl = (process.env.HUNTDESK_BASE_URL || "https://api.vikey.ai/v1").trim();
  const model = (process.env.HUNTDESK_MODEL || VIKEY_UNCENSORED_DEFAULT).trim();

  const lookup = await lookupProgram({ url });
  if (!lookup.ok || !lookup.scope) {
    console.error(lookup.error || "Could not derive scope for that URL.");
    process.exitCode = 1;
    return;
  }

  const program: ProgramScope = lookup.scope;
  const hosts = [...new Set(parseScopeLines(program.inScope).flatMap((l) => extractHosts(l)))].slice(0, 8);
  const startedAt = Date.now();
  const endsAt = startedAt + hours * 60 * 60 * 1000;
  const maxSteps = Math.min(120, Math.max(6, Math.round(hours * 12)));

  console.log(`HuntDesk Overnight Hunt · ${program.name}`);
  console.log(`Hosts: ${hosts.join(", ")}`);
  console.log(`Model: ${model} | Duration: ${hours}h | Max steps: ${maxSteps}`);
  console.log(`Output file: ${outPath}\n`);

  const toolCalls: ScanToolCallLog[] = [];
  let totalCoverage: CoverageSummary | undefined;
  let allFindings: Finding[] = [];
  let rankedLeads: RankedLead[] = [];
  let nextManualTests: string[] = [];
  let verdict: ScanVerdict | undefined;
  let passesCompleted = 0;
  let stepsCompleted = 0;

  let messages: ServerChatMessage[] = [
    {
      role: "system",
      content: `You are HuntDesk's unattended overnight bug bounty recon agent. Stay strictly passive and inside scope: ${hosts.join(", ")}. Rotate through DNS, well-known files, tech fingerprinting, API docs, auth flows, JS param discovery, and security posture checks. When finishing a pass, output JSON with verdictHeadline, summaryMarkdown, reportWorthySummary, notCovered, findings, rankedLeads, nextManualTests.`,
    },
    {
      role: "user",
      content: `Start overnight passive hunt on ${program.name} (in-scope: ${hosts.join(", ")}).`,
    },
  ];

  while (Date.now() < endsAt && stepsCompleted < maxSteps) {
    const tracker = new CoverageTracker();
    console.log(`[Step ${stepsCompleted + 1}/${maxSteps}] Calling ${model}...`);
    const res = await callServerLlm({
      settings: { provider: "vikey", apiKey, baseUrl, model },
      messages,
      tools: SERVER_SCAN_TOOL_SCHEMAS,
      temperature: 0.15,
      maxTokens: 8192,
      timeoutMs: 260_000,
    });
    stepsCompleted += 1;

    if (res.toolCalls.length > 0) {
      messages.push({
        role: "assistant",
        content: res.text || "",
        tool_calls: res.toolCalls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
        })),
      });
      for (const tc of res.toolCalls.slice(0, 6)) {
        const t0 = Date.now();
        const out = await executeScanTool(tc.name, tc.arguments, program, tracker);
        const durationMs = Date.now() - t0;
        console.log(`  -> [${out.ok ? "OK" : out.blocked ? "BLOCKED" : "WARN"}] ${out.label} (${durationMs}ms)`);
        toolCalls.push({
          id: tc.id,
          tool: tc.name,
          label: out.label,
          status: out.blocked ? "blocked" : out.ok ? "done" : "warn",
          httpStatus: out.httpStatus,
          summary: out.summary,
          durationMs,
          request: out.request,
          responseExcerpt: out.responseExcerpt,
          detail: out.detail,
        });
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: JSON.stringify({ ok: out.ok, blocked: out.blocked ?? false, label: out.label, summary: out.summary, data: out.data }).slice(0, 4000),
        });
      }
      totalCoverage = mergeCoverage(totalCoverage, tracker.toSummary());
    } else {
      passesCompleted += 1;
      const parsed = extractJsonObject<{
        summaryMarkdown?: string;
        reportWorthySummary?: string;
        notCovered?: string[];
        findings?: Finding[];
        rankedLeads?: RankedLead[];
        nextManualTests?: string[];
      }>(res.text);
      if (parsed?.findings?.length) {
        allFindings = [...allFindings, ...parsed.findings.map((f) => ({ ...f, id: createId("finding"), createdAt: Date.now() }))];
      }
      if (parsed?.rankedLeads?.length) rankedLeads = parsed.rankedLeads;
      if (parsed?.nextManualTests?.length) nextManualTests = parsed.nextManualTests;
      verdict = {
        status: allFindings.length > 0 ? "bugs_found" : "no_bug_confirmed",
        bugCount: allFindings.length,
        headline: allFindings.length > 0 ? `Found ${allFindings.length} potential bug(s)` : "No bug confirmed yet",
        summary: parsed?.summaryMarkdown || res.text.slice(0, 800),
        reportWorthySummary: parsed?.reportWorthySummary || "Review findings against the program bounty table.",
        notCovered: parsed?.notCovered ?? ["Authenticated flows and state-changing POST/PUT/DELETE tests"],
      };
      messages.push({ role: "assistant", content: res.text });
      messages.push({
        role: "user",
        content: `Pass #${passesCompleted} recorded. Rotate to untested endpoints, API docs, auth flows, or deeper JS params on ${hosts.join(", ")}.`,
      });
      if (messages.length > 30) messages = [messages[0], messages[1], ...messages.slice(-24)];
      await new Promise((r) => setTimeout(r, 10_000));
    }

    const morningSummary: MorningSummary = {
      finishedAt: Date.now(),
      elapsedMs: Date.now() - startedAt,
      passesCompleted,
      stepsCompleted,
      hostsCovered: totalCoverage?.hostsCovered ?? hosts,
      findingsCount: allFindings.length,
      headline: allFindings.length > 0 ? `Overnight CLI hunt found ${allFindings.length} potential bug(s)` : "Overnight CLI hunt finished — leads ranked for manual review",
      highlights: [
        `Ran ${stepsCompleted} steps (${passesCompleted} passes) across ${hosts.join(", ")}`,
        `Total HTTP requests: ${totalCoverage?.httpRequests ?? 0}`,
      ],
      topLeads: rankedLeads.slice(0, 5),
    };

    const scanExport: ScanRunData = {
      runId: createId("scan"),
      programName: program.name,
      phase: "report",
      completedPhases: ["scope", "recon", "probing", "analysis", "report"],
      status: "done",
      mode: "overnight",
      passNumber: Math.max(1, passesCompleted),
      stepCount: stepsCompleted,
      reasoning: [`Executed via local CLI overnight hunt (${hours}h budget)`],
      toolCalls: toolCalls.slice(-120),
      findings: allFindings,
      verdict,
      coverage: totalCoverage,
      rankedLeads,
      nextManualTests,
      morningSummary,
    };

    await fs.writeFile(outPath, JSON.stringify({ program, scan: scanExport }, null, 2), "utf8");
  }

  console.log(`\nOvernight hunt saved to ${outPath}. Import it in the HuntDesk web UI via Menu -> Import CLI hunt JSON.`);
}

import { discoverFreshPrograms } from "../src/lib/adapters/discover";
import { lookupProgram } from "../src/lib/adapters/lookup";
import { practiceLabSession } from "../src/lib/practice-lab";
import { scanAuthorizedUrl } from "../src/lib/scan-core";
import { extractHosts, parseScopeLines } from "../src/lib/scope";
import type { ProgramScope } from "../src/lib/types";

function argValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  return args[index + 1];
}

function hasFlag(args: string[], name: string): boolean {
  return args.includes(name);
}

function printHelp(): void {
  console.log(`HuntDesk CLI

  huntdesk serve              Start the local UI and open the browser
  huntdesk fresh              List newly launched public programs
  huntdesk scan --lab         Run the Practice Lab scan summary
  huntdesk scan --url URL     Derive scope for a program or domain
  huntdesk scan --url URL --i-am-authorized
                              After scope is derived, probe in-scope hosts

No account is required. Keys stay on this machine.
The full HuntDesk UI is the main experience.`);
}

async function runFresh(): Promise<void> {
  const result = await discoverFreshPrograms();
  if (!result.ok) {
    console.error(result.error || "Could not load public program lists.");
    process.exitCode = 1;
    return;
  }
  console.log("Fresh public programs (passive lists only):\n");
  for (const program of result.programs.slice(0, 15)) {
    console.log(`- ${program.name} · ${program.platform} · ${program.url}`);
  }
  console.log("\nPick one program in the UI, or run: huntdesk scan --url <program-url>");
}

async function runScan(args: string[]): Promise<void> {
  if (hasFlag(args, "--lab")) {
    const session = practiceLabSession();
    console.log("Practice Lab · simulated, no network scan");
    console.log(session.program.inScope);
    console.log("Known lab issues: reflected XSS on /search, IDOR on /notes/:id");
    console.log("Open the UI for the full guided lab: huntdesk serve");
    return;
  }

  const url = argValue(args, "--url");
  if (!url) {
    console.error("Pass --url with a program URL or a domain you are allowed to test.");
    process.exitCode = 1;
    return;
  }

  const tregKey = process.env.HUNTDESK_TREG_KEY?.trim();
  const lookup = await lookupProgram({ url, tregKey: tregKey || undefined });
  if (!lookup.ok || !lookup.scope) {
    console.error(lookup.error || lookup.fallback || "Could not derive scope.");
    process.exitCode = 1;
    return;
  }

  const hosts = [...new Set(parseScopeLines(lookup.scope.inScope).flatMap((line) => extractHosts(line)))];
  console.log(`Program: ${lookup.scope.name}`);
  console.log(`Derived hosts: ${hosts.join(", ") || "(none)"}`);
  for (const note of lookup.passiveNotes ?? []) console.log(`Note: ${note}`);

  if (!hasFlag(args, "--i-am-authorized")) {
    console.log("\nPassive lookup only. Active scan stays off until you pass --i-am-authorized.");
    console.log("Only do that for a bounty program in-scope asset, a target you own, or Practice Lab.");
    return;
  }

  const program: ProgramScope = lookup.scope;
  for (const host of hosts.slice(0, 8)) {
    const target = `https://${host}/`;
    const hit = await scanAuthorizedUrl({ url: target, authorized: true, program, method: "GET" });
    if (!hit.ok) {
      console.log(`${target} blocked: ${hit.error}`);
      continue;
    }
    console.log(`${target} -> HTTP ${hit.status}${hit.waf ? " · WAF/rate signal" : ""}`);
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
}

async function main(): Promise<void> {
  const [, , command = "help", ...rest] = process.argv;
  if (command === "fresh" || command === "cari") {
    await runFresh();
    return;
  }
  if (command === "scan") {
    await runScan(rest);
    return;
  }
  if (command === "hunt") {
    await runOvernightHunt(rest);
    return;
  }
  printHelp();
}

void main();
