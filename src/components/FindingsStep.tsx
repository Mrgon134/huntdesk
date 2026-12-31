"use client";

import NumberFlow from "@number-flow/react";
import { motion } from "motion/react";
import { chainSuggestions } from "@/lib/extras";
import { LOTTIE_SUCCESS } from "@/lib/lottie";
import { BUG_TEMPLATES } from "@/lib/templates";
import type { Finding, HuntSession } from "@/lib/types";
import { LottieMark } from "./LottieMark";
import { ReportDownload } from "./ReportDownload";

type Props = {
  session: HuntSession;
  explain: string;
  onSelect: (id: string) => void;
  onExplain: () => void;
  onAddManual: () => void;
  onReplay: () => void;
  onProof: () => void;
  onRunPlugins: () => void;
  pluginDraft: string;
  onPluginDraft: (value: string) => void;
  onBack: () => void;
  onContinue: () => void;
};

export function FindingsStep({
  session,
  explain,
  onSelect,
  onExplain,
  onAddManual,
  onReplay,
  onProof,
  onRunPlugins,
  pluginDraft,
  onPluginDraft,
  onBack,
  onContinue,
}: Props) {
  const selected =
    session.findings.find((item) => item.id === session.selectedFindingId) ?? session.findings[0] ?? null;
  const chains = chainSuggestions(session.findings);

  return (
    <>
      <div className="hd-panel-body">
        {session.findings.length === 0 ? (
          <div className="hd-empty">
            <h2>No findings yet</h2>
            <p>Run a safe scan, or add a finding by hand after you confirm it yourself.</p>
            <button className="hd-btn" type="button" onClick={onAddManual}>
              Add a finding
            </button>
          </div>
        ) : (
          <div className="hd-grid-2">
            <div className="hd-stack">
              <div className="hd-scan-live">
                <LottieMark animation={LOTTIE_SUCCESS} size={56} loop={false} />
                <div>
                  <div className="hd-kicker">Findings</div>
                  <div className="hd-score">
                    <NumberFlow value={session.findings.length} /> recorded
                  </div>
                </div>
              </div>
              {session.findings.map((finding, index) => (
                <motion.button
                  key={finding.id}
                  className="hd-finding"
                  type="button"
                  data-active={selected?.id === finding.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.05 }}
                  onClick={() => onSelect(finding.id)}
                >
                  <span className={`hd-sev hd-sev-${finding.severity}`}>{finding.severity}</span>
                  <strong>{finding.title}</strong>
                  <span className="hd-help">{finding.asset || finding.summary}</span>
                </motion.button>
              ))}
            </div>
            {selected ? <FindingDetail finding={selected} explain={explain} onExplain={onExplain} /> : null}
          </div>
        )}
        {session.sandboxNote ? <pre className="hd-pre hd-card">{session.sandboxNote}</pre> : null}
        <div className="hd-card" style={{ marginTop: 16 }}>
          <div className="hd-card-head">Local plugins</div>
          <div className="hd-stack" style={{ padding: 12 }}>
            <p className="hd-help">Built-in packs check for numeric IDs and JWT-shaped tokens. Paste another JSON or markdown pack to add one.</p>
            <textarea
              className="hd-textarea"
              value={pluginDraft}
              placeholder='{"id":"my-check","name":"My check","advice":"..."}'
              onChange={(event) => onPluginDraft(event.target.value)}
            />
            <button className="hd-btn" type="button" onClick={onRunPlugins}>
              Run local plugins
            </button>
            {session.pluginNotes.map((note) => (
              <p className="hd-help" key={note}>
                {note}
              </p>
            ))}
          </div>
        </div>
        {session.reconNotes?.length ? (
          <div className="hd-card" style={{ marginTop: 16 }}>
            <div className="hd-card-head">Passive recon context</div>
            <div className="hd-stack" style={{ padding: 12 }}>
              {session.reconNotes.slice(0, 8).map((note) => (
                <p className="hd-help" key={note}>
                  {note}
                </p>
              ))}
            </div>
          </div>
        ) : null}
        {chains.length > 0 ? (
          <div className="hd-card" style={{ marginTop: 16 }}>
            <div className="hd-card-head">Possible chains</div>
            <div className="hd-stack" style={{ padding: 12 }}>
              {chains.map((note) => (
                <p className="hd-help" key={note}>
                  {note}
                </p>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      <div className="hd-footer-actions">
        <button className="hd-btn" type="button" onClick={onBack}>
          Back
        </button>
        <div className="hd-chips">
          <button className="hd-btn" type="button" onClick={onAddManual}>
            Add finding
          </button>
          <button className="hd-btn" type="button" onClick={onReplay} disabled={!selected}>
            Replay in Practice Lab
          </button>
          <button className="hd-btn" type="button" onClick={onProof} disabled={!selected}>
            Download proof ZIP
          </button>
          <button className="hd-btn hd-btn-primary" type="button" onClick={onContinue} disabled={!selected}>
            Draft report
          </button>
        </div>
      </div>
    </>
  );
}

function FindingDetail({
  finding,
  explain,
  onExplain,
}: {
  finding: Finding;
  explain: string;
  onExplain: () => void;
}) {
  const template = BUG_TEMPLATES[finding.bugType ?? "other"];
  return (
    <article className="hd-card">
      <div className="hd-card-head">{finding.title}</div>
      <div className="hd-stack" style={{ padding: 12 }}>
        <p className="hd-help">{finding.summary}</p>
        <p className="hd-help">In plain language: {finding.layman || template.layman}</p>
        <p className="hd-help">
          CVSS {finding.cvssScore ?? "—"} {finding.cvssVector ? `· ${finding.cvssVector}` : ""}
        </p>
        {finding.duplicateHint ? <p className="hd-help">{finding.duplicateHint}</p> : null}
        <ReportDownload finding={finding} />
        <pre className="hd-pre">{finding.steps}</pre>
        <button className="hd-btn" type="button" onClick={onExplain}>
          Explain this finding
        </button>
        {explain ? <p className="hd-help">{explain}</p> : null}
      </div>
    </article>
  );
}
