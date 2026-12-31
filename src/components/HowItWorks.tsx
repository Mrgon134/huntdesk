"use client";

import { motion } from "motion/react";
import { LOTTIE_EMPTY } from "@/lib/lottie";
import { LottieMark } from "./LottieMark";

const STEPS = [
  {
    title: "Paste a program",
    copy: "Drop a tweet, bounty post, or program URL into chat. HuntDesk fetches the page server-side and extracts real in-scope hosts, out-of-scope rules, and bounty tiers.",
  },
  {
    title: "Confirm scope & authorize",
    copy: "Subdomains from crt.sh stay as unconfirmed candidates. Nothing runs until you confirm authorization.",
  },
  {
    title: "Step-by-step live agent",
    copy: "Each agent step streams live with reasoning previews, collapsible tool calls, and automatic retry — built for slow reasoning models like DeepSeek 1214.",
  },
  {
    title: "Clear Verdict Card",
    copy: "See immediately: Found N potential bugs or No bug confirmed yet, with severity, confidence, bounty-table report-worthiness, and what was NOT covered.",
  },
  {
    title: "Continue, Go deeper, or Nginep",
    copy: "Tap Continue, Go deeper (API docs, auth flows, JS params), or Overnight Hunt (1h/4h/8h/CLI unattended) with a Morning Summary.",
  },
  {
    title: "Draft report & submit",
    copy: "Click Draft report on any finding for a humanized hunter report (no AI disclosure by default) ready to copy or email.",
  },
];

export function HowItWorks() {
  return (
    <div className="hd-how">
      <div className="hd-how-hero hd-glass">
        <LottieMark animation={LOTTIE_EMPTY} size={72} />
        <p>Paste → extract scope → authorize → stream steps → verdict → go deeper / overnight → report</p>
      </div>
      <ol className="hd-how-steps">
        {STEPS.map((step, index) => (
          <motion.li
            key={step.title}
            className="hd-how-step hd-glass"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.05 }}
          >
            <span className="hd-kicker">Step {index + 1}</span>
            <strong>{step.title}</strong>
            <p>{step.copy}</p>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}
