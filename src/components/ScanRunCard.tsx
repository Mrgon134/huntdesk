"use client";

import {
  AlertTriangle,
  Clock3,
  Brain,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  FileText,
  Loader2,
  Moon,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Terminal,
} from "lucide-react";
import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { analyzeNextStep, formatWait, plainFinding, plainLeadAction } from "@/lib/post-scan";
import type { Finding, OvernightDuration, RankedLead, ScanPhase, ScanRunData, ScanToolCallLog } from "@/lib/types";
import { MarkdownBody } from "./MarkdownBody";
import { ReportDownload } from "./ReportDownload";

const PHASES: Array<{ id: ScanPhase; label: string }> = [
  { id: "scope", label: "Scope" },
  { id: "recon", label: "Recon" },
  { id: "probing", label: "Probing" },
  { id: "analysis", label: "Analysis" },
  { id: "report", label: "Report" },
];

type Props = {
  scan: ScanRunData;
  messageId: string;
  busy: boolean;
  onRetry?: (messageId: string) => void;
  onContinue?: (messageId: string) => void;
  onGoDeeper?: (messageId: string) => void;
  onStartOvernight?: (messageId: string, duration: OvernightDuration) => void;
  onChaseLead?: (messageId: string, lead: RankedLead) => void;
  onWaitOvernight?: (messageId: string) => void;
  savedAt?: number;
  onStop?: () => void;
  onDraftFindingReport?: (finding: Finding) => void;
};

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
  return `${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
}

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
          {expandable ? (open ? <ChevronDown size={13} /> : <ChevronRight size={13} />) : null}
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

function VerdictFindingRow({
  finding,
  onDraft,
}: {
  finding: Finding;
  onDraft?: (finding: Finding) => void;
}) {
  const [showEv, setShowEv] = useState(false);
  return (
    <div className="hd-verdict-finding">
      <div className="hd-verdict-finding-top">
        <div className="hd-verdict-badges">
          <span className="hd-sev-pill" data-sev={finding.severity}>
            {finding.severity.toUpperCase()}
          </span>
          {finding.confidence ? (
            <span className="hd-conf-pill" data-conf={finding.confidence}>
              Confidence: {finding.confidence}
            </span>
          ) : null}
          <span className="hd-worthy-pill" data-worthy={finding.reportWorthy ? "yes" : "no"}>
            {finding.reportWorthy ? "Report-worthy" : "Info / Low bounty"}
          </span>
        </div>
        {onDraft ? (
          <button
            type="button"
            className="hd-btn hd-btn-primary hd-btn-xs"
            onClick={() => onDraft(finding)}
          >
            <FileText size={12} />
            Draft report
          </button>
        ) : null}
      </div>
      <strong>{finding.title}</strong>
      {finding.asset ? (
        <div className="hd-verdict-url">
          <code>{finding.asset}</code>
        </div>
      ) : null}
      <p className="hd-help">{finding.summary}</p>
      {finding.reportWorthyReason ? (
        <div className="hd-verdict-reason">{finding.reportWorthyReason}</div>
      ) : null}
      {finding.evidenceRequest || finding.evidenceResponse || finding.poc ? (
        <div style={{ marginTop: 6 }}>
          <button
            type="button"
            className="hd-link-btn"
            onClick={() => setShowEv((v) => !v)}
          >
            {showEv ? "Hide evidence" : "Show request / response evidence"}
          </button>
          {showEv ? (
            <pre className="hd-tool-pre" style={{ marginTop: 6 }}>
              {[
                finding.evidenceRequest ? `Request:\n${finding.evidenceRequest}` : "",
                finding.evidenceResponse ? `\nResponse:\n${finding.evidenceResponse}` : "",
                !finding.evidenceRequest && !finding.evidenceResponse && finding.poc ? finding.poc : "",
              ]
                .filter(Boolean)
                .join("\n")}
            </pre>
          ) : null}
        </div>
      ) : null}
      <ReportDownload finding={finding} />
    </div>
  );
}

export function ScanRunCard({
  scan,
  messageId,
  busy,
  onRetry,
  onContinue,
  onGoDeeper,
  onStartOvernight,
  onStop,
  onDraftFindingReport,
  onChaseLead,
  onWaitOvernight,
  savedAt,
}: Props) {
  const reduce = useReducedMotion();
  const [overnightOpen, setOvernightOpen] = useState(false);
  const [overnightDuration, setOvernightDuration] = useState<OvernightDuration>("4h");
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), scan.overnight?.active ? 1000 : 30_000);
    return () => clearInterval(id);
  }, [scan.overnight?.active]);

  const phaseIndex = PHASES.findIndex((p) => p.id === scan.phase);
  const findings = scan.findings ?? [];
  const notCovered = scan.verdict?.notCovered ?? scan.notCovered ?? [];
  const finished = scan.status === "done" || (scan.status === "stopped" && Boolean(scan.verdict));
  const analysis = analyzeNextStep(scan, savedAt, nowTick);
  const showRateNotice = analysis.rateLimits.length > 0;

  const verdictView = (
    <>
{/* 1. Prominent Verdict Card at the TOP */}
      {scan.verdict ? (
        <section className="hd-verdict-card" data-status={scan.verdict.status}>
          <div className="hd-verdict-head">
            <div className="hd-verdict-title">
              {scan.verdict.status === "bugs_found" ? <Bug size={18} /> : <ShieldCheck size={18} />}
              <h3>
                {scan.verdict.status === "bugs_found"
                  ? `🐞 Found ${scan.verdict.bugCount} potential bug${scan.verdict.bugCount === 1 ? "" : "s"}`
                  : "No bug confirmed yet"}
              </h3>
            </div>
            <span className="hd-verdict-pass">
              Pass #{scan.passNumber ?? 1} · {scan.mode ?? "standard"}
            </span>
          </div>
          <p className="hd-verdict-summary">{scan.verdict.reportWorthySummary}</p>

          {findings.length > 0 ? (
            <div className="hd-verdict-findings">
              {findings.map((finding) => (
                <VerdictFindingRow
                  key={finding.id}
                  finding={finding}
                  onDraft={onDraftFindingReport}
                />
              ))}
            </div>
          ) : null}

          {notCovered.length > 0 ? (
            <div className="hd-not-covered">
              <div className="hd-kicker">What was NOT covered in this pass</div>
              <ul>
                {notCovered.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}


    </>
  );

  const overnightView = (
    <>
{/* 2. Overnight Hunt Live Banner */}
      {scan.overnight?.active ? (
        <div className="hd-overnight-banner">
          <div className="hd-overnight-top">
            <div className="hd-overnight-title">
              <Moon size={15} />
              <strong>Overnight Hunt (Nginep) Active</strong>
              <span className="hd-overnight-pill">
                {scan.overnight.duration === "until_stopped" ? "Until stopped" : scan.overnight.duration}
              </span>
            </div>
            {onStop ? (
              <button type="button" className="hd-btn hd-stop hd-btn-xs" onClick={onStop}>
                <Square size={11} />
                Stop overnight
              </button>
            ) : null}
          </div>
          <div className="hd-overnight-stats">
            <span>Elapsed: {formatElapsed(nowTick - scan.overnight.startedAt)}</span>
            <span>Passes: {scan.overnight.passesCompleted}</span>
            <span>Steps: {scan.overnight.stepsCompleted}/{scan.overnight.maxSteps}</span>
            <span>Findings: {findings.length}</span>
            <span>{scan.overnight.wakeLockActive ? "Wake Lock on" : "Keep tab open"}</span>
          </div>
        </div>
      ) : null}


    </>
  );

  const morningView = (
    <>
{/* 3. Morning Summary Card */}
      {scan.morningSummary ? (
        <section className="hd-morning-card">
          <div className="hd-kicker">Morning Summary · Overnight Hunt Finished</div>
          <strong>{scan.morningSummary.headline}</strong>
          <p className="hd-help">
            Ran {formatElapsed(scan.morningSummary.elapsedMs)} · {scan.morningSummary.passesCompleted} pass(es) ·{" "}
            {scan.morningSummary.stepsCompleted} steps · {scan.morningSummary.findingsCount} finding(s)
          </p>
          {scan.morningSummary.highlights.length > 0 ? (
            <ul>
              {scan.morningSummary.highlights.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}


    </>
  );

  const activityView = (
    <>
{/* 4. Scan Header & 5-Phase Bar */}
      <div className="hd-scan-card-head">
        <div className="hd-scan-card-title">
          <Terminal size={14} />
          <strong>
            Live Agent Scan · {scan.programName}
            {scan.stepCount ? ` (step ${scan.stepCount})` : ""}
          </strong>
        </div>
        <span className="hd-scan-status-pill" data-status={scan.status}>
          {scan.status === "running"
            ? scan.isThinking
              ? `Thinking (${scan.thinkingElapsedSec ?? 0}s)`
              : "Scanning"
            : scan.status === "done"
              ? "Complete"
              : scan.status === "stopped"
                ? "Stopped"
                : "Paused (retryable)"}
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

      {/* 5. Live Reasoning Model Thinking Indicator + Collapsible Preview */}
      {scan.isThinking || scan.thinkingPreview ? (
        <div className="hd-thinking-box" data-active={scan.isThinking ? "true" : undefined}>
          <div className="hd-thinking-head">
            <span className="hd-thinking-label">
              {scan.isThinking ? <Loader2 size={13} className="hd-spin" /> : <Brain size={13} />}
              {scan.isThinking
                ? `Model is thinking… (${scan.thinkingElapsedSec ?? 0}s)`
                : `Model thought for ${scan.thinkingElapsedSec ?? 0}s`}
            </span>
          </div>
          {scan.thinkingPreview ? (
            <details className="hd-details" style={{ marginTop: 6 }}>
              <summary>Thinking preview</summary>
              <pre className="hd-tool-pre" style={{ marginTop: 6 }}>{scan.thinkingPreview}</pre>
            </details>
          ) : null}
        </div>
      ) : null}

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


    </>
  );

  const errorView = (
    <>
{/* 6. Error + Retry (never a dead end) */}
      {scan.error ? (
        <div className="hd-scan-error">
          <div>{scan.error}</div>
          {scan.canRetryStep && onRetry && !busy ? (
            <button
              type="button"
              className="hd-btn hd-btn-primary hd-btn-xs"
              style={{ marginTop: 8 }}
              onClick={() => onRetry(messageId)}
            >
              <RefreshCw size={12} />
              Retry this step
            </button>
          ) : null}
        </div>
      ) : null}


    </>
  );

  const summaryView = (
    <>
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


    </>
  );

  const actionsView = (
    <>
{/* 7. Big Continue / Go Deeper / Overnight Hunt Actions */}
      {scan.status !== "running" && !busy ? (
        <div className="hd-scan-actions">
          <div className="hd-scan-action-row">
            {onContinue ? (
              <button
                type="button"
                className="hd-btn hd-btn-primary"
                onClick={() => onContinue(messageId)}
              >
                <Play size={14} />
                Continue
              </button>
            ) : null}
            {onGoDeeper ? (
              <button
                type="button"
                className="hd-btn"
                onClick={() => onGoDeeper(messageId)}
              >
                <Compass size={14} />
                Go deeper
              </button>
            ) : null}
            {onStartOvernight ? (
              <button
                type="button"
                className="hd-btn"
                onClick={() => setOvernightOpen((v) => !v)}
              >
                <Moon size={14} />
                Overnight hunt (Nginep)
              </button>
            ) : null}
          </div>

          {overnightOpen && onStartOvernight ? (
            <div className="hd-overnight-picker">
              <div className="hd-kicker">Overnight hunt duration</div>
              <div className="hd-chips" style={{ marginTop: 6 }}>
                {(["1h", "4h", "8h", "until_stopped"] as OvernightDuration[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className="hd-chip-btn"
                    data-active={overnightDuration === d}
                    onClick={() => setOvernightDuration(d)}
                  >
                    {d === "until_stopped" ? "Until stopped" : d}
                  </button>
                ))}
                <button
                  type="button"
                  className="hd-btn hd-btn-primary hd-btn-xs"
                  onClick={() => {
                    setOvernightOpen(false);
                    onStartOvernight(messageId, overnightDuration);
                  }}
                >
                  Start overnight hunt
                </button>
              </div>
              <p className="hd-help" style={{ marginTop: 8 }}>
                Runs step-by-step while this browser tab stays open (uses Screen Wake Lock when supported &amp; resumes on reload). For true unattended overnight runs with the browser closed, use the local CLI:{" "}
                <code>npx huntdesk hunt --overnight --hours 8 &lt;program-url&gt;</code>
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );

  return (
    <article className={`hd-scan-card${finished || scan.waitingUntil ? " hd-scan-card-guided" : ""}`}>
      {finished ? (
        <section className="hd-result-simple hd-verdict-card" data-status={scan.verdict?.status ?? "no_bug_confirmed"}>
          <div className="hd-verdict-title">
            {analysis.kind === "bugs" ? null : analysis.kind === "limited" ? <Clock3 size={20} /> : <ShieldCheck size={20} />}
            <h3>{analysis.verdict}</h3>
          </div>

          {analysis.findings[0] ? (
            <div className="hd-result-top-bug">
              <strong>{plainFinding(analysis.findings[0])}</strong>
              <span className="hd-help">
                {analysis.findings[0].reportWorthy
                  ? "This looks worth reporting to the program."
                  : "Review it before deciding whether to report it."}
              </span>
              {onDraftFindingReport && (analysis.nextLead || analysis.rateLimits.length > 0) ? (
                <button
                  type="button"
                  className="hd-link-btn"
                  onClick={() => onDraftFindingReport(analysis.findings[0])}
                >
                  Write a report about this bug
                </button>
              ) : null}
            <ReportDownload finding={analysis.findings[0]} />
            </div>
          ) : null}

          {showRateNotice ? (
            <p className="hd-result-rate">
              ⏰ This target is rate-limited for ~{formatWait((analysis.topBlocked ? analysis.waitUntil! : analysis.earliest ?? nowTick + 60_000) - nowTick)}.{" "}
              {analysis.nextLead
                ? "I'll keep the other leads going."
                : onStartOvernight
                  ? "I can check it for you once the website lets us try again."
                  : "Please try again later."}
            </p>
          ) : null}

          {analysis.nextLead && onChaseLead ? (
            <motion.div initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
              <button
                type="button"
                className="hd-btn hd-btn-primary hd-result-primary"
                disabled={busy}
                onClick={() => onChaseLead(messageId, analysis.nextLead!)}
              >
                <span aria-hidden="true">▶</span>
                <span>
                  {analysis.topBlocked ? "Chase the next lead: " : "Chase the top lead: "}
                  {plainLeadAction(analysis.nextLead)} (recommended)
                </span>
              </button>
            </motion.div>
          ) : analysis.rateLimits.length > 0 && onWaitOvernight ? (
            <button
              type="button"
              className="hd-btn hd-btn-primary hd-result-primary"
              disabled={busy}
              onClick={() => onWaitOvernight(messageId)}
            >
              <Moon size={18} />
              <span>Wait and check again automatically (recommended)</span>
            </button>
          ) : analysis.findings[0] && onDraftFindingReport ? (
            <button
              type="button"
              className="hd-btn hd-btn-primary hd-result-primary"
              disabled={busy}
              onClick={() => onDraftFindingReport(analysis.findings[0])}
            >
              <FileText size={18} />
              <span>Write a report for this bug (recommended)</span>
            </button>
          ) : onGoDeeper ? (
            <button
              type="button"
              className="hd-btn hd-btn-primary hd-result-primary"
              disabled={busy}
              onClick={() => onGoDeeper(messageId)}
            >
              <span aria-hidden="true">▶</span>
              <span>Check the website more thoroughly (recommended)</span>
            </button>
          ) : null}

          <p className="hd-help hd-result-hint">
            {analysis.nextLead
              ? "One click and HuntDesk checks this for you, using only the parts of the website you're allowed to test."
              : analysis.rateLimits.length > 0
                ? "HuntDesk will wait without contacting the website, then try again. Keep this tab open."
                : analysis.findings[0] && onDraftFindingReport
                  ? "You'll be able to review and edit the report before sharing it."
                  : "HuntDesk will take it from here after one click."}
          </p>

        </section>
      ) : null}
      {scan.waitingUntil ? (
        <section className="hd-result-simple hd-verdict-card">
          <div className="hd-verdict-title">
            <Clock3 size={20} />
            <h3>Waiting to check again in ~{formatWait(scan.waitingUntil - nowTick)}</h3>
          </div>
          <p className="hd-help">
            The website asked us to pause. HuntDesk will automatically check again when the wait is over.
            Keep this tab open until then.
          </p>
          {onStop ? (
            <button type="button" className="hd-btn hd-result-stop" onClick={onStop}>
              <Square size={13} /> Stop waiting
            </button>
          ) : null}
        </section>
      ) : null}
      {!finished && !scan.waitingUntil ? verdictView : null}
      {!scan.waitingUntil ? overnightView : null}
      {finished && scan.error ? errorView : null}
      {finished || scan.waitingUntil ? (
        <details className="hd-result-more" key={`${scan.passNumber ?? 1}-${scan.waitingUntil ? "wait" : "done"}`}>
          <summary>
            <span>See all leads &amp; options</span>
            <ChevronDown size={15} aria-hidden="true" />
          </summary>
          <div className="hd-result-more-body">
            {finished ? verdictView : null}
            {actionsView}
            {morningView}
            {summaryView}
            {activityView}
          </div>
        </details>
      ) : (
        <>
          {morningView}
          {activityView}
          {errorView}
          {summaryView}
          {actionsView}
        </>
      )}
    </article>
  );
}
