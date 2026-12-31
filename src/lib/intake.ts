import { domainFromInput } from "./program";

export type ParsedProgramPaste = {
  name: string;
  link?: string;
  domain?: string;
  submitEmail?: string;
  submitUrl?: string;
  bountySummary?: string;
  bountyMin?: number;
  bountyMax?: number;
  currency: string;
  scopeHints: string[];
  outOfScopeHints: string[];
  raw: string;
};

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const URL_RE = /https?:\/\/[^\s)]+/gi;
const BARE_LINK_RE = /\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/gi;
const MONEY_RE = /\$?\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:-|–|to)\s*\$?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/gi;

function clean(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function money(value: string): number {
  return Number(value.replace(/,/g, ""));
}

export function extractLinks(text: string): string[] {
  const withoutEmails = text.replace(new RegExp(EMAIL_RE, "gi"), " ");
  const found: string[] = [];
  const add = (value: string) => {
    const cleaned = value.replace(/[.,;]+$/, "");
    if (!found.includes(cleaned)) found.push(cleaned);
  };
  for (const match of withoutEmails.match(URL_RE) ?? []) add(match);
  for (const match of withoutEmails.match(BARE_LINK_RE) ?? []) {
    add(match.includes("://") ? match : `https://${match}`);
  }
  return found.sort((a, b) => b.length - a.length);
}

export function looksLikeProgramPaste(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  if (extractLinks(value).length > 0 && value.split(/\s+/).length <= 8) return true;
  const lower = value.toLowerCase();
  const signals = [
    "bug bounty",
    "bugbounty",
    "in scope",
    "scope:",
    "submit:",
    "hackerone.com",
    "bugcrowd.com",
    "intigriti",
    "yeswehack",
    "immunefi",
  ];
  if (signals.some((signal) => lower.includes(signal))) return true;
  if (EMAIL_RE.test(value) && /scope|bounty|submit|program/i.test(value)) return true;
  return value.includes("\n") && /\$\s*\d/.test(value) && /scope|submit|program/i.test(value);
}

function nameFromPaste(text: string, domain?: string): string {
  const programLine = text
    .split(/\r?\n/)
    .map(clean)
    .find((line) => /program|bug bounty/i.test(line));
  if (programLine) {
    const stripped = programLine
      .replace(/^#+\s*/, "")
      .replace(/program\s+bug\s+bounty/i, "")
      .replace(/bug\s+bounty/i, "")
      .replace(/\b(gratis|free|program)\b/gi, "")
      .replace(/[#|]/g, " ")
      .trim();
    if (stripped.length >= 2) return stripped;
  }
  if (domain) return domain;
  return "Untitled program";
}

function hintsFromLine(line: string): string[] {
  return line
    .replace(/^(in[-\s]?scope|scope|out of scope|oos)\s*:?\s*/i, "")
    .split(/,|\+|\/|\||;/g)
    .map((item) => clean(item))
    .filter((item) => item.length > 1 && item.length < 80);
}

export function parseProgramPaste(text: string): ParsedProgramPaste {
  const raw = text.trim();
  const links = extractLinks(raw);
  const link = links[0];
  const domain = link ? domainFromInput(link) ?? undefined : undefined;
  const email = raw.match(EMAIL_RE)?.[0];
  const lines = raw.split(/\r?\n/).map(clean).filter(Boolean);
  const scopeHints: string[] = [];
  const outOfScopeHints: string[] = [];
  const bountyBits: string[] = [];
  let bountyMin: number | undefined;
  let bountyMax: number | undefined;

  for (const line of lines) {
    if (/^out of scope|^oos\b/i.test(line)) outOfScopeHints.push(...hintsFromLine(line));
    else if (/^scope\b|^in[-\s]?scope\b/i.test(line)) scopeHints.push(...hintsFromLine(line));
    if (/critical|high|medium|low|payout|\$\s*\d/i.test(line)) bountyBits.push(line);
    for (const match of line.matchAll(MONEY_RE)) {
      const min = money(match[1]);
      const max = money(match[2]);
      if (Number.isFinite(min)) bountyMin = bountyMin == null ? min : Math.min(bountyMin, min);
      if (Number.isFinite(max)) bountyMax = bountyMax == null ? max : Math.max(bountyMax, max);
    }
  }

  return {
    name: nameFromPaste(raw, domain),
    link,
    domain,
    submitEmail: email,
    submitUrl: email ? `mailto:${email}` : link,
    bountySummary: bountyBits.slice(0, 3).join(" · ") || undefined,
    bountyMin,
    bountyMax,
    currency: /€|eur/i.test(raw) ? "EUR" : "USD",
    scopeHints,
    outOfScopeHints,
    raw,
  };
}

export function isAffirmative(text: string): boolean {
  return /^(yes|y|ya|iya|ok|okay|lanjut|confirm|authorized|i am authorized|saya authorized)\b/i.test(text.trim());
}

export function isNegative(text: string): boolean {
  return /^(no|n|tidak|batal|cancel|stop)\b/i.test(text.trim());
}
