import { PRODUCT_STORAGE_PREFIX } from "./product";
import { DEFAULT_SETTINGS } from "./providers";
import { emptyHuntSession } from "./practice-lab";
import type { HuntSession, ProviderSettings, ThemePreference } from "./types";

const SETTINGS_KEY = `${PRODUCT_STORAGE_PREFIX}.settings.v1`;
const HUNT_KEY = `${PRODUCT_STORAGE_PREFIX}.hunt.v2`;
const HUNT_V1_KEY = `${PRODUCT_STORAGE_PREFIX}.hunt.v1`;
const GUIDED_MIGRATION_KEY = `${PRODUCT_STORAGE_PREFIX}.guided-default.v1`;
const THEME_KEY = `${PRODUCT_STORAGE_PREFIX}.theme.v1`;
const PLATFORM_TOKENS_KEY = `${PRODUCT_STORAGE_PREFIX}.platform-tokens.v1`;
const TREG_KEY = `${PRODUCT_STORAGE_PREFIX}.treg.v1`;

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
      manualModels: Array.isArray(parsed.manualModels)
        ? parsed.manualModels.filter((item) => typeof item === "string")
        : [],
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: ProviderSettings): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(
    SETTINGS_KEY,
    JSON.stringify({
      provider: settings.provider,
      apiKey: settings.apiKey,
      baseUrl: settings.baseUrl,
      model: settings.model,
      models: settings.models,
      manualModels: settings.manualModels ?? [],
      customBaseUrl: settings.customBaseUrl,
    }),
  );
}

function looksLikeStaleV1(parsed: Partial<HuntSession>, loadedFromV1: boolean): boolean {
  if (loadedFromV1) return true;
  if (parsed.advanced === true && !parsed.step) return true;
  if (!parsed.step && !parsed.record && !Array.isArray(parsed.findings)) return true;
  return false;
}

export function loadHuntSession(): HuntSession {
  if (!canUseStorage()) return emptyHuntSession();
  try {
    const v2 = window.localStorage.getItem(HUNT_KEY);
    const v1 = window.localStorage.getItem(HUNT_V1_KEY);
    const raw = v2 ?? v1;
    if (!raw) {
      window.localStorage.setItem(GUIDED_MIGRATION_KEY, "1");
      return emptyHuntSession();
    }
    const parsed = JSON.parse(raw) as Partial<HuntSession>;
    if (!parsed || typeof parsed !== "object" || !parsed.program) {
      return emptyHuntSession();
    }
    const staleV1 = looksLikeStaleV1(parsed, !v2 && Boolean(v1));
    const migrated = window.localStorage.getItem(GUIDED_MIGRATION_KEY) === "1";
    const noProgram = !parsed.program.name && !parsed.program.inScope;
    const session: HuntSession = {
      ...emptyHuntSession(),
      ...parsed,
      // Guided is the default landing. Advanced stays on only after the user
      // turns it on during this visit; a saved advanced:true must not win.
      advanced: false,
      step: noProgram || staleV1 || !migrated ? "program" : parsed.step ?? "program",
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      timeline: Array.isArray(parsed.timeline) ? parsed.timeline : [],
      evidence: Array.isArray(parsed.evidence) ? parsed.evidence : [],
      findings: Array.isArray(parsed.findings) ? parsed.findings : [],
      submissions: Array.isArray(parsed.submissions) ? parsed.submissions : [],
      knowledge: Array.isArray(parsed.knowledge) ? parsed.knowledge : [],
      openApiEndpoints: Array.isArray(parsed.openApiEndpoints) ? parsed.openApiEndpoints : [],
      reconNotes: Array.isArray(parsed.reconNotes) ? parsed.reconNotes.filter((item) => typeof item === "string") : [],
      pluginNotes: Array.isArray(parsed.pluginNotes) ? parsed.pluginNotes.filter((item) => typeof item === "string") : [],
      huntBrief: parsed.huntBrief && typeof parsed.huntBrief === "object" ? parsed.huntBrief : null,
      scopeNotice: typeof parsed.scopeNotice === "string" ? parsed.scopeNotice : "",
      sandboxNote: typeof parsed.sandboxNote === "string" ? parsed.sandboxNote : "",
      reportPrefs: {
        voice: parsed.reportPrefs?.voice === "casual" ? "casual" : "formal",
        aiAssisted: Boolean(parsed.reportPrefs?.aiAssisted),
      },
    };
    window.localStorage.setItem(GUIDED_MIGRATION_KEY, "1");
    window.localStorage.setItem(HUNT_KEY, JSON.stringify({ ...session, advanced: false }));
    return session;
  } catch {
    return emptyHuntSession();
  }
}

export function saveHuntSession(session: HuntSession): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(HUNT_KEY, JSON.stringify({ ...session, advanced: false }));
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

export function loadPlatformToken(platform: string): string {
  if (!canUseStorage()) return "";
  try {
    const raw = window.localStorage.getItem(PLATFORM_TOKENS_KEY);
    if (!raw) return "";
    const parsed = JSON.parse(raw) as Record<string, string>;
    return typeof parsed[platform] === "string" ? parsed[platform] : "";
  } catch {
    return "";
  }
}

export function savePlatformToken(platform: string, token: string): void {
  if (!canUseStorage()) return;
  let parsed: Record<string, string> = {};
  try {
    parsed = JSON.parse(window.localStorage.getItem(PLATFORM_TOKENS_KEY) || "{}") as Record<string, string>;
  } catch {
    parsed = {};
  }
  if (token.trim()) parsed[platform] = token.trim();
  else delete parsed[platform];
  window.localStorage.setItem(PLATFORM_TOKENS_KEY, JSON.stringify(parsed));
}

export function loadTregKey(): string {
  if (!canUseStorage()) return "";
  return window.localStorage.getItem(TREG_KEY) ?? "";
}

export function saveTregKey(key: string): void {
  if (!canUseStorage()) return;
  const trimmed = key.trim();
  if (trimmed) window.localStorage.setItem(TREG_KEY, trimmed);
  else window.localStorage.removeItem(TREG_KEY);
}
