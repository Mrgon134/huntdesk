import type { Finding, HuntSession, KnowledgeNote } from "./types";

export function duplicateHint(finding: Finding, history: Finding[]): string {
  const needle = `${finding.title} ${finding.asset ?? ""} ${finding.bugType ?? ""}`.toLowerCase();
  const local = history.find(
    (item) => item.id !== finding.id && `${item.title} ${item.asset ?? ""}`.toLowerCase().includes(finding.title.toLowerCase().slice(0, 18)),
  );
  if (local) return `Possible local duplicate of "${local.title}".`;
  if (needle.includes("xss") || needle.includes("idor")) {
    return "Common public pattern. Search the program's disclosed reports before submitting.";
  }
  return "No local duplicate found. Check the program's disclosed reports if they are public.";
}

export function chainSuggestions(findings: Finding[]): string[] {
  const types = new Set(findings.map((item) => item.bugType));
  const notes: string[] = [];
  if (types.has("xss") && types.has("idor")) {
    notes.push("XSS plus IDOR: a stolen session can be used to read another user's records.");
  }
  if (types.has("open-redirect") && types.has("xss")) {
    notes.push("Open redirect can deliver the XSS link from a trusted domain.");
  }
  if (types.has("info-disclosure") && types.has("auth-bypass")) {
    notes.push("Leaked identifiers can make an auth bypass easier to aim.");
  }
  if (findings.length >= 2 && notes.length === 0) {
    notes.push("Review whether two medium findings share a session or object id. Combined impact may be higher.");
  }
  return notes;
}

export function knowledgeHints(notes: KnowledgeNote[], finding: Finding): KnowledgeNote[] {
  const hay = `${finding.title} ${finding.bugType ?? ""}`.toLowerCase();
  return notes.filter((note) => hay.includes(note.title.toLowerCase()) || note.body.toLowerCase().includes(finding.bugType ?? "___"));
}

export function parseOpenApi(raw: string): string[] {
  try {
    const data = JSON.parse(raw) as {
      paths?: Record<string, unknown>;
      servers?: Array<{ url?: string }>;
    };
    const base = data.servers?.[0]?.url?.replace(/\/$/, "") ?? "";
    return Object.keys(data.paths ?? {}).map((path) => `${base}${path}`);
  } catch {
    const paths = [...raw.matchAll(/^\s{0,4}(\/[A-Za-z0-9_\-/{}.]+):/gm)].map((match) => match[1]);
    return [...new Set(paths)];
  }
}

export function suggestedActions(session: HuntSession): string[] {
  if (!session.program.inScope.trim()) {
    return ["Fresh bug / Cari bug", "Scan fresh bug", "Start Practice Lab", "Paste a program URL"];
  }
  if (session.step === "program" || session.step === "scan") {
    return ["Fresh bug — scan the whole derived scope", "Confirm I am authorized to test this program", "Show scope in plain language"];
  }
  if (session.findings.length === 0) {
    return ["Run safe scan", "Add a finding by hand"];
  }
  const first = session.findings[0];
  return [
    `Explain this finding: ${first.title}`,
    `Draft report for ${first.title}`,
    "Check for duplicates",
    "Suggest a finding chain",
  ];
}
