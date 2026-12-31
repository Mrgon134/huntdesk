"use client";

import { motion } from "motion/react";
import { LOTTIE_EMPTY } from "@/lib/lottie";
import { PLATFORM_LABELS } from "@/lib/program";
import { bountyRoi } from "@/lib/roi";
import { extractHosts, parseScopeLines, scopeGuardLabel } from "@/lib/scope";
import type { DiscoverResult, FreshProgram, HuntSession, LookupResult, PlatformId } from "@/lib/types";
import { DiscoverPanel } from "./DiscoverPanel";
import { LottieMark } from "./LottieMark";
import { VikeyLink } from "./VikeyLink";

const PLATFORMS: PlatformId[] = [
  "hackerone",
  "bugcrowd",
  "intigriti",
  "yeswehack",
  "synack",
  "hackenproof",
  "immunefi",
  "openbugbounty",
];

type Props = {
  session: HuntSession;
  hasKey: boolean;
  lookupInput: string;
  tokenInput: string;
  lookupBusy: boolean;
  lookupError: string;
  discoverOpen: boolean;
  discoverBusy: boolean;
  discoverResult: DiscoverResult | null;
  command: string;
  briefDraft: string;
  onBriefDraft: (value: string) => void;
  onBuildBrief: () => void;
  onWatch: () => void;
  onLookupInput: (value: string) => void;
  onTokenInput: (value: string) => void;
  onCommand: (value: string) => void;
  onCommandSubmit: () => void;
  onFreshBug: () => void;
  onDiscover: () => void;
  onPickProgram: (program: FreshProgram) => void;
  onCloseDiscover: () => void;
  onStartLab: () => void;
  onOpenSettings: () => void;
  onOpenAdvanced: () => void;
};

