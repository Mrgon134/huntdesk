"use client";

import { Check, Circle } from "lucide-react";
import { useState } from "react";
import { buildChecklist, checklistScore } from "@/lib/report";
import type { HuntSession } from "@/lib/types";
import { ReportDownload } from "./ReportDownload";
import { findingEvidence } from "@/lib/evidence-report";

type Props = {
  session: HuntSession;
  onExport: () => void;
  onDraftReport: () => void;
};

export function EvidencePanel({ session, onExport, onDraftReport }: Props) {
  const [tab, setTab] = useState<"evidence" | "report">("evidence");
  const checklist = buildChecklist(session);
  const score = checklistScore(checklist);
  const empty = session.evidence.length === 0 && session.findings.length === 0;

  return (
    <section className="hd-panel" data-panel="evidence">
      <header className="hd-panel-head">
        <div className="hd-tabs">
          <button
            className="hd-tab"
            type="button"
            data-active={tab === "evidence"}
            onClick={() => setTab("evidence")}
          >
            Evidence
          </button>
          <button
            className="hd-tab"
            type="button"
            data-active={tab === "report"}
            onClick={() => setTab("report")}
          >
            Report
          </button>
        </div>
        <span className="hd-score">{score}%</span>
      </header>
      <div className="hd-panel-body">
        {tab === "evidence" ? (
          empty ? (
            <div className="hd-empty">
              <h2>Evidence lands here</h2>
              <p>
                Request and response cards, screenshot placeholders, and the submit
                checklist fill in as the agent records a finding. Start Practice Lab to
                see the drawer populate.
              </p>
            </div>
          ) : (
            <div className="hd-stack">
              <div>
                <div className="hd-kicker" style={{ marginBottom: 8 }}>
                  Ready to submit?
                </div>
                <div className="hd-stack" style={{ gap: 6 }}>
                  {checklist.map((item) => (
                    <div className="hd-check" key={item.id} data-done={item.done}>
                      {item.done ? <Check size={14} /> : <Circle size={14} />}
                      <span>{item.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              {session.findings.filter((f) => findingEvidence(f, session).length > 0).map((f) => (
                <article className="hd-card" key={"report-" + f.id}>
                  <div className="hd-card-head">{f.title}</div>
                  <div style={{ padding: 12 }}><ReportDownload finding={f} /></div>
                </article>
              ))}

              {session.evidence.map((item) => (
                <article className="hd-card" key={item.id}>
                  <div className="hd-card-head">{item.title}</div>
                  {item.kind === "screenshot" ? (
                    <div className="hd-shot">{item.note || "Screenshot placeholder"}</div>
                  ) : null}
                  {item.request ? <pre className="hd-pre">{item.request}</pre> : null}
                  {item.response ? <pre className="hd-pre">{item.response}</pre> : null}
                  {item.note && item.kind !== "screenshot" ? (
                    <pre className="hd-pre">{item.note}</pre>
                  ) : null}
                </article>
              ))}
            </div>
          )
        ) : session.reportMarkdown ? (
          <div className="hd-stack">
            <div className="hd-chips">
              <button className="hd-btn hd-btn-primary" type="button" onClick={onExport}>
                Export markdown
              </button>
              <button className="hd-btn" type="button" onClick={onDraftReport}>
                Refresh draft
              </button>
            </div>
            <pre className="hd-pre" style={{ padding: 0 }}>
              {session.reportMarkdown}
            </pre>
          </div>
        ) : (
          <div className="hd-empty">
            <h2>No report yet</h2>
            <p>
              After a finding is recorded, HuntDesk writes a HackerOne-style skeleton:
              title, severity, steps, impact, and remediation.
            </p>
            <button className="hd-btn" type="button" onClick={onDraftReport}>
              Draft from findings
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
