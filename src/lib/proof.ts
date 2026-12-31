import { findingToMarkdown } from "./report";
import type { Finding, HuntSession } from "./types";
import { createZip, downloadBytes } from "./zip";

function selectedFinding(session: HuntSession): Finding | undefined {
  return session.findings.find((item) => item.id === session.selectedFindingId) ?? session.findings[0];
}

export function buildProofFiles(session: HuntSession): Array<{ name: string; text: string }> {
  const finding = selectedFinding(session);
  const evidence = session.evidence.slice(0, 12);
  const files = [
    {
      name: "README.txt",
      text: [
        "HuntDesk proof package",
        `Program: ${session.program.name || "Untitled"}`,
        "Attach this ZIP on the program submit page.",
        "Screenshots are placeholders unless you add your own captures.",
      ].join("\n"),
    },
    {
      name: "repro.md",
      text: finding ? findingToMarkdown(finding, session) : session.reportMarkdown || "No finding selected.",
    },
    {
      name: "screenshot-placeholder.txt",
      text: "Add a screenshot of the issue here before you submit. HuntDesk did not capture the live page.",
    },
  ];

  evidence.forEach((item, index) => {
    files.push({
      name: `evidence/${index + 1}-${item.kind}.txt`,
      text: [item.title, item.request || "", item.response || item.note || ""].filter(Boolean).join("\n\n"),
    });
  });
  return files;
}

export function downloadProofPackage(session: HuntSession): void {
  downloadBytes("huntdesk-proof.zip", createZip(buildProofFiles(session)));
}

export function downloadAirgapPack(session: HuntSession, password: string): void {
  const files = [
    ...buildProofFiles(session),
    { name: "report.md", text: session.reportMarkdown || "No report drafted yet." },
    { name: "scope.txt", text: `IN SCOPE\n${session.program.inScope}\n\nOUT OF SCOPE\n${session.program.outOfScope}` },
    {
      name: "README-AIRGAP.txt",
      text: password
        ? "This pack is password-protected. Open it with a ZIP tool that supports traditional ZIP passwords."
        : "No password was set. Keep this folder on the restricted machine.",
    },
  ];
  downloadBytes(password ? "huntdesk-airgap-locked.zip" : "huntdesk-airgap.zip", createZip(files, password || undefined));
}
