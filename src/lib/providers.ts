import type { ProviderId, ProviderSettings } from "./types";

export type ProviderPreset = {
  id: ProviderId;
  label: string;
  hint: string;
  baseUrl: string;
  openaiCompatible: boolean;
};

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "vikey",
    label: "Vikey",
    hint: "Paste key only",
    baseUrl: "https://api.vikey.ai/v1",
    openaiCompatible: true,
  },
  {
    id: "openai",
    label: "OpenAI",
    hint: "Official API",
    baseUrl: "https://api.openai.com/v1",
    openaiCompatible: true,
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    hint: "Many models",
    baseUrl: "https://openrouter.ai/api/v1",
    openaiCompatible: true,
  },
  {
    id: "anthropic",
    label: "Anthropic",
    hint: "Claude API",
    baseUrl: "https://api.anthropic.com/v1",
    openaiCompatible: false,
  },
  {
    id: "custom",
    label: "Custom",
    hint: "Any compatible URL",
    baseUrl: "",
    openaiCompatible: true,
  },
];

export const DEFAULT_SETTINGS: ProviderSettings = {
  provider: "vikey",
  apiKey: "",
  baseUrl: "https://api.vikey.ai/v1",
  model: "",
  models: [],
  customBaseUrl: false,
};

export function presetFor(id: ProviderId): ProviderPreset {
  return PROVIDER_PRESETS.find((item) => item.id === id) ?? PROVIDER_PRESETS[0];
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export function joinApiUrl(baseUrl: string, path: string): string {
  const base = normalizeBaseUrl(baseUrl);
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${base}${suffix}`;
}

export function hasUsableKey(settings: ProviderSettings): boolean {
  return settings.apiKey.trim().length > 8 && settings.baseUrl.trim().length > 0;
}
