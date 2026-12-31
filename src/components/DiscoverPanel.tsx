"use client";

import { motion } from "motion/react";
import { PLATFORM_LABELS } from "@/lib/program";
import type { DiscoverResult, FreshProgram } from "@/lib/types";

type Props = {
  busy: boolean;
  result: DiscoverResult | null;
  onPick: (program: FreshProgram) => void;
  onClose: () => void;
};

export function DiscoverPanel({ busy, result, onPick, onClose }: Props) {
  return (
    <div className="hd-stack">
      <div className="hd-scan-live">
        <div>
          <h2 style={{ margin: 0, letterSpacing: "-0.03em" }}>Fresh programs</h2>
          <p className="hd-help">
            This list only reads public program pages. Nothing is scanned until you pick one program
            and confirm you are authorized.
          </p>
        </div>
        <button className="hd-btn" type="button" onClick={onClose}>
          Close
        </button>
      </div>
      {busy ? <p className="hd-help">Looking up newly launched and recently updated programs…</p> : null}
      {result?.error ? <p className="hd-error">{result.error}</p> : null}
      {result?.sources?.length ? (
        <p className="hd-help">
          {result.sources.map((source) => `${source.name}: ${source.note}`).join(" · ")}
        </p>
      ) : null}
      <div className="hd-stack">
        {(result?.programs ?? []).map((program, index) => (
          <motion.button
            key={program.id}
            className="hd-finding"
            type="button"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.03 }}
            onClick={() => onPick(program)}
          >
            <span className="hd-kicker">
              {PLATFORM_LABELS[program.platform]} · score {program.score}
            </span>
            <strong>{program.name}</strong>
            <span className="hd-help">
              {program.bountyMax != null
                ? `${program.currency ?? ""} ${program.bountyMin ?? "?"}–${program.bountyMax}`
                : "Bounty not listed"}
              {program.responseHours != null ? ` · reply ~${program.responseHours}h` : ""}
              {program.freshnessDays != null ? ` · ${program.freshnessDays}d ago` : ""}
            </span>
          </motion.button>
        ))}
      </div>
    </div>
  );
}
