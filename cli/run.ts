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
  printHelp();
}

void main();
