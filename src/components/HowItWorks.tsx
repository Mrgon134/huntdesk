"use client";

import { motion } from "motion/react";
import { LOTTIE_EMPTY } from "@/lib/lottie";
import { LottieMark } from "./LottieMark";

const STEPS = [
  {
    title: "Paste a program",
    copy: "Drop a tweet, a bounty post, or a program URL into the chat. Nothing else.",
  },
  {
    title: "HuntDesk reads scope",
    copy: "It extracts the name, bounty, scope hints, submit contact, and link, then fills scope for you.",
  },
  {
    title: "Authorize once",
    copy: "A short question: are you allowed to test this? No scan starts before you say yes.",
  },
  {
    title: "Scan that surface",
    copy: "Safe mode checks the derived in-scope hosts. Out-of-scope hosts stay blocked.",
  },
  {
    title: "Findings in chat",
    copy: "Results arrive as messages and cards. Evidence stays in a drawer you can open.",
  },
  {
    title: "Report and submit",
    copy: "Copy a humanized report, or open the email / program submit page.",
  },
];

export function HowItWorks() {
  return (
    <div className="hd-how">
      <div className="hd-how-hero hd-glass">
        <LottieMark animation={LOTTIE_EMPTY} size={72} />
        <p>Paste → parse → authorize → scan → findings → report → submit</p>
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
