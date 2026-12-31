"use client";

import { ReportDownload } from "./ReportDownload";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { VIKEY_SIGNUP_URL } from "@/lib/product";
import { PLATFORM_LABELS } from "@/lib/program";
import type {
  ChatMessage,
  Finding,
  FreshProgram,
  HuntSession,
  OvernightDuration,
  RankedLead,
  ScopeCardData,
  TimelineStep,
} from "@/lib/types";
import { MarkdownBody } from "./MarkdownBody";
import { ModelFooter } from "./ModelBadge";
import { ScanRunCard } from "./ScanRunCard";

type Props = {
  session: HuntSession;
  draft: string;
  busy: boolean;
  composer: string;
  pendingAuth: boolean;
  progressLabel: string;
  onComposer: (value: string) => void;
  onSend: () => void;
  onPickProgram: (program: FreshProgram) => void;
  onConfirmAuth: () => void;
  onDeclineAuth: () => void;
  onCopyReport: () => void;
  onOpenSubmit: () => void;
  onOpenSettings: () => void;
  onStartPracticeLab: () => void;
  onToggleCandidate: (messageId: string, host: string) => void;
  onRetryScan: (messageId: string) => void;
  onContinueScan: (messageId: string) => void;
  onGoDeeperScan: (messageId: string) => void;
  onStartOvernight: (messageId: string, duration: OvernightDuration) => void;
  onChaseLead: (messageId: string, lead: RankedLead) => void;
  onWaitOvernight: (messageId: string) => void;
  onStopScan: () => void;
  onDraftFindingReport: (finding: Finding) => void;
};

function FindingCard({
  finding,
  onDraft,
}: {
  finding: Finding;
  onDraft: (finding: Finding) => void;
}) {
  return (
    <article className="hd-chat-card">
      <div className="hd-kicker">
        {finding.severity}
        {finding.cvssScore != null ? ` · CVSS ${finding.cvssScore}` : ""}
        {finding.confidence ? ` · ${finding.confidence} confidence` : ""}
      </div>
      <strong>{finding.title}</strong>
      <p className="hd-help">{finding.layman || finding.summary}</p>
      {finding.asset ? (
        <p className="hd-help">
          <code>{finding.asset}</code>
        </p>
      ) : null}
      <div className="hd-chips" style={{ marginTop: 8 }}>
        <button type="button" className="hd-btn hd-btn-primary hd-btn-xs" onClick={() => onDraft(finding)}>
          Draft report
        </button>
      </div>
      <ReportDownload finding={finding} />
      {finding.poc ? (
        <details className="hd-details" style={{ marginTop: 8 }}>
          <summary>Request / response evidence</summary>
          <pre className="hd-tool-pre" style={{ marginTop: 6 }}>{finding.poc}</pre>
        </details>
      ) : null}
    </article>
  );
}

