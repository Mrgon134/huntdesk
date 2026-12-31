"use client";

import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Loader2, ShieldAlert, Terminal } from "lucide-react";
import { useState } from "react";
import type { ScanPhase, ScanRunData, ScanToolCallLog } from "@/lib/types";
import { MarkdownBody } from "./MarkdownBody";

const PHASES: Array<{ id: ScanPhase; label: string }> = [
  { id: "scope", label: "Scope" },
  { id: "recon", label: "Recon" },
  { id: "probing", label: "Probing" },
  { id: "analysis", label: "Analysis" },
  { id: "report", label: "Report" },
];

function ToolCallRow({ item }: { item: ScanToolCallLog }) {
  const [open, setOpen] = useState(false);
  const expandable = Boolean(item.request || item.responseExcerpt || item.detail);

  return (
    <div className="hd-tool-row" data-status={item.status}>
      <button
        type="button"
        className="hd-tool-row-head"
        onClick={() => expandable && setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="hd-tool-row-icon" aria-hidden="true">
          {item.status === "running" ? (
            <Loader2 size={13} className="hd-spin" />
          ) : item.status === "blocked" ? (
            <ShieldAlert size={13} />
          ) : item.status === "warn" || item.status === "error" ? (
            <AlertTriangle size={13} />
          ) : (
            <CheckCircle2 size={13} />
          )}
        </span>
        <span className="hd-tool-row-label">{item.label}</span>
        <span className="hd-tool-row-meta">
          {item.durationMs != null ? <span className="hd-tool-ms">{item.durationMs}ms</span> : null}
          {expandable ? open ? <ChevronDown size={13} /> : <ChevronRight size={13} /> : null}
        </span>
      </button>
      {item.summary && !open ? <div className="hd-tool-row-sub">{item.summary}</div> : null}
      {open ? (
        <div className="hd-tool-row-body">
          {item.request ? (
            <div>
              <div className="hd-tool-body-kicker">Request</div>
              <pre className="hd-tool-pre">{item.request}</pre>
            </div>
          ) : null}
          {item.responseExcerpt || item.detail ? (
            <div>
              <div className="hd-tool-body-kicker">Output</div>
              <pre className="hd-tool-pre">{item.responseExcerpt || item.detail}</pre>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function ScanRunCard({ scan }: { scan: ScanRunData }) {
  const phaseIndex = PHASES.findIndex((p) => p.id === scan.phase);

  return (
    <article className="hd-scan-card">
      <div className="hd-scan-card-head">
        <div className="hd-scan-card-title">
          <Terminal size={14} />
          <strong>Live Agent Scan · {scan.programName}</strong>
        </div>
        <span className="hd-scan-status-pill" data-status={scan.status}>
          {scan.status === "running"
            ? "Scanning"
            : scan.status === "done"
              ? "Complete"
              : scan.status === "stopped"
                ? "Stopped"
                : "Error"}
        </span>
      </div>

      <ol className="hd-phase-bar" aria-label="Scan phases">
        {PHASES.map((phase, idx) => {
          const done = scan.status === "done" || scan.completedPhases.includes(phase.id) || idx < phaseIndex;
          const active = scan.status === "running" && scan.phase === phase.id;
          return (
            <li
              key={phase.id}
              className="hd-phase-step"
              data-done={done ? "true" : undefined}
              data-active={active ? "true" : undefined}
            >
              <span className="hd-phase-dot" />
              <span>{phase.label}</span>
            </li>
          );
        })}
      </ol>

      {scan.reasoning.length > 0 ? (
        <div className="hd-scan-reasoning">
          {scan.reasoning.slice(-4).map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </div>
      ) : null}

      {scan.toolCalls.length > 0 ? (
        <div className="hd-tool-list">
          {scan.toolCalls.map((item) => (
            <ToolCallRow key={item.id} item={item} />
          ))}
        </div>
      ) : null}

      {scan.error ? <div className="hd-scan-error">{scan.error}</div> : null}

      {scan.summaryMarkdown ? (
        <div className="hd-scan-summary">
          <MarkdownBody text={scan.summaryMarkdown} />
        </div>
      ) : null}

      {scan.coverage ? (
        <div className="hd-coverage-box">
          <div className="hd-kicker">
            Coverage summary · {scan.coverage.httpRequests} HTTP requests ·{" "}
            {(scan.coverage.durationMs / 1000).toFixed(1)}s
          </div>
          {scan.coverage.hostsCovered.length > 0 ? (
            <p className="hd-help" style={{ marginTop: 4 }}>
              Hosts tested: <code>{scan.coverage.hostsCovered.join(", ")}</code>
            </p>
          ) : null}
          <div className="hd-coverage-grid">
            {scan.coverage.checks.map((check) => (
              <div key={check.name} className="hd-coverage-item" data-status={check.status}>
                <span className="hd-coverage-count">{check.count}</span>
                <span className="hd-coverage-name">{check.name}</span>
                {check.note ? <span className="hd-coverage-note">{check.note}</span> : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {scan.rankedLeads && scan.rankedLeads.length > 0 ? (
        <div className="hd-leads-box">
          <div className="hd-kicker">Ranked leads</div>
          <div className="hd-leads-list">
            {scan.rankedLeads.map((lead, idx) => (
              <div key={idx} className="hd-lead-item">
                <div className="hd-lead-head">
                  <span className="hd-priority-pill" data-priority={lead.priority}>
                    {lead.priority}
                  </span>
                  <strong>{lead.title}</strong>
                </div>
                <div className="hd-help">
                  <code>{lead.target}</code> — {lead.reason}
                </div>
                <div className="hd-lead-next">Next: {lead.nextStep}</div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {scan.nextManualTests && scan.nextManualTests.length > 0 ? (
        <div className="hd-manual-box">
          <div className="hd-kicker">Suggested next manual tests</div>
          <ul>
            {scan.nextManualTests.map((step, idx) => (
              <li key={idx}>{step}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
}
