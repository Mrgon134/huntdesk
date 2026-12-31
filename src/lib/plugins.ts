import idorPack from "../../plugins/idor-numeric.json";
import jwtPack from "../../plugins/jwt-leak.json";
import type { HuntSession } from "./types";

export type HunterPlugin = {
  id: string;
  name: string;
  version: number;
  description: string;
  match?: {
    urlPattern?: string;
    evidencePattern?: string;
    bugTypes?: string[];
  };
  advice: string;
};

export const BUILTIN_PLUGINS: HunterPlugin[] = [idorPack as HunterPlugin, jwtPack as HunterPlugin];

export function parsePluginPack(raw: string): HunterPlugin | null {
  try {
    const parsed = JSON.parse(raw) as HunterPlugin;
    if (!parsed?.id || !parsed.name || !parsed.advice) return null;
    return parsed;
  } catch {
    if (raw.trim().startsWith("#")) {
      return {
        id: `md-${raw.slice(0, 24)}`,
        name: raw.split("\n")[0]?.replace(/^#\s*/, "") || "Markdown skill",
        version: 1,
        description: "Markdown skill pack",
        advice: raw.slice(0, 1200),
      };
    }
    return null;
  }
}

function safeTest(pattern: string | undefined, value: string): boolean {
  if (!pattern) return false;
  try {
    return new RegExp(pattern, "i").test(value);
  } catch {
    return false;
  }
}

export function runPlugins(session: HuntSession, extra: HunterPlugin[] = []): string[] {
  const packs = [...BUILTIN_PLUGINS, ...extra];
  const haystacks = [
    ...session.findings.map((item) => `${item.asset ?? ""} ${item.title} ${item.bugType ?? ""}`),
    ...session.evidence.map((item) => `${item.title} ${item.request ?? ""} ${item.response ?? ""} ${item.note ?? ""}`),
  ];
  const notes: string[] = [];
  for (const pack of packs) {
    const hit = haystacks.some((text) => {
      const typeHit = session.findings.some((finding) => pack.match?.bugTypes?.includes(finding.bugType ?? ""));
      return typeHit || safeTest(pack.match?.urlPattern, text) || safeTest(pack.match?.evidencePattern, text);
    });
    if (hit) notes.push(`${pack.name}: ${pack.advice}`);
  }
  return notes;
}
