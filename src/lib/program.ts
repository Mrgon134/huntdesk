import { createId } from "./ids";
import type { PlatformId, ProgramRecord, ProgramScope, Reputation } from "./types";

export const PLATFORM_LABELS: Record<PlatformId, string> = {
  hackerone: "HackerOne",
  bugcrowd: "Bugcrowd",
  intigriti: "Intigriti",
  yeswehack: "YesWeHack",
  synack: "Synack",
  hackenproof: "HackenProof",
  immunefi: "Immunefi",
  openbugbounty: "Open Bug Bounty",
  vdp: "VDP / security.txt",
  manual: "Manual",
  practice: "Practice Lab",
};

export function emptyReputation(note = "No public stats yet."): Reputation {
  return { source: "unknown", note };
}

export function sampleReputation(): Reputation {
  return {
    source: "sample",
    responseHours: 48,
    averageBounty: 750,
    reports: 120,
    note: "Sample figures for the demo. Live stats appear when the platform publishes them.",
  };
}

export function makeRecord(partial: Partial<ProgramRecord> & { name: string; platform: PlatformId }): ProgramRecord {
  return {
    id: partial.id ?? createId("prog"),
    name: partial.name,
    platform: partial.platform,
    handle: partial.handle,
    url: partial.url,
    submitUrl: partial.submitUrl,
    rules: partial.rules,
    bounty: partial.bounty,
    reputation: partial.reputation ?? emptyReputation(),
    importedAt: partial.importedAt ?? Date.now(),
    previousInScope: partial.previousInScope,
    previousOutOfScope: partial.previousOutOfScope,
    scopeDiff: partial.scopeDiff,
    fallback: partial.fallback,
  };
}

export function scopeFromLists(name: string, inScope: string[], outOfScope: string[], practice = false): ProgramScope {
  return {
    name,
    inScope: inScope.filter(Boolean).join("\n"),
    outOfScope: outOfScope.filter(Boolean).join("\n"),
    isPracticeLab: practice,
  };
}

export function diffScope(previous: string | undefined, next: string): { added: string[]; removed: string[] } {
  const prev = new Set(
    (previous ?? "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  );
  const curr = new Set(
    next
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  );
  return {
    added: [...curr].filter((item) => !prev.has(item)),
    removed: [...prev].filter((item) => !curr.has(item)),
  };
}

export function submitUrlFor(platform: PlatformId, handle?: string, url?: string): string | undefined {
  if (platform === "hackerone" && handle) return `https://hackerone.com/${handle}/reports/new`;
  if (platform === "bugcrowd" && handle) return `https://bugcrowd.com/engagements/${handle}`;
  if (platform === "intigriti" && handle) return `https://app.intigriti.com/programs/${handle}`;
  if (platform === "yeswehack" && handle) return `https://yeswehack.com/programs/${handle}`;
  if (platform === "immunefi" && handle) return `https://immunefi.com/bug-bounty/${handle}/information/`;
  if (platform === "hackenproof" && handle) return `https://hackenproof.com/programs/${handle}`;
  if (platform === "openbugbounty") return "https://www.openbugbounty.org/";
  if (platform === "synack") return "https://www.synack.com/";
  return url;
}

export function detectPlatform(raw: string): { platform: PlatformId; handle?: string; url: string } | null {
  const text = raw.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text.includes("://") ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "hackerone.com" || host.endsWith(".hackerone.com")) {
    return { platform: "hackerone", handle: parts[0], url: url.toString() };
  }
  if (host === "bugcrowd.com" || host.endsWith(".bugcrowd.com")) {
    const handle = parts[0] === "engagements" ? parts[1] : parts[0];
    return { platform: "bugcrowd", handle, url: url.toString() };
  }
  if (host.includes("intigriti.com")) {
    const handle = parts[0] === "programs" ? parts[2] || parts[1] : parts[0];
    return { platform: "intigriti", handle, url: url.toString() };
  }
  if (host.includes("yeswehack.com")) {
    const handle = parts[0] === "programs" ? parts[1] : parts[0];
    return { platform: "yeswehack", handle, url: url.toString() };
  }
  if (host.includes("synack.com")) {
    return { platform: "synack", handle: parts[0], url: url.toString() };
  }
  if (host.includes("hackenproof.com")) {
    const handle = parts[0] === "programs" ? parts[1] : parts[0];
    return { platform: "hackenproof", handle, url: url.toString() };
  }
  if (host.includes("immunefi.com")) {
    const handle = parts[0] === "bug-bounty" ? parts[1] : parts[0];
    return { platform: "immunefi", handle, url: url.toString() };
  }
  if (host.includes("openbugbounty.org")) {
    return { platform: "openbugbounty", handle: parts[0], url: url.toString() };
  }
  return null;
}

export function domainFromInput(raw: string): string | null {
  const text = raw.trim().toLowerCase();
  if (!text) return null;
  try {
    const url = new URL(text.includes("://") ? text : `https://${text}`);
    return url.hostname.replace(/^www\./, "");
  } catch {
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(text)) return text.replace(/^www\./, "");
    return null;
  }
}
