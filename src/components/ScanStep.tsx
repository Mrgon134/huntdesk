"use client";

import { motion } from "motion/react";
import { LOTTIE_SCAN } from "@/lib/lottie";
import { extractHosts, parseScopeLines } from "@/lib/scope";
import type { HuntSession, ScanMode } from "@/lib/types";
import type { ScanProgress } from "@/lib/scanner";
import { LottieMark } from "./LottieMark";
import { MarkdownBody } from "./MarkdownBody";
import { ProgressRing } from "./ProgressRing";

type Props = {
  session: HuntSession;
  busy: boolean;
  progress: ScanProgress | null;
  openApiDraft: string;
  onOpenApiDraft: (value: string) => void;
  onImportOpenApi: () => void;
  onAuthorize: (accepted: boolean) => void;
  onMode: (mode: ScanMode) => void;
  onRate: (ms: number) => void;
  onScan: () => void;
  onStop: () => void;
  command: string;
  onCommand: (value: string) => void;
  onCommandSubmit: () => void;
  onBack: () => void;
  onContinue: () => void;
};

export function ScanStep({
  session,
  busy,
  progress,
  openApiDraft,
  onOpenApiDraft,
  onImportOpenApi,
  onAuthorize,
  onMode,
  onRate,
  onScan,
  onStop,
  command,
  onCommand,
  onCommandSubmit,
  onBack,
  onContinue,
}: Props) {
  const authorized = Boolean(session.authorization?.accepted);
  const percent = progress ? Math.round((progress.current / Math.max(progress.total, 1)) * 100) : 0;
  const hosts = [...new Set(parseScopeLines(session.program.inScope).flatMap((line) => extractHosts(line)))];

  return (
    <>
      <div className="hd-panel-body">
        <div className="hd-stack">
          <h2 style={{ margin: 0, letterSpacing: "-0.03em" }}>Scan the whole derived scope</h2>
          <p className="hd-help">
            Fresh bug checks every derived in-scope host together: pages, security.txt, robots,
            sitemap, and linked in-scope URLs. Safe mode is the default. Deep scan is opt-in. Out of
            scope hosts stay blocked. Practice Lab never leaves this browser. Press Stop or type
            stop to halt every in-flight request.
          </p>
          <button className="hd-btn hd-stop" type="button" onClick={onStop}>
            Stop
          </button>
          <label className="hd-label">
            Or type stop
            <div className="hd-composer-row">
              <input
                className="hd-input"
                value={command}
                placeholder="stop"
                onChange={(event) => onCommand(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    onCommandSubmit();
                  }
                }}
              />
              <button className="hd-btn" type="button" onClick={onCommandSubmit}>
                Go
              </button>
            </div>
          </label>

          <div className="hd-chips">
            {hosts.slice(0, 20).map((host) => (
              <span className="hd-chip" key={host}>
                {host}
              </span>
            ))}
          </div>

          {session.program.isPracticeLab ? (
            <p className="hd-help">Practice Lab is a fictional target. Confirm below, then hunt.</p>
          ) : (
            <label className="hd-check">
              <input
                type="checkbox"
                checked={Boolean(session.authorization?.accepted)}
                onChange={(event) => onAuthorize(event.target.checked)}
              />
              I&apos;m authorized to test this / it&apos;s in an active bounty program.
            </label>
          )}
          {session.authorization?.accepted ? (
            <p className="hd-help">Authorization saved at {new Date(session.authorization.at).toLocaleString()}.</p>
          ) : null}

          {session.program.isPracticeLab ? (
            <label className="hd-check">
              <input
                type="checkbox"
                checked={Boolean(session.authorization?.accepted)}
                onChange={(event) => onAuthorize(event.target.checked)}
              />
              This is the Practice Lab. I understand the target is fictional.
            </label>
          ) : null}

          <div className="hd-chips">
            <button
              className="hd-chip"
              type="button"
              data-active={session.scanMode === "safe"}
              onClick={() => onMode("safe")}
            >
              Safe scan
            </button>
            <button
              className="hd-chip"
              type="button"
              data-active={session.scanMode === "deep"}
              onClick={() => onMode("deep")}
            >
              Deep scan
            </button>
          </div>

          {session.advanced ? (
            <>
              <label className="hd-label">
                Pause between requests ({session.scanRateMs} ms)
                <input
                  type="range"
                  min={400}
                  max={2000}
                  step={100}
                  value={session.scanRateMs}
                  onChange={(event) => onRate(Number(event.target.value))}
                />
              </label>
              <label className="hd-label">
                OpenAPI import (optional)
                <textarea
                  className="hd-textarea"
                  value={openApiDraft}
                  placeholder='{"paths":{"/v1/notes":{}}}'
                  onChange={(event) => onOpenApiDraft(event.target.value)}
                />
              </label>
              <button className="hd-btn" type="button" onClick={onImportOpenApi}>
                Add OpenAPI paths to this scan
              </button>
            </>
          ) : null}

          {busy ? (
            <div className="hd-scan-live">
              <LottieMark animation={LOTTIE_SCAN} size={72} />
              <ProgressRing value={percent} label="Scan progress" />
              <div>
                <div className="hd-step-title">Scanning the program surface</div>
                <div className="hd-step-detail">{progress?.label ?? "Preparing"}</div>
              </div>
            </div>
          ) : null}

          {session.findings.length > 0 ? (
            <p className="hd-help">{session.findings.length} findings streamed in so far.</p>
          ) : null}

          {session.timeline.length > 0 ? (
            <div className="hd-stack">
              {session.timeline.slice(-8).map((step, index) => (
                <motion.div
                  className="hd-step"
                  key={step.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.04 }}
                >
                  <span className={`hd-dot hd-dot-${step.status === "info" ? "running" : step.status}`} />
                  <div>
                    <div className="hd-step-title">
                      <MarkdownBody text={step.title} />
                    </div>
                    <div className="hd-step-detail">
                      <MarkdownBody text={step.detail} />
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <div className="hd-footer-actions">
        <button className="hd-btn" type="button" onClick={onBack}>
          Back
        </button>
        <div className="hd-chips">
          <button className="hd-btn hd-stop" type="button" onClick={onStop} disabled={!busy}>
            Stop
          </button>
          <button className="hd-btn hd-btn-primary hd-fresh" type="button" onClick={onScan} disabled={!authorized || busy}>
            {busy ? "Scanning…" : "Fresh bug / Cari bug"}
          </button>
          <button className="hd-btn" type="button" onClick={onContinue} disabled={session.evidence.length === 0}>
            Review findings
          </button>
        </div>
      </div>
    </>
  );
}
