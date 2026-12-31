"use client";

import NumberFlow from "@number-flow/react";
import { Check, Circle } from "lucide-react";
import { LOTTIE_SUCCESS } from "@/lib/lottie";
import { buildChecklist, checklistScore } from "@/lib/report";
import { triagePreview } from "@/lib/triage";
import type { HuntSession } from "@/lib/types";
import { LottieMark } from "./LottieMark";
import { ReportDraftPreview } from "./ReportDraftPreview";
import { ProgressRing } from "./ProgressRing";

type Props = {
  session: HuntSession;
  copied: boolean;
  onVoice: (voice: "formal" | "casual") => void;
  onAi: (value: boolean) => void;
  onDraft: () => void;
  onCopy: () => void;
  onOpenSubmit: () => void;
  onMarkSubmitted: () => void;
  onProof: () => void;
  airgapPassword: string;
  onAirgapPassword: (value: string) => void;
  onAirgap: () => void;
  onBack: () => void;
};

export function ReportStep({
  session,
  copied,
  onVoice,
  onAi,
  onDraft,
  onCopy,
  onOpenSubmit,
  onMarkSubmitted,
  onProof,
  airgapPassword,
  onAirgapPassword,
  onAirgap,
  onBack,
}: Props) {
  const checklist = buildChecklist(session);
  const score = checklistScore(checklist);
  const ready = score >= 70 && Boolean(session.reportMarkdown);
  const triage = triagePreview(session);

  return (
    <>
      <div className="hd-panel-body">
        <div className="hd-stack">
          <div className="hd-scan-live">
            {copied ? <LottieMark animation={LOTTIE_SUCCESS} size={52} loop={false} /> : null}
            <ProgressRing value={score} label="Submission readiness" />
            <div>
              <div className="hd-kicker">Ready to submit?</div>
              <div className="hd-score">
                <NumberFlow value={score} />% checklist
              </div>
            </div>
          </div>

          <div className="hd-chips">
            <button
              className="hd-chip"
              type="button"
              data-active={session.reportPrefs.voice === "formal"}
              onClick={() => onVoice("formal")}
            >
              Formal
            </button>
            <button
              className="hd-chip"
              type="button"
              data-active={session.reportPrefs.voice === "casual"}
              onClick={() => onVoice("casual")}
            >
              Casual
            </button>
          </div>

          <label className="hd-check">
            <input
              type="checkbox"
              checked={session.reportPrefs.aiAssisted}
              onChange={(event) => onAi(event.target.checked)}
            />
            Mark as AI-assisted
          </label>
          <p className="hd-help">
            Reports stay in a hunter’s voice. The AI line is omitted unless you turn that toggle on.
          </p>

          <div className="hd-stack" style={{ gap: 6 }}>
            {checklist.map((item) => (
              <div className="hd-check" key={item.id} data-done={item.done}>
                {item.done ? <Check size={14} /> : <Circle size={14} />}
                <span>{item.label}</span>
              </div>
            ))}
          </div>

          <div className="hd-card">
            <div className="hd-card-head">Triager preview</div>
            <div className="hd-stack" style={{ padding: 12 }}>
              {triage.map((flag) => (
                <p className={flag.level === "block" ? "hd-error" : "hd-help"} key={flag.text}>
                  {flag.text}
                </p>
              ))}
            </div>
          </div>

          {session.reportMarkdown ? (
            <ReportDraftPreview markdown={session.reportMarkdown} session={session} />
          ) : (
            <p className="hd-help">Draft the report from the selected finding.</p>
          )}

          <label className="hd-label">
            Air-gap password (optional)
            <input
              className="hd-input"
              type="password"
              autoComplete="off"
              value={airgapPassword}
              placeholder="Leave blank for an unlocked local pack"
              onChange={(event) => onAirgapPassword(event.target.value)}
            />
          </label>

          {session.submissions.length > 0 ? (
            <div className="hd-card">
              <div className="hd-card-head">Payout tracker</div>
              <div className="hd-stack" style={{ padding: 12 }}>
                {session.submissions.map((item) => (
                  <p className="hd-help" key={item.id}>
                    {item.title} · {item.status}
                    {item.bounty != null ? ` · ${item.bounty}` : ""}
                  </p>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
      <div className="hd-footer-actions">
        <button className="hd-btn" type="button" onClick={onBack}>
          Back
        </button>
        <div className="hd-chips">
          <button className="hd-btn" type="button" onClick={onDraft}>
            Refresh draft
          </button>
          <button className="hd-btn" type="button" onClick={onProof}>
            Proof ZIP
          </button>
          <button className="hd-btn" type="button" onClick={onAirgap}>
            Air-gap pack
          </button>
          <button className="hd-btn hd-btn-primary" type="button" onClick={onCopy} disabled={!ready}>
            Salin laporan lengkap dengan label
          </button>
          <button className="hd-btn" type="button" onClick={onOpenSubmit} disabled={!ready}>
            Open submit page
          </button>
          <button className="hd-btn" type="button" onClick={onMarkSubmitted} disabled={!ready}>
            Mark submitted
          </button>
        </div>
      </div>
    </>
  );
}
