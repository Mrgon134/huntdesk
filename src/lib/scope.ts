import type { ProgramScope, ScopeVerdict } from "./types";

const HOST_RE =
  /(?:https?:\/\/)?(?:\*\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+|\[[0-9a-f:.]+\])/gi;

export function parseScopeLines(block: string): string[] {
  return block
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}

export function extractHosts(text: string): string[] {
  const hosts = new Set<string>();
  const matches = text.matchAll(HOST_RE);
  for (const match of matches) {
    const host = match[1]?.toLowerCase();
    if (host) hosts.add(host);
  }
  return [...hosts];
}

function ruleHost(rule: string): { host: string; wildcard: boolean } {
  const normalized = rule.toLowerCase().replace(/^https?:\/\//, "").split("/")[0] ?? "";
  const wildcard = normalized.startsWith("*.");
  return { host: wildcard ? normalized.slice(2) : normalized, wildcard };
}

function hostMatches(candidate: string, rule: string): boolean {
  const { host, wildcard } = ruleHost(rule);
  if (!host) return false;
  if (candidate === host) return true;
  if (wildcard) return candidate.endsWith(`.${host}`);
  return candidate.endsWith(`.${host}`);
}

function ruleMatchesTarget(rule: string, target: string, hosts: string[]): boolean {
  const haystack = target.toLowerCase();
  const { host } = ruleHost(rule);
  if (hosts.some((candidate) => hostMatches(candidate, rule))) return true;
  if (host && haystack.includes(host)) return true;
  return haystack.includes(rule.toLowerCase());
}

export function evaluateScope(target: string, program: ProgramScope): ScopeVerdict {
  const trimmed = target.trim();
  if (!trimmed) {
    return { allowed: false, reason: "No target was provided." };
  }

  const inRules = parseScopeLines(program.inScope);
  const outRules = parseScopeLines(program.outOfScope);
  const hosts = extractHosts(trimmed);

  if (inRules.length === 0) {
    return {
      allowed: false,
      reason: "Add in-scope hosts before testing. Practice Lab can fill this for you.",
    };
  }

  for (const rule of outRules) {
    if (ruleMatchesTarget(rule, trimmed, hosts)) {
      return {
        allowed: false,
        reason: `Out of scope: ${rule}`,
        matched: rule,
      };
    }
  }

  for (const rule of inRules) {
    if (ruleMatchesTarget(rule, trimmed, hosts)) {
      return {
        allowed: true,
        reason: `In scope via ${rule}`,
        matched: rule,
      };
    }
  }

  if (hosts.length === 0) {
    return {
      allowed: false,
      reason: "Could not read a host from that target. Paste a URL or hostname from the in-scope list.",
    };
  }

  return {
    allowed: false,
    reason: `${hosts[0]} is not on the in-scope list. HuntDesk will not discuss or test it.`,
  };
}

export function scopeGuardLabel(program: ProgramScope): {
  tone: "ready" | "warn" | "idle";
  label: string;
} {
  const inCount = parseScopeLines(program.inScope).length;
  if (program.isPracticeLab && inCount > 0) {
    return { tone: "ready", label: "Lab in scope" };
  }
  if (inCount === 0) {
    return { tone: "idle", label: "Scope not set" };
  }
  return { tone: "ready", label: `${inCount} in-scope ${inCount === 1 ? "entry" : "entries"}` };
}

export function mentionedOutOfScope(text: string, program: ProgramScope): string | null {
  const hosts = extractHosts(text);
  for (const host of hosts) {
    const verdict = evaluateScope(host, program);
    if (!verdict.allowed && parseScopeLines(program.inScope).length > 0) {
      return host;
    }
  }
  return null;
}