export function ProgramStep({
  session,
  hasKey,
  lookupInput,
  tokenInput,
  lookupBusy,
  lookupError,
  discoverOpen,
  discoverBusy,
  discoverResult,
  command,
  briefDraft,
  onBriefDraft,
  onBuildBrief,
  onWatch,
  onLookupInput,
  onTokenInput,
  onCommand,
  onCommandSubmit,
  onFreshBug,
  onDiscover,
  onPickProgram,
  onCloseDiscover,
  onStartLab,
  onOpenSettings,
  onOpenAdvanced,
}: Props) {
  const guard = scopeGuardLabel(session.program);
  const hosts = [...new Set(parseScopeLines(session.program.inScope).flatMap((line) => extractHosts(line)))];
  const empty = !session.program.name && !session.program.inScope;
  const roi = bountyRoi(session);

  if (discoverOpen) {
    return (
      <div className="hd-panel-body">
        <DiscoverPanel busy={discoverBusy} result={discoverResult} onPick={onPickProgram} onClose={onCloseDiscover} />
      </div>
    );
  }

  return (
    <>
      <div className="hd-panel-body">
        <div className="hd-stack">
          <div className="hd-hero">
            <LottieMark animation={LOTTIE_EMPTY} size={64} />
            <div>
              <h1>Fresh bug / Cari bug</h1>
              <p className="hd-help" style={{ marginTop: 8 }}>
                Pick a program or paste a program URL. HuntDesk finds the in-scope hosts for you, then
                scans that whole authorized surface. You do not type a scope list. Practice Lab is a
                fake target if you just want to try the flow.
              </p>
            </div>
            <div className="hd-chips">
              <button className="hd-btn hd-btn-primary hd-fresh" type="button" onClick={onFreshBug} disabled={lookupBusy}>
                {lookupBusy ? "Finding scope…" : "Fresh bug / Cari bug"}
              </button>
              <button className="hd-btn" type="button" onClick={onStartLab}>
                Practice Lab
              </button>
              <button className="hd-btn" type="button" onClick={onDiscover}>
                Scan fresh bug
              </button>
              <button className="hd-btn" type="button" onClick={onOpenSettings}>
                {hasKey ? "Provider setup" : "Add Vikey key"}
              </button>
            </div>
            {!hasKey ? (
              <p className="hd-help">
                Practice Lab works without a key. Live model help needs a Vikey key stored in this
                browser. <VikeyLink />
              </p>
            ) : null}
          </div>

          <div className="hd-chips">
            {PLATFORMS.map((platform) => (
              <span className="hd-chip" key={platform}>
                {PLATFORM_LABELS[platform]}
              </span>
            ))}
          </div>

          <label className="hd-label">
            Program or target URL
            <input
              className="hd-input"
              value={lookupInput}
              placeholder="https://hackerone.com/security or example.com"
              onChange={(event) => onLookupInput(event.target.value)}
            />
          </label>

          <label className="hd-label">
            Or type a command
            <div className="hd-composer-row">
              <input
                className="hd-input"
                value={command}
                placeholder="scan fresh bug, scan fresh bro, cari bug"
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

          {session.advanced ? (
            <label className="hd-label">
              Platform token (optional, stays on this device)
              <input
                className="hd-input"
                type="password"
                autoComplete="off"
                value={tokenInput}
                placeholder="username:token or bearer"
                onChange={(event) => onTokenInput(event.target.value)}
              />
            </label>
          ) : null}

          {lookupError ? <p className="hd-error">{lookupError}</p> : null}
          {session.record?.fallback ? <p className="hd-help">{session.record.fallback}</p> : null}
          {session.scopeNotice ? <p className="hd-notice">{session.scopeNotice}</p> : null}

          <label className="hd-label">
            Hunt brief from a writeup
            <textarea
              className="hd-textarea"
              value={briefDraft}
              placeholder="Paste a writeup URL or the writeup text"
              onChange={(event) => onBriefDraft(event.target.value)}
            />
          </label>
          <button className="hd-btn" type="button" onClick={onBuildBrief}>
            Turn writeup into a hunt checklist
          </button>
          {session.huntBrief ? (
            <div className="hd-card">
              <div className="hd-card-head">Hunt brief · {session.huntBrief.patterns.join(", ")}</div>
              <div className="hd-stack" style={{ padding: 12 }}>
                {session.huntBrief.checklist.map((item) => (
                  <p className="hd-help" key={item}>
                    {item}
                  </p>
                ))}
              </div>
            </div>
          ) : null}

          {session.record ? (
            <motion.article className="hd-card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              <div className="hd-card-head">
                {PLATFORM_LABELS[session.record.platform]} · {session.record.name}
              </div>
              <div className="hd-stack" style={{ padding: 12 }}>
                <p className="hd-help">{session.record.reputation.note}</p>
                <p className="hd-help">
                  Worth hunting? {roi.score}/100 · {roi.label}
                </p>
                {roi.reasons.slice(0, 3).map((reason) => (
                  <p className="hd-help" key={reason}>
                    {reason}
                  </p>
                ))}
                <button className="hd-btn" type="button" onClick={onWatch}>
                  Watch this program for scope changes
                </button>
                {session.record.bounty ? (
                  <p className="hd-help">
                    Bounty {session.record.bounty.currency} {session.record.bounty.min ?? "?"}–
                    {session.record.bounty.max ?? "?"}
                  </p>
                ) : null}
              </div>
            </motion.article>
          ) : null}

          {!empty ? (
            <div className="hd-card">
              <div className="hd-card-head">Derived scope · {guard.label}</div>
              <div className="hd-stack" style={{ padding: 12 }}>
                <p className="hd-help">
                  These hosts were filled automatically. Edit them only in Advanced if something looks
                  wrong.
                </p>
                <div className="hd-chips">
                  {hosts.slice(0, 24).map((host) => (
                    <span className="hd-chip" key={host}>
                      {host}
                    </span>
                  ))}
                </div>
                {session.reconNotes?.length ? (
                  <div className="hd-stack">
                    <div className="hd-kicker">Passive recon notes</div>
                    {session.reconNotes.slice(0, 8).map((note) => (
                      <p className="hd-help" key={note}>
                        {note}
                      </p>
                    ))}
                  </div>
                ) : null}
                {session.advanced ? (
                  <p className="hd-help">Advanced is on. Open the desk to edit the raw scope list.</p>
                ) : (
                  <button className="hd-btn hd-btn-ghost" type="button" onClick={onOpenAdvanced}>
                    Edit scope in Advanced
                  </button>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
      <div className="hd-footer-actions">
        <span className={`hd-badge ${guard.tone === "ready" ? "hd-badge-ready" : ""}`}>{guard.label}</span>
        <button className="hd-btn hd-btn-primary" type="button" onClick={onFreshBug} disabled={lookupBusy}>
          Continue
        </button>
      </div>
    </>
  );
}

export function applyLookup(session: HuntSession, result: LookupResult): HuntSession {
  if (!result.ok || !result.scope) return session;
  return {
    ...session,
    program: result.scope,
    record: result.program
      ? {
          ...result.program,
          previousInScope: session.program.inScope || undefined,
          previousOutOfScope: session.program.outOfScope || undefined,
        }
      : session.record,
    step: "program",
    authorization: null,
  };
}
