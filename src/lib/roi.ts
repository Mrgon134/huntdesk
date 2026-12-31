import type { HuntSession } from "./types";

export type RoiScore = {
  score: number;
  label: string;
  reasons: string[];
};

export function bountyRoi(session: HuntSession): RoiScore {
  const reasons: string[] = [];
  let score = 42;
  const max = session.record?.bounty?.max;
  const min = session.record?.bounty?.min;
  const responseHours = session.record?.reputation.responseHours;
  const paid = session.submissions.filter((item) => item.status === "paid" || item.status === "accepted").length;
  const dupes = session.submissions.filter((item) => item.status === "duplicate").length;

  if (max != null) {
    score += Math.min(28, Math.round(max / 200));
    reasons.push(`Top bounty about ${session.record?.bounty?.currency ?? "USD"} ${max}.`);
  } else {
    reasons.push("No public bounty range yet. Treat this as a learning or VDP target.");
  }
  if (min != null && min > 0) score += 4;

  if (responseHours != null) {
    if (responseHours <= 48) {
      score += 12;
      reasons.push("Public stats show a relatively quick first response.");
    } else if (responseHours > 168) {
      score -= 8;
      reasons.push("Public stats show a slow first response.");
    }
  }

  if (session.record?.reputation.reports && session.record.reputation.reports > 200) {
    score -= 6;
    reasons.push("A busy program can mean more duplicates.");
  }

  if (paid) {
    score += 8;
    reasons.push("Your local history has accepted or paid reports.");
  }
  if (dupes) {
    score -= 10;
    reasons.push("Your local history has duplicate reports here or nearby.");
  }
  if (session.program.isPracticeLab) {
    score = 70;
    reasons.push("Practice Lab is worth a run because it is safe and teaches the flow.");
  }

  score = Math.max(8, Math.min(96, score));
  const label = score >= 70 ? "Worth hunting" : score >= 45 ? "Maybe, if the scope is fresh" : "Low return for the time";
  return { score, label, reasons };
}
