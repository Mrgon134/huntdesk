"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { PLATFORM_LABELS } from "@/lib/program";
import type { ChatMessage, Finding, FreshProgram, HuntSession, TimelineStep } from "@/lib/types";
import { MarkdownBody } from "./MarkdownBody";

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
};

function FindingCard({ finding }: { finding: Finding }) {
  return (
    <article className="hd-chat-card">
      <div className="hd-kicker">
        {finding.severity}
        {finding.cvssScore != null ? ` · CVSS ${finding.cvssScore}` : ""}
      </div>
      <strong>{finding.title}</strong>
      <p className="hd-help">{finding.layman || finding.summary}</p>
      {finding.asset ? <p className="hd-help">{finding.asset}</p> : null}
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
              HuntDesk reads the program, fills scope for you, asks once if you are authorized, then
              scans that surface.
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
                    <MarkdownBody text={message.content} />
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
                    {finding ? <FindingCard finding={finding} /> : null}
                    {message.card?.type === "report" ? (
                      <article className="hd-chat-card">
                        <div className="hd-kicker">Report draft</div>
                        <MarkdownBody text={message.card.markdown} />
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
                : "Paste a bug bounty post, program link, or say scan fresh"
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