function ScopeCard({
  card,
  messageId,
  onToggleCandidate,
}: {
  card: ScopeCardData;
  messageId: string;
  onToggleCandidate: (messageId: string, host: string) => void;
}) {
  const confirmed = new Set(card.confirmedCandidates ?? []);
  return (
    <article className="hd-chat-card hd-scope-card">
      <div className="hd-scope-card-head">
        <div className="hd-kicker">Program Scope Extracted</div>
        {card.fetchedUrl ? (
          <span className="hd-fetch-pill">
            {card.fetchedStatus ? `GET ${card.fetchedStatus}` : "Parsed paste"}
          </span>
        ) : null}
      </div>
      <strong>{card.name}</strong>
      {card.bounty ? <p className="hd-help">{card.bounty}</p> : null}

      <div className="hd-scope-group">
        <div className="hd-scope-label">In scope (will be scanned)</div>
        <div className="hd-scope-pills">
          {card.inScope.map((item) => (
            <span key={item} className="hd-scope-pill" data-kind="in">
              {item}
            </span>
          ))}
        </div>
      </div>

      {card.outOfScope.length > 0 ? (
        <div className="hd-scope-group">
          <div className="hd-scope-label">Out of scope (blocked)</div>
          <div className="hd-scope-pills">
            {card.outOfScope.map((item) => (
              <span key={item} className="hd-scope-pill" data-kind="out">
                {item}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {card.rules && card.rules.length > 0 ? (
        <div className="hd-scope-group">
          <div className="hd-scope-label">Rules</div>
          <ul className="hd-scope-rules">
            {card.rules.map((rule, i) => (
              <li key={i}>{rule}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {card.candidateSubdomains.length > 0 ? (
        <details className="hd-details" style={{ marginTop: 10 }}>
          <summary>
            Discovered subdomains ({card.candidateSubdomains.length} candidates — need confirmation, not auto-scanned)
          </summary>
          {card.candidateNote ? (
            <p className="hd-help" style={{ marginTop: 6 }}>{card.candidateNote}</p>
          ) : null}
          <div className="hd-candidate-grid">
            {card.candidateSubdomains.map((host) => {
              const active = confirmed.has(host);
              return (
                <button
                  key={host}
                  type="button"
                  className="hd-candidate-chip"
                  data-active={active}
                  onClick={() => onToggleCandidate(messageId, host)}
                  title={active ? "Click to remove from scan scope" : "Click to include in scan scope"}
                >
                  <span>{active ? "✓" : "+"}</span>
                  <code>{host}</code>
                </button>
              );
            })}
          </div>
        </details>
      ) : null}

      <div className="hd-scope-meta">
        {card.submit ? <span>Submit: {card.submit}</span> : null}
        {card.link ? <span>Link: {card.link}</span> : null}
      </div>
    </article>
  );
}

export function ChatPanel({
  session,
  draft,
  busy,
  composer,
  pendingAuth,
  progressLabel,
  onComposer,
  onSend,
  onPickProgram,
  onConfirmAuth,
  onDeclineAuth,
  onCopyReport,
  onOpenSubmit,
  onOpenSettings,
  onStartPracticeLab,
  onToggleCandidate,
  onRetryScan,
  onContinueScan,
  onGoDeeperScan,
  onStartOvernight,
  onChaseLead,
  onWaitOvernight,
  onStopScan,
  onDraftFindingReport,
}: Props) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [session.messages, draft, session.timeline, progressLabel]);

  const empty = session.messages.length === 0 && !draft;
  const stopCommand = ["stop", "panic", "berhenti"].includes(composer.trim().toLowerCase());
  const chips = session.timeline.slice(-6);

  return (
    <section className="hd-panel hd-chat-panel" data-panel="chat">
      <div className="hd-panel-body">
        {empty ? (
          <div className="hd-empty hd-chat-empty">
            <h1>Paste a bug bounty post, program link, or say scan fresh</h1>
            <p>
              HuntDesk fetches the program page, extracts real scope with your AI model, asks once if
              you are authorized, then streams live tool calls right here.
            </p>
            <p className="hd-help">
              <Link href="/docs">Docs</Link>
              {" · "}
              <Link href="/how-it-works">How it works</Link>
            </p>
          </div>
        ) : (
          <div className="hd-msg-list">
            {session.messages.map((message: ChatMessage) => {
              const findingCard = message.card?.type === "finding" ? message.card : null;
              const finding = findingCard
                ? session.findings.find((item) => item.id === findingCard.findingId)
                : undefined;
              return (
                <article
                  key={message.id}
                  className={`hd-msg ${message.role === "user" ? "hd-msg-user" : ""}`}
                >
                  <div className="hd-msg-role">{message.role === "user" ? "You" : "HuntDesk"}</div>
                  <div className="hd-msg-body">
                    {message.content ? <MarkdownBody text={message.content} /> : null}

                    {message.card?.type === "scope" ? (
                      <ScopeCard
                        card={message.card}
                        messageId={message.id}
                        onToggleCandidate={onToggleCandidate}
                      />
                    ) : null}

                    {message.card?.type === "scan" ? (
                      <ScanRunCard
                        scan={message.card.scan}
                        messageId={message.id}
                        busy={busy}
                        onRetry={onRetryScan}
                        onContinue={onContinueScan}
                        onGoDeeper={onGoDeeperScan}
                        onStartOvernight={onStartOvernight}
                        onChaseLead={onChaseLead}
                        onWaitOvernight={onWaitOvernight}
                        savedAt={message.createdAt}
                        onStop={onStopScan}
                        onDraftFindingReport={onDraftFindingReport}
                      />
                    ) : null}

                    {message.card?.type === "need_key" ? (
                      <article className="hd-chat-card hd-need-key-card">
                        <div className="hd-kicker">API key required</div>
                        <strong>Connect a model to run the live agent</strong>
                        <p className="hd-help">{message.card.reason}</p>
                        <div className="hd-chips" style={{ marginTop: 10 }}>
                          <button className="hd-btn hd-btn-primary" type="button" onClick={onOpenSettings}>
                            Add API key in Settings
                          </button>
                          <a
                            className="hd-btn"
                            href={VIKEY_SIGNUP_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Get a Vikey key
                          </a>
                          <button className="hd-btn hd-btn-ghost" type="button" onClick={onStartPracticeLab}>
                            Try Practice Lab (Demo)
                          </button>
                        </div>
                      </article>
                    ) : null}

                    {message.card?.type === "intake" ? (
                      <article className="hd-chat-card">
                        <div className="hd-kicker">Program read</div>
                        <strong>{message.card.name}</strong>
                        {message.card.bounty ? <p className="hd-help">{message.card.bounty}</p> : null}
                        {message.card.scope.length ? (
                          <p className="hd-help">Scope hints: {message.card.scope.join(", ")}</p>
                        ) : null}
                        {message.card.submit ? <p className="hd-help">Submit: {message.card.submit}</p> : null}
                        {message.card.link ? <p className="hd-help">Link: {message.card.link}</p> : null}
                      </article>
                    ) : null}

                    {message.card?.type === "programs" ? (
                      <div className="hd-stack" style={{ marginTop: 10 }}>
                        {message.card.programs.slice(0, 8).map((program) => (
                          <button
                            key={program.id}
                            className="hd-finding"
                            type="button"
                            onClick={() => onPickProgram(program)}
                          >
                            <span className="hd-kicker">
                              {PLATFORM_LABELS[program.platform]} · score {program.score}
                            </span>
                            <strong>{program.name}</strong>
                            <span className="hd-help">{program.url}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}

                    {message.card?.type === "auth" && pendingAuth ? (
                      <div className="hd-chips" style={{ marginTop: 10 }}>
                        <button className="hd-btn hd-btn-primary" type="button" onClick={onConfirmAuth}>
                          Yes, I am authorized to test {message.card.programName}
                        </button>
                        <button className="hd-btn" type="button" onClick={onDeclineAuth}>
                          No
                        </button>
                      </div>
                    ) : null}

                    {finding ? <FindingCard finding={finding} onDraft={onDraftFindingReport} /> : null}

                    {message.card?.type === "report" ? (
                      <article className="hd-chat-card">
                        <div className="hd-kicker">Report draft</div>
                        <MarkdownBody text={message.card.markdown} />
                        {(() => {
                          const card = message.card;
                          if (card?.type !== "report") return null;
                          const found = session.findings.find((f) => card.markdown.split("\n")[0] === "# " + f.title);
                          return found ? <ReportDownload finding={found} /> : null;
                        })()}
                        <div className="hd-chips" style={{ marginTop: 10 }}>
                          <button className="hd-btn hd-btn-primary" type="button" onClick={onCopyReport}>
                            Copy report
                          </button>
                          {message.card.submitHref ? (
                            <button className="hd-btn" type="button" onClick={onOpenSubmit}>
                              {message.card.submitLabel || "Open submit"}
                            </button>
                          ) : null}
                        </div>
                      </article>
                    ) : null}

                    {message.role === "assistant" ? (
                      <ModelFooter model={message.model} isPracticeLab={message.isPracticeLab} />
                    ) : null}
                  </div>
                </article>
              );
            })}
            {draft ? (
              <article className="hd-msg">
                <div className="hd-msg-role">HuntDesk</div>
                <div className="hd-msg-body">
                  <MarkdownBody text={draft} />
                </div>
              </article>
            ) : null}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {chips.length > 0 || progressLabel ? (
        <div className="hd-chat-chips" aria-label="Progress">
          {progressLabel ? <span className="hd-chip" data-active="true">{progressLabel}</span> : null}
          {chips.map((step: TimelineStep) => (
            <span className="hd-chip" key={step.id}>
              {step.title}
            </span>
          ))}
        </div>
      ) : null}

      <form
        className="hd-composer"
        onSubmit={(event) => {
          event.preventDefault();
          onSend();
        }}
      >
        <div className="hd-composer-row">
          <textarea
            className="hd-textarea"
            value={composer}
            placeholder={
              busy
                ? "Type stop to halt"
                : "Paste a bug bounty post, link, or type scan fresh / lanjut / deep / nginep"
            }
            onChange={(event) => onComposer(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                onSend();
              }
            }}
          />
          <button className="hd-btn hd-btn-primary" type="submit" disabled={!composer.trim() || (busy && !stopCommand)}>
            {busy && stopCommand ? "Stop" : "Send"}
          </button>
        </div>
      </form>
    </section>
  );
}
