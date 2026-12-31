import { PLATFORM_LABELS } from "./program";
import { reportSubmissionWarning } from "./report-warning";
import type { Finding, HuntSession } from "./types";

const UNKNOWN = "isi sesuai halaman program";

export type ReportBlock =
  | { kind: "label" | "h1" | "h2" | "h3" | "p" | "code"; text: string }
  | { kind: "item"; text: string; marker: string };

export type EvidencePair = { request: string; response: string };

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function firstUrl(text: string): string {
  const m = text.match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0] : "";
}

function captured(session: HuntSession): EvidencePair[] {
  const out: EvidencePair[] = [];
  for (const e of session.evidence ?? []) out.push({ request: str(e.request), response: str(e.response) });
  for (const m of session.messages ?? []) {
    if (m.card?.type !== "scan") continue;
    if (m.card.scan.programName !== session.program.name) continue;
    for (const t of m.card.scan.toolCalls ?? []) {
      if (t.status === "blocked" || t.status === "error" || t.status === "running") continue;
      out.push({ request: str(t.request), response: str(t.responseExcerpt) });
    }
  }
  return out.filter((e) => e.request || e.response);
}

export function findingEvidence(f: Finding, session: HuntSession | null): EvidencePair[] {
  const request = str(f.evidenceRequest);
  const response = str(f.evidenceResponse);
  if (request || response) {
    const pair = { request, response };
    if (session && (!request || !response)) {
      const match = captured(session).find((c) =>
        Boolean((request && c.request === request) || (response && c.response === response)),
      );
      if (match) {
        pair.request ||= match.request;
        pair.response ||= match.response;
      }
    }
    return [pair];
  }
  if (!session) return [];
  const asset = str(f.asset);
  if (!/^https?:\/\//i.test(asset)) return [];
  const matches = captured(session).filter((c) => {
    const lines = c.request.split("\n").filter((line) => /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\s+https?:\/\//i.test(line));
    return lines.length === 1 && firstUrl(lines[0]) === asset && Boolean(c.response);
  });
  return matches.slice(-1);
}

function redact(text: string): string {
  return text
    .replace(/^((?:authorization|proxy-authorization|cookie|set-cookie|x-api-key)\s*:\s*).+$/gim, "$1[REDACTED]")
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[REDACTED]");
}

function cap(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function uniqueLines(s: string): string {
  return [...new Set(s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean))].join(", ");
}

export function buildEvidenceReport(f: Finding, session: HuntSession | null): ReportBlock[] {
  const oldScan = session?.messages.find(
    (m) => m.card?.type === "scan" && m.card.scan.programName && session.program.name &&
      m.card.scan.programName !== session.program.name &&
      m.card.scan.findings?.some((x) => x.id === f.id),
  );
  const current = oldScan ? null : session;
  const record = current?.record ?? null;
  const evidence = findingEvidence(f, current);
  const programName =
    (oldScan?.card?.type === "scan" ? oldScan.card.scan.programName : "") ||
    str(current?.program.name) || str(record?.name) || UNKNOWN;
  const asset = str(f.asset) || firstUrl(evidence[0]?.request ?? "") || UNKNOWN;
  const clean = (s: string) => session?.privacyMode !== false ? redact(s) : s;

  const b: ReportBlock[] = [];
  const p = (text: string) => b.push({ kind: "p", text });
  const h = (text: string) => b.push({ kind: "h2", text });
  const item = (n: number, text: string) => b.push({ kind: "item", marker: n + ".", text });

  b.push({ kind: "h1", text: str(f.title) || "Security finding" });
  p("Severity: " + (cap(str(f.severity)) || UNKNOWN));
  p("Confidence: " + (f.confidence ? cap(f.confidence) : "Not recorded"));
  p("Affected URL / endpoint: " + asset);
  p("Program: " + programName);

  h("Summary");
  const summary = str(f.summary);
  const plain = str(f.plainLanguage) || str(f.layman);
  if (plain) p(plain);
  if (summary && summary !== plain) p(summary);
  if (!plain && !summary) p("A potential security issue was recorded on " + asset + ".");
  if (!f.reportWorthy || f.confidence === "low") {
    p("This finding is submitted for review. Any wider impact should be assessed against the evidence captured below.");
  }

  h("Impact");
  const impact = str(f.impact);
  const business = str(f.businessImpact);
  if (impact) p(impact);
  if (business && business !== impact) p(business);
  if (!impact && !business) p("The impact has not been fully determined. Please assess the finding using the evidence in this report.");

  h("Steps to Reproduce");
  const repro = clean(str(f.steps)).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!repro.length) p("No reproduction steps were recorded. Review the captured evidence below before submitting.");
  let n = 0;
  const marked = repro.some((l) => /^(\d+[.)]|[-*])\s+/.test(l));
  for (const line of repro) {
    if (!marked || /^(\d+[.)]|[-*])\s+/.test(line)) {
      n += 1;
      item(n, line.replace(/^(\d+[.)]|[-*])\s+/, ""));
    } else {
      p(line);
    }
  }

  h("Captured Evidence");
  evidence.forEach((e, i) => {
    const suffix = evidence.length > 1 ? " " + (i + 1) : "";
    b.push({ kind: "h3", text: "Request" + suffix });
    if (e.request) b.push({ kind: "code", text: clean(e.request) });
    else p("The request was not captured.");
    b.push({ kind: "h3", text: "Response" + suffix });
    if (e.response) b.push({ kind: "code", text: clean(e.response) });
    else p("The response was not captured.");
  });

  h("Recommended Remediation");
  p(str(f.remediation) || "No remediation was recorded. Please add a recommendation before submitting.");
  if (session?.reportPrefs?.aiAssisted) p("This report was drafted with AI assistance and reviewed by the hunter.");

  h("Panduan submit");
  const platform = record?.platform;
  const known = ["hackerone", "bugcrowd", "intigriti", "yeswehack", "synack", "hackenproof", "immunefi", "openbugbounty"];
  const isKnown = Boolean(platform && known.includes(platform));
  let destination = str(record?.submitUrl).replace(/^mailto:/i, "");
  let note = "";
  // Some intake flows save the program URL itself when no submission channel was extracted.
  if (platform === "vdp" && destination && destination === str(record?.url)) {
    note = "Halaman program yang tercatat: " + destination + ". Tujuan pengiriman: " + UNKNOWN + ".";
    destination = "";
  }
  const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
  if (destination.includes("@") && str(record?.submitUrl).toLowerCase().startsWith("mailto:")) {
    destination = destination.split("?")[0];
  }
  if (!destination) {
    for (const m of [...(current?.messages ?? [])].reverse()) {
      if (m.card?.type !== "intake" || !current?.program.name || m.card.name !== current.program.name) continue;
      const submit = str(m.card.submit).replace(/^mailto:/i, "");
      if (submit && submit !== str(record?.url)) {
        destination = submit;
        break;
      }
    }
  }
  const emails = new Set<string>();
  if (isEmail(destination)) emails.add(destination);
  for (const line of str(record?.rules).split(/\r?\n/)) {
    if (!/(contact|kontak|email|e-mail|report|submit|security|kirim|lapor)/i.test(line)) continue;
    for (const email of line.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []) emails.add(email);
  }

  const platformLabel = isKnown && platform ? PLATFORM_LABELS[platform]
    : platform === "practice" || current?.program.isPracticeLab ? "Practice Lab (demo)" : UNKNOWN;
  p("Bagian ini cuma panduan buat lu. Jangan ikut ditempel ke laporan.");
  const warning = reportSubmissionWarning(f);
  if (warning) p(warning.title + ". " + warning.text);
  p("Platform: " + platformLabel);
  p("Tujuan submit: " + (destination || UNKNOWN));
  if (note && !destination) p(note);
  p("Kontak program: " + (emails.size ? [...emails].join(", ") : UNKNOWN));
  p("Scope yang tercatat: " + (uniqueLines(str(current?.program.inScope)) || UNKNOWN));
  const outside = uniqueLines(str(current?.program.outOfScope));
  if (outside) p("Di luar scope: " + outside);

  const steps: string[] = [];
  steps.push("Cek lagi aturan program dan pastikan " + asset + " masuk scope serta jenis bug ini diterima. Kalau ada data yang kurang: " + UNKNOWN + ".");
  if (platform === "practice" || current?.program.isPracticeLab) {
    steps.push("Ini laporan dari Practice Lab untuk latihan, jadi jangan dikirim ke program bug bounty sungguhan.");
  } else if (isKnown && platform) {
    steps.push("Buka " + (destination || "halaman program " + programName + " (" + UNKNOWN + ")") + ", login, lalu buat laporan baru di " + PLATFORM_LABELS[platform] + ". Kalau yang terbuka adalah halaman program, cari tombol untuk mengirim laporan di sana.");
  } else if (isEmail(destination)) {
    steps.push("Kirim email ke " + destination + " dengan subjek judul temuan ini. Cek dulu di halaman program apakah email tersebut masih menjadi jalur pelaporan yang benar.");
  } else if (destination) {
    steps.push("Buka " + destination + " dan ikuti cara pelaporan yang tercantum di sana. Kalau ini program mandiri, gunakan hanya formulir atau kontak resmi yang disebutkan di halaman program.");
  } else {
    steps.push("Cari jalur pelaporan resmi di halaman program: " + UNKNOWN + ". Bisa berupa formulir platform, formulir milik program, atau email kontak keamanan.");
  }
  steps.push("Klik Salin judul dan paste hanya isi bagian JUDUL ke kolom Title. Jangan ikut menyalin label bagiannya.");
  steps.push("Klik Salin body dan paste seluruh isi bagian BODY ke kolom Description, termasuk severity, URL yang terdampak, langkah reproduksi, dan bukti request/response. Hapus data pribadi, password, cookie, atau token yang masih tersisa.");
  steps.push("Kalau program menerima lampiran, unggah file PDF laporan ini. Kalau diminta format lain: isi sesuai halaman program.");
  steps.push("Baca ulang, kirim satu laporan untuk temuan ini, lalu pantau balasan dari program. Jangan publikasikan detail temuan sebelum program mengizinkan.");
  steps.forEach((s, i) => item(i + 1, s));
  return b;
}

