import { PRODUCT_STORAGE_PREFIX } from "./product";
import { diffScope } from "./program";

export type WatchedProgram = {
  id: string;
  name: string;
  url?: string;
  inScope: string;
  outOfScope: string;
  checkedAt: number;
};

export type ScopeNotice = {
  programName: string;
  added: string[];
  removed: string[];
  checkedAt: number;
};

const WATCH_KEY = `${PRODUCT_STORAGE_PREFIX}.watch.v1`;
const DAY_MS = 24 * 60 * 60 * 1000;

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function loadWatchedPrograms(): WatchedProgram[] {
  if (!canUseStorage()) return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(WATCH_KEY) || "[]") as WatchedProgram[];
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.id === "string") : [];
  } catch {
    return [];
  }
}

export function saveWatchedPrograms(items: WatchedProgram[]): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(WATCH_KEY, JSON.stringify(items.slice(0, 20)));
}

export function watchProgram(entry: WatchedProgram): WatchedProgram[] {
  const next = [entry, ...loadWatchedPrograms().filter((item) => item.id !== entry.id)];
  saveWatchedPrograms(next);
  return next;
}

export function noticeFromScopes(name: string, previous: string, next: string): ScopeNotice | null {
  const diff = diffScope(previous, next);
  if (diff.added.length === 0 && diff.removed.length === 0) return null;
  return { programName: name, added: diff.added, removed: diff.removed, checkedAt: Date.now() };
}

export function watchesDue(items: WatchedProgram[], now = Date.now()): WatchedProgram[] {
  return items.filter((item) => item.url && now - item.checkedAt >= DAY_MS);
}

export function formatScopeNotice(notice: ScopeNotice): string {
  const added = notice.added.length ? `Added: ${notice.added.slice(0, 6).join(", ")}` : "No new assets";
  const removed = notice.removed.length ? `Removed: ${notice.removed.slice(0, 6).join(", ")}` : "Nothing removed";
  return `${notice.programName} scope changed. ${added}. ${removed}.`;
}
