import { PRODUCT_STORAGE_PREFIX } from "./product";
import { DEFAULT_SETTINGS } from "./providers";
import type { HuntSession, ProviderSettings, ThemePreference } from "./types";
import { emptyHuntSession } from "./practice-lab";

const SETTINGS_KEY = `${PRODUCT_STORAGE_PREFIX}.settings.v1`;
const HUNT_KEY = `${PRODUCT_STORAGE_PREFIX}.hunt.v1`;
const THEME_KEY = `${PRODUCT_STORAGE_PREFIX}.theme.v1`;

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function loadSettings(): ProviderSettings {
  if (!canUseStorage()) return { ...DEFAULT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ProviderSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
      models: Array.isArray(parsed.models) ? parsed.models.filter((item) => typeof item === "string") : [],
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: ProviderSettings): void {
  if (!canUseStorage()) return;
  const safe: ProviderSettings = {
    provider: settings.provider,
    apiKey: settings.apiKey,
    baseUrl: settings.baseUrl,
    model: settings.model,
    models: settings.models,
    customBaseUrl: settings.customBaseUrl,
  };
  window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(safe));
}

export function loadHuntSession(): HuntSession {
  if (!canUseStorage()) return emptyHuntSession();
  try {
    const raw = window.localStorage.getItem(HUNT_KEY);
    if (!raw) return emptyHuntSession();
    const parsed = JSON.parse(raw) as HuntSession;
    if (!parsed || typeof parsed !== "object" || !parsed.program) {
      return emptyHuntSession();
    }
    return {
      ...emptyHuntSession(),
      ...parsed,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      timeline: Array.isArray(parsed.timeline) ? parsed.timeline : [],
      evidence: Array.isArray(parsed.evidence) ? parsed.evidence : [],
      findings: Array.isArray(parsed.findings) ? parsed.findings : [],
    };
  } catch {
    return emptyHuntSession();
  }
}

export function saveHuntSession(session: HuntSession): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(HUNT_KEY, JSON.stringify(session));
}

export function loadTheme(): ThemePreference {
  if (!canUseStorage()) return "system";
  const value = window.localStorage.getItem(THEME_KEY);
  if (value === "light" || value === "dark" || value === "system") return value;
  return "system";
}

export function saveTheme(theme: ThemePreference): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(THEME_KEY, theme);
}

export function clearApiKey(): void {
  const current = loadSettings();
  saveSettings({ ...current, apiKey: "", models: [], model: "" });
}
