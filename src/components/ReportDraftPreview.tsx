"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { buildEvidenceReport, findingEvidence, reportToMarkdown } from "@/lib/evidence-report";
import { BODY_LABEL, splitReportMarkdown, TITLE_LABEL } from "@/lib/report-parts";
import type { Finding, HuntSession } from "@/lib/types";
import { MarkdownBody } from "./MarkdownBody";
import { ReportSubmissionWarning } from "./ReportSubmissionWarning";

export function findReportFinding(markdown: string, session: HuntSession): Finding | undefined {
  const { title } = splitReportMarkdown(markdown);
  const matches = session.findings.filter((f) => (f.title.trim() || "Security finding") === title || f.title === title);
  return matches.find((f) => f.id === session.selectedFindingId) ?? matches[0];
}

export function ReportDraftPreview({ markdown, session }: { markdown: string; session: HuntSession }) {
  const finding = findReportFinding(markdown, session);
  const source = finding && findingEvidence(finding, session).length > 0
    ? reportToMarkdown(buildEvidenceReport(finding, session))
    : markdown;
  const { title, body, guide } = splitReportMarkdown(source);
  const [copied, setCopied] = useState<"title" | "body" | null>(null);
  const [error, setError] = useState("");

  async function copy(part: "title" | "body") {
    const value = part === "title" ? title : body;
    setError("");
    try {
      try {
        await navigator.clipboard.writeText(value);
      } catch {
        const area = document.createElement("textarea");
        area.value = value;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        area.remove();
        if (!ok) throw new Error("copy failed");
      }
      setCopied(part);
      window.setTimeout(() => setCopied((c) => c === part ? null : c), 2000);
    } catch {
      setError("Gagal menyalin. Pilih teksnya lalu salin manual ya.");
    }
  }

  return (
    <div className="hd-report-parts">
      <ReportSubmissionWarning finding={finding} markdown={body} />
      <p className="hd-help hd-report-parts-intro">
        Isi dua kolom terpisah di halaman submit. Klik tombol salin, lalu paste ke kolom yang sesuai.
      </p>
      <section className="hd-report-part hd-report-part-title" aria-label={TITLE_LABEL}>
        <div className="hd-report-part-head">
          <strong>{TITLE_LABEL}</strong>
          <button type="button" className="hd-btn hd-btn-xs" disabled={!title} onClick={() => void copy("title")}>
            {copied === "title" ? <Check size={12} /> : <Copy size={12} />}
            {copied === "title" ? "Judul tersalin" : "Salin judul"}
          </button>
        </div>
        <div className="hd-report-part-content hd-report-title-text">{title || "(Judul belum tersedia)"}</div>
      </section>
      <section className="hd-report-part" aria-label={BODY_LABEL}>
        <div className="hd-report-part-head">
          <strong>{BODY_LABEL}</strong>
          <button type="button" className="hd-btn hd-btn-xs" onClick={() => void copy("body")}>
            {copied === "body" ? <Check size={12} /> : <Copy size={12} />}
            {copied === "body" ? "Body tersalin" : "Salin body"}
          </button>
        </div>
        <div className="hd-report-part-content hd-report-body-content">
          <MarkdownBody text={body} />
        </div>
      </section>
      {error ? <p className="hd-help" role="alert">{error}</p> : null}
      {guide ? (
        <details className="hd-report-guide">
          <summary>Panduan submit (jangan ditempel ke laporan)</summary>
          <MarkdownBody text={guide.replace(/^## Panduan submit\s*/, "")} />
        </details>
      ) : null}
    </div>
  );
}
