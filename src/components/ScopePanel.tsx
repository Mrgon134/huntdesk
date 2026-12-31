"use client";

import { scopeGuardLabel } from "@/lib/scope";
import type { ProgramScope } from "@/lib/types";

type Props = {
  program: ProgramScope;
  onChange: (program: ProgramScope) => void;
  onStartLab: () => void;
};

export function ScopePanel({ program, onChange, onStartLab }: Props) {
  const guard = scopeGuardLabel(program);

  return (
    <section className="hd-panel" data-panel="scope">
      <header className="hd-panel-head">
        <span className="hd-kicker">Programs / Scope</span>
        <span
          className={`hd-badge ${guard.tone === "ready" ? "hd-badge-ready" : guard.tone === "warn" ? "hd-badge-warn" : ""}`}
        >
          {guard.label}
        </span>
      </header>
      <div className="hd-panel-body">
        <div className="hd-stack">
          {!program.name && !program.inScope ? (
            <div className="hd-empty" style={{ height: "auto", padding: "8px 0 4px" }}>
              <h2>Set the hunt boundary</h2>
              <p>
                Paste the program name and in-scope hosts. The agent will refuse anything
                outside that list. Or start Practice Lab to try a fake target.
              </p>
              <button className="hd-btn hd-btn-primary" type="button" onClick={onStartLab}>
                Start Practice Lab
              </button>
            </div>
          ) : null}

          <label className="hd-label">
            Program name
            <input
              className="hd-input"
              value={program.name}
              placeholder="Acme Public Bug Bounty"
              onChange={(event) =>
                onChange({ ...program, name: event.target.value, isPracticeLab: false })
              }
            />
          </label>

          <label className="hd-label">
            In scope
            <textarea
              className="hd-textarea"
              value={program.inScope}
              placeholder={"https://app.example.com\napi.example.com"}
              onChange={(event) =>
                onChange({ ...program, inScope: event.target.value, isPracticeLab: false })
              }
            />
          </label>

          <label className="hd-label">
            Out of scope
            <textarea
              className="hd-textarea"
              value={program.outOfScope}
              placeholder={"https://status.example.com\n*.corp.example.com"}
              onChange={(event) =>
                onChange({ ...program, outOfScope: event.target.value, isPracticeLab: false })
              }
            />
          </label>

          <p className="hd-help">
            One host or URL per line. Scope guard checks every tool call against this list.
            Keys stay on this device.
          </p>
        </div>
      </div>
    </section>
  );
}
