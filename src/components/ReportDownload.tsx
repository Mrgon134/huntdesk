"use client";

import { createContext, useContext, useState } from "react";
import { Download, FileText } from "lucide-react";
import { buildEvidenceReport, findingEvidence, reportFilename, reportToMarkdown } from "@/lib/evidence-report";
import { labelReportMarkdown } from "@/lib/report-parts";
import type { Finding, HuntSession } from "@/lib/types";
import { ReportSubmissionWarning } from "./ReportSubmissionWarning";

export const ReportSessionContext = createContext<HuntSession | null>(null);

function save(data: BlobPart, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function ReportDownload({ finding, hideWarning = false }: { finding: Finding; hideWarning?: boolean }) {
  const session = useContext(ReportSessionContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!session || findingEvidence(finding, session).length === 0) return null;

  async function download(format: "md" | "pdf") {
    setError("");
    try {
      const blocks = buildEvidenceReport(finding, session);
      if (format === "md") {
        save(labelReportMarkdown(reportToMarkdown(blocks)), "text/markdown;charset=utf-8", reportFilename(finding, "md", session));
      } else {
        setBusy(true);
        const { reportToPdf } = await import("@/lib/evidence-report-pdf");
        const bytes = await reportToPdf(blocks);
        save(new Uint8Array(bytes).buffer, "application/pdf", reportFilename(finding, "pdf", session));
      }
    } catch {
      setError(format === "pdf"
        ? "PDF gagal dibuat. Coba lagi atau unduh versi Markdown."
        : "Laporan gagal diunduh. Coba lagi ya.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hd-report-download" role="group" aria-label={"Download report: " + finding.title}>
      {hideWarning ? null : <ReportSubmissionWarning finding={finding} />}
      <span><Download size={13} aria-hidden="true" /> Download Report</span>
      <button type="button" className="hd-btn hd-btn-xs" disabled={busy} onClick={() => void download("pdf")}>
        <FileText size={12} aria-hidden="true" /> {busy ? "Generating PDF…" : "Download PDF"}
      </button>
      <button type="button" className="hd-btn hd-btn-xs" disabled={busy} onClick={() => void download("md")}>
        Download .md
      </button>
      {error ? <span className="hd-report-download-error" role="alert">{error}</span> : null}
    </div>
  );
}
