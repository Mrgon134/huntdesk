import { PRODUCT_NAME } from "./product";
import type { ChecklistItem, Finding, HuntSession, ProgramScope } from "./types";

export function findingToMarkdown(finding: Finding, program: ProgramScope): string {
  return `# ${finding.title}

**Program:** ${program.name || "Untitled program"}
**Severity:** ${finding.severity}
**Asset:** ${program.inScope.split("\n")[0] || "See scope"}

## Summary
${finding.summary}

## Steps to reproduce
${finding.steps}

## Impact
${finding.impact}

## Remediation
${finding.remediation}

---
Drafted in ${PRODUCT_NAME}. Confirm scope and impact before submitting to a program.
`;
}

export function sessionReportMarkdown(session: HuntSession): string {
  if (session.findings.length === 0) {
    return "";
  }
  return session.findings
    .map((finding) => findingToMarkdown(finding, session.program))
    .join("\n\n");
}

export function buildChecklist(session: HuntSession): ChecklistItem[] {
  const finding = session.findings[0];
  return [
    {
      id: "scope",
      label: "In-scope hosts are listed",
      done: session.program.inScope.trim().length > 0,
    },
    {
      id: "finding",
      label: "A finding is recorded",
      done: session.findings.length > 0,
    },
    {
      id: "steps",
      label: "Reproduction steps are written",
      done: Boolean(finding?.steps.trim()),
    },
    {
      id: "evidence",
      label: "Evidence is attached",
      done: session.evidence.length > 0,
    },
    {
      id: "impact",
      label: "Impact is described",
      done: Boolean(finding?.impact.trim()),
    },
    {
      id: "fix",
      label: "Remediation is suggested",
      done: Boolean(finding?.remediation.trim()),
    },
  ];
}

export function checklistScore(items: ChecklistItem[]): number {
  if (items.length === 0) return 0;
  const done = items.filter((item) => item.done).length;
  return Math.round((done / items.length) * 100);
}
