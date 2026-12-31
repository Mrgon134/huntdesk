import { cvssFor, estimateBounty } from "./cvss";
import { evaluateScope } from "./scope";
import { BUG_TEMPLATES, translateImpact } from "./templates";
import type { ChecklistItem, Finding, HuntSession, ReportPrefs } from "./types";

function voiceLine(prefs: ReportPrefs, formal: string, casual: string): string {
  return prefs.voice === "casual" ? casual : formal;
}

export function humanizeFinding(finding: Finding, session: HuntSession): Finding {
  const bugType = finding.bugType ?? "other";
  const template = BUG_TEMPLATES[bugType];
  const cvss = cvssFor(bugType);
  return {
    ...finding,
    summary: finding.summary.trim() || template.summary,
    impact: finding.impact.trim() || template.impact,
    businessImpact: finding.businessImpact?.trim() || translateImpact(finding.impact, bugType),
    remediation: finding.remediation.trim() || template.remediation,
    layman: finding.layman?.trim() || template.layman,
    cvssVector: finding.cvssVector || cvss.vector,
    cvssScore: finding.cvssScore ?? cvss.score,
    asset: finding.asset || session.program.inScope.split("\n")[0] || "",
    poc: finding.poc || finding.steps,
  };
}

export function findingToMarkdown(finding: Finding, session: HuntSession): string {
  const item = humanizeFinding(finding, session);
  const prefs = session.reportPrefs;
  const inconsistentInfo = item.severity === "info" && ((item.cvssScore ?? 0) > 0 || Boolean(item.cvssVector));
  const cvssScore = inconsistentInfo ? undefined : item.cvssScore;
  const cvssVector = inconsistentInfo ? "" : item.cvssVector;
  const poc = (item.poc || "").trim();
  const duplicatePoc = !poc || poc === (item.steps || "").trim();
  const bounty = estimateBounty(item.severity, session.record?.bounty?.min, session.record?.bounty?.max);
  const lines = [
    `# ${item.title}`,
    "",
    `**Program:** ${session.program.name || "Untitled program"}`,
    `**Severity:** ${item.severity}${cvssScore != null ? ` (${cvssScore})` : ""}`,
    cvssVector ? `**CVSS:** ${cvssVector}` : "",
    `**Asset:** ${item.asset || "See scope"}`,
    bounty ? `**Bounty range estimate:** ${session.record?.bounty?.currency ?? "USD"} ${bounty.low}–${bounty.high}` : "",
    "",
    "## Summary",
    voiceLine(prefs, item.summary, item.summary),
    "",
    "## Steps to reproduce",
    item.steps,
    ...(duplicatePoc ? [] : ["", "## Proof of concept", poc]),
    "",
    "## Impact",
    item.businessImpact || item.impact,
    "",
    "## Remediation",
    item.remediation,
    "",
    "## References",
    item.references || "Program policy and the affected endpoint.",
  ].filter((line) => line !== "");

  if (prefs.aiAssisted) {
    lines.push("", "This report was drafted with AI assistance and reviewed by the hunter.");
  }
  return lines.join("\n");
}

export function sessionReportMarkdown(session: HuntSession): string {
  const finding = session.findings.find((item) => item.id === session.selectedFindingId) ?? session.findings[0];
  if (!finding) return "";
  return findingToMarkdown(finding, session);
}

export function buildChecklist(session: HuntSession): ChecklistItem[] {
  const finding = session.findings.find((item) => item.id === session.selectedFindingId) ?? session.findings[0];
  const asset = finding?.asset || session.program.inScope.split("\n")[0] || "";
  const inScope = asset ? evaluateScope(asset, session.program).allowed : session.program.inScope.trim().length > 0;
  return [
    { id: "scope", label: "In-scope verified", done: inScope },
    { id: "finding", label: "Finding recorded", done: Boolean(finding) },
    { id: "steps", label: "Repro is clear", done: Boolean(finding?.steps.trim()) },
    { id: "evidence", label: "Evidence complete", done: session.evidence.length > 0 },
    { id: "impact", label: "Impact stated", done: Boolean(finding?.impact.trim() || finding?.businessImpact?.trim()) },
    { id: "dup", label: "Duplicate check noted", done: Boolean(finding?.duplicateHint) },
    { id: "fix", label: "Remediation suggested", done: Boolean(finding?.remediation.trim()) },
  ];
}

export function checklistScore(items: ChecklistItem[]): number {
  if (items.length === 0) return 0;
  return Math.round((items.filter((item) => item.done).length / items.length) * 100);
}
