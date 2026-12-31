import type { Finding, HuntSession } from "./types";

export type TriageFlag = {
  level: "block" | "warn" | "ok";
  text: string;
};

export function triagePreview(session: HuntSession): TriageFlag[] {
  const finding = session.findings.find((item) => item.id === session.selectedFindingId) ?? session.findings[0];
  if (!finding) return [{ level: "block", text: "No finding is selected." }];

  const flags: TriageFlag[] = [];
  if (session.evidence.length === 0) flags.push({ level: "block", text: "Missing evidence. Attach a request and response." });
  if (!finding.steps || finding.steps.trim().length < 40) {
    flags.push({ level: "block", text: "Repro steps are too short for a triager to follow." });
  }
  const impact = `${finding.businessImpact || ""} ${finding.impact || ""}`.toLowerCase();
  if (!impact.trim() || /bad|issue|problem|vulnerability/.test(impact) && impact.length < 80) {
    flags.push({ level: "warn", text: "Impact language is weak. Say what an attacker can do to the business." });
  }
  if (finding.duplicateHint) flags.push({ level: "warn", text: finding.duplicateHint });
  if (!finding.asset) flags.push({ level: "warn", text: "No asset URL is named." });
  if (!session.reportMarkdown) flags.push({ level: "warn", text: "Draft the report before you submit." });
  if (flags.length === 0) flags.push({ level: "ok", text: "Triager preview: evidence, repro, and impact look complete enough to review." });
  return flags;
}

export function triageFinding(finding: Finding, session: HuntSession): TriageFlag[] {
  return triagePreview({ ...session, selectedFindingId: finding.id });
}
