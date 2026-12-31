const FRESH_DISCOVER_PHRASES = [
  "scan fresh bug",
  "scan fresh",
  "cari fresh bug",
  "cari fresh",
  "fresh bug",
  "cari bug",
  "fresh programs",
  "fresh program",
  "program baru",
  "bug baru",
  "tolong scan fresh",
  "find fresh bug",
  "find fresh programs",
];

export function normalizeCommand(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isFreshDiscoverCommand(text: string): boolean {
  const normalized = normalizeCommand(text);
  if (!normalized) return false;
  if (normalized.split(" ").length > 14) return false;
  return FRESH_DISCOVER_PHRASES.some(
    (phrase) => normalized === phrase || normalized.includes(phrase),
  );
}
