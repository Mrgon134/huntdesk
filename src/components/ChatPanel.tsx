"use client";

import { useEffect, useRef } from "react";
import type { ChatMessage, TimelineStep } from "@/lib/types";
import { MarkdownBody } from "./MarkdownBody";
import { VikeyLink } from "./VikeyLink";

type Props = {
  messages: ChatMessage[];
  draft: string;
  timeline: TimelineStep[];
  busy: boolean;
  hasKey: boolean;
  practiceLab: boolean;
  composer: string;
  onComposer: (value: string) => void;
  onSend: () => void;
  onStartLab: () => void;
  onOpenSettings: () => void;
  onSuggestion: (value: string) => void;
};

const LAB_SUGGESTIONS = [
  "Reproduce the XSS",
  "Explain the IDOR",
  "Draft the report",
  "Test status.northwind.lab",
];

export function ChatPanel({
  messages,
  draft,
  timeline,
  busy,
  hasKey,
  practiceLab,
  composer,
  onComposer,
  onSend,
  onStartLab,
  onOpenSettings,
  onSuggestion,
}: Props) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, draft, timeline]);

  const empty = messages.length === 0 && !draft;
  const stopCommand = ["stop", "panic", "berhenti"].includes(composer.trim().toLowerCase());

  return (
    <section className="hd-panel" data-panel="chat">
      <header className="hd-panel-head">
        <span className="hd-kicker">Agent</span>
        <span className="hd-badge">{hasKey ? "Live model" : "Demo mode"}</span>
      </header>

      {!hasKey ? (
        <div className="hd-banner">
          <span>No API key yet. Practice Lab still runs with mocked replies.</span>
          <span className="hd-chips">
            <button className="hd-btn" type="button" onClick={onOpenSettings}>
              Add Vikey key
            </button>
            <VikeyLink />
          </span>
        </div>
      ) : null}

      <div className="hd-panel-body">
        {empty ? (
          <div className="hd-empty">
            <h2>Ask the agent to hunt inside scope</h2>
            <p>
              Start Practice Lab for a guided XSS and IDOR walkthrough, or paste a real
              program on the left and describe what you want to test.
            </p>
            <div className="hd-chips">
              <button className="hd-btn hd-btn-primary" type="button" onClick={onStartLab}>
                Start Practice Lab
              </button>
              <button className="hd-btn" type="button" onClick={onOpenSettings}>
                Provider setup
              </button>
              {!hasKey ? <VikeyLink /> : null}
            </div>
          </div>
        ) : (
          <div className="hd-msg-list">
            {messages.map((message) => (
              <article
                key={message.id}
                className={`hd-msg ${message.role === "user" ? "hd-msg-user" : ""}`}
              >
                <div className="hd-msg-role">{message.role === "user" ? "You" : "Agent"}</div>
                <div className="hd-msg-body">
                  <MarkdownBody text={message.content} />
                </div>
              </article>
            ))}
            {draft ? (
              <article className="hd-msg">
                <div className="hd-msg-role">Agent</div>
                <div className="hd-msg-body">
                  <MarkdownBody text={draft} />
                </div>
              </article>
            ) : null}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {timeline.length > 0 ? (
        <div className="hd-timeline" aria-label="Step timeline">
          {timeline.map((step) => (
            <div className="hd-step" key={step.id}>
              <span className={`hd-dot hd-dot-${step.status === "info" ? "running" : step.status}`} />
              <div>
                <div className="hd-step-title">
                  <MarkdownBody text={step.title} />
                </div>
                <div className="hd-step-detail">
                  <MarkdownBody text={step.detail} />
                </div>
              </div>
            </div>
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
        {practiceLab ? (
          <div className="hd-chips">
            {LAB_SUGGESTIONS.map((item) => (
              <button
                key={item}
                className="hd-chip"
                type="button"
                onClick={() => onSuggestion(item)}
                disabled={busy}
              >
                {item}
              </button>
            ))}
          </div>
        ) : null}
        <div className="hd-composer-row">
          <textarea
            className="hd-textarea"
            value={composer}
            placeholder={busy ? "Type stop to halt" : "Ask about an in-scope host, or start Practice Lab"}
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