export function reportToMarkdown(blocks: ReportBlock[]): string {
  const tick = String.fromCharCode(96);
  let out = "";
  blocks.forEach((b, i) => {
    let text: string;
    if (b.kind === "h1") text = "# " + b.text.replace(/\n/g, " ");
    else if (b.kind === "h2") text = "## " + b.text;
    else if (b.kind === "h3") text = "### " + b.text;
    else if (b.kind === "code") {
      const runs = b.text.match(new RegExp(tick + "+", "g")) ?? [];
      const fence = tick.repeat(Math.max(2, ...runs.map((r) => r.length)) + 1);
      text = fence + "http\n" + b.text + "\n" + fence;
    } else if (b.kind === "item") text = b.marker + " " + b.text;
    else {
      const meta = b.text.match(/^(Severity|Confidence|Affected URL \/ endpoint|Program): ([\s\S]*)$/);
      text = meta ? "**" + meta[1] + ":** " + meta[2] : b.text;
    }
    out += (i === 0 ? "" : blocks[i - 1].kind === "item" && b.kind === "item" ? "\n" : "\n\n") + text;
  });
  return out + "\n";
}

function fileSlug(value: unknown, max = 60): string {
  return str(value).normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, max).replace(/-+$/g, "");
}

export function reportFilename(f: Finding, ext: "md" | "pdf", session: HuntSession | null = null): string {
  const blocks = buildEvidenceReport(f, session);
  const metadata = (prefix: string) => {
    const block = blocks.find((b) => b.kind === "p" && b.text.startsWith(prefix));
    const value = block ? block.text.slice(prefix.length) : "";
    return value === UNKNOWN ? "" : value;
  };
  const program = metadata("Program: ");
  const asset = metadata("Affected URL / endpoint: ");
  let host = "";
  try {
    host = new URL(/^https?:\/\//i.test(asset) ? asset : "https://" + asset).hostname.replace(/^www\./, "");
  } catch {
    host = asset;
  }
  const target = fileSlug(program, 30) || fileSlug(host, 40) || "target";
  const type = f.bugType && f.bugType !== "other" ? fileSlug(f.bugType) : "";
  const severity = fileSlug(f.severity);
  const stop = new Set([
    "a", "an", "the", "on", "in", "at", "of", "to", "for", "and", "or", "with", "via",
    "is", "are", "by", "from", "this", "that", "possible", "potential", "suspected",
    ...target.split("-"),
  ]);

  const title = fileSlug(f.title, 200);
  if (!title) {
    const date = new Date(Number.isFinite(f.createdAt) ? f.createdAt : Date.now());
    const timestamp = date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "z").toLowerCase();
    const fallbackHost = fileSlug(host, 40) || target;
    return "PoC-" + fallbackHost + "-" + timestamp + "." + ext;
  }

  const words = [...new Set([
    ...type.split("-"),
    ...title.split("-"),
  ].filter((w) => w && !stop.has(w) && w !== severity))].slice(0, 7);
  const detail = fileSlug(words.join("-"), 55) || type || "finding";
  return ["PoC", target, detail, severity, ].filter(Boolean).join("-") + "." + ext;
}
