import type { BugType, Severity } from "./types";

const DEFAULTS: Record<BugType, { vector: string; score: number; severity: Severity }> = {
  xss: { vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N", score: 6.1, severity: "medium" },
  idor: { vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N", score: 6.5, severity: "medium" },
  ssrf: { vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:N/A:N", score: 7.7, severity: "high" },
  sqli: { vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", score: 9.8, severity: "critical" },
  "auth-bypass": { vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N", score: 9.1, severity: "critical" },
  csrf: { vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:H/A:N", score: 6.5, severity: "medium" },
  "open-redirect": { vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N", score: 6.1, severity: "medium" },
  "info-disclosure": { vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N", score: 5.3, severity: "medium" },
  "business-logic": { vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:N/I:H/A:N", score: 6.5, severity: "medium" },
  misconfig: { vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N", score: 5.3, severity: "low" },
  other: { vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N", score: 5.3, severity: "medium" },
};

export function cvssFor(bugType: BugType = "other") {
  return DEFAULTS[bugType] ?? DEFAULTS.other;
}

export function severityFromScore(score: number): Severity {
  if (score >= 9) return "critical";
  if (score >= 7) return "high";
  if (score >= 4) return "medium";
  if (score > 0) return "low";
  return "info";
}

export function estimateBounty(severity: Severity, min?: number, max?: number): { low: number; high: number } | null {
  if (min == null && max == null) return null;
  const floor = min ?? 0;
  const ceil = max ?? floor;
  const bands: Record<Severity, [number, number]> = {
    critical: [0.7, 1],
    high: [0.4, 0.75],
    medium: [0.15, 0.45],
    low: [0.05, 0.2],
    info: [0, 0.05],
  };
  const [a, b] = bands[severity];
  return {
    low: Math.round(floor + (ceil - floor) * a),
    high: Math.round(floor + (ceil - floor) * b),
  };
}
