import type { ModelMeta, ProviderId, ProviderSettings } from "./types";

export type ProviderPreset = {
  id: ProviderId;
  label: string;
  hint: string;
  baseUrl: string;
  openaiCompatible: boolean;
};

export type ModelDescriptor = ModelMeta & {
  displayTitle: string;
  shortLabel: string;
  recommended?: boolean;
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
  manualModels: [],
  customBaseUrl: false,
};

export const VIKEY_UNCENSORED_DEFAULT = "vikey/deepseek-v4.1-flash-1214-uncensored";

export const VIKEY_UNCENSORED_MODELS: readonly ModelDescriptor[] = [
  {
    id: "vikey/deepseek-v4.1-flash-1214-uncensored",
    name: "DeepSeek V4.1 Flash",
    provider: "Vikey",
    variant: "build 1214 (newest, best for agents)",
    type: "uncensored",
    typeLabel: "Uncensored",
    displayTitle: "DeepSeek V4.1 Flash · Uncensored · build 1214 (newest)",
    shortLabel: "DeepSeek V4.1 Flash 1214 · Uncensored",
    recommended: true,
  },
  {
    id: "vikey/deepseek-v4.1-flash-1017-uncensored",
    name: "DeepSeek V4.1 Flash",
    provider: "Vikey",
    variant: "build 1017",
    type: "uncensored",
    typeLabel: "Uncensored",
    displayTitle: "DeepSeek V4.1 Flash · Uncensored · build 1017",
    shortLabel: "DeepSeek V4.1 Flash 1017 · Uncensored",
  },
  {
    id: "vikey/deepseek-v4.1-flash-uncensored",
    name: "DeepSeek V4.1 Flash",
    provider: "Vikey",
    variant: "standard",
    type: "uncensored",
    typeLabel: "Uncensored",
    displayTitle: "DeepSeek V4.1 Flash · Uncensored",
    shortLabel: "DeepSeek V4.1 Flash · Uncensored",
  },
  {
    id: "vikey/glm-5.3-flash-uncensored",
    name: "GLM 5.3 Flash",
    provider: "Vikey",
    variant: "standard",
    type: "uncensored",
    typeLabel: "Uncensored",
    displayTitle: "GLM 5.3 Flash · Uncensored",
    shortLabel: "GLM 5.3 Flash · Uncensored",
  },
] as const;

export function isUncensoredModel(id: string): boolean {
  const lower = id.trim().toLowerCase();
  if (!lower) return false;
  return VIKEY_UNCENSORED_MODELS.some((item) => item.id === id) || lower.includes("uncensored");
}

const BRAND_CASING: Record<string, string> = {
  gpt: "GPT",
  deepseek: "DeepSeek",
  glm: "GLM",
  claude: "Claude",
  gemini: "Gemini",
  llama: "Llama",
  qwen: "Qwen",
  mistral: "Mistral",
  mixtral: "Mixtral",
  grok: "Grok",
  kimi: "Kimi",
  minimax: "MiniMax",
  phi: "Phi",
  yi: "Yi",
  o1: "o1",
  o3: "o3",
  o4: "o4",
  sonnet: "Sonnet",
  opus: "Opus",
  haiku: "Haiku",
  flash: "Flash",
  pro: "Pro",
  mini: "Mini",
  nano: "Nano",
  turbo: "Turbo",
  max: "Max",
  plus: "Plus",
  chat: "Chat",
  reasoner: "Reasoner",
  coder: "Coder",
  instruct: "Instruct",
  preview: "Preview",
  thinking: "Thinking",
};

const PROVIDER_PREFIX_LABELS: Record<string, string> = {
  vikey: "Vikey",
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  deepseek: "DeepSeek",
  "meta-llama": "Meta",
  meta: "Meta",
  mistralai: "Mistral",
  qwen: "Qwen",
  "x-ai": "xAI",
  xai: "xAI",
  zhipu: "Zhipu",
  "z-ai": "Z.ai",
  openrouter: "OpenRouter",
};

function prettifyToken(token: string): string {
  const lower = token.toLowerCase();
  if (BRAND_CASING[lower]) return BRAND_CASING[lower];
  if (/^v\d+(?:\.\d+)*$/i.test(token)) return token.toUpperCase();
  if (/^\d+[bB]$/.test(token)) return token.toUpperCase();
  if (/^\d+(?:\.\d+)+$/.test(token)) return token;
  return token.charAt(0).toUpperCase() + token.slice(1);
}

export function describeModel(id: string, providerId: ProviderId = "vikey"): ModelDescriptor {
  const raw = id.trim();
  const hardcoded = VIKEY_UNCENSORED_MODELS.find((item) => item.id === raw);
  if (hardcoded) return hardcoded;

  const fallbackProvider = presetFor(providerId).label;
  if (!raw) {
    return {
      id: "",
      name: "No model selected",
      provider: fallbackProvider,
      type: "normal",
      typeLabel: "Normal",
      displayTitle: "No model selected",
      shortLabel: "No model",
    };
  }

  const uncensored = isUncensoredModel(raw);
  const type: "uncensored" | "normal" = uncensored ? "uncensored" : "normal";
  const typeLabel: "Uncensored" | "Normal" = uncensored ? "Uncensored" : "Normal";

  let provider = fallbackProvider;
  let slug = raw;
  if (raw.includes("/")) {
    const [prefix, ...rest] = raw.split("/");
    const mapped = PROVIDER_PREFIX_LABELS[prefix.toLowerCase()];
    provider = mapped ? (providerId === "vikey" && prefix.toLowerCase() !== "vikey" ? `Vikey / ${mapped}` : mapped) : fallbackProvider;
    slug = rest.join("/");
  }

  let variant: string | undefined;
  if (slug.includes(":")) {
    const [base, tag] = slug.split(":");
    slug = base;
    if (tag) variant = tag;
  }

  const cleaned = slug.replace(/-uncensored$/i, "");
  const parts = cleaned.split(/[-_]+/).filter(Boolean);

  // Detect trailing build/date stamps like 20250219 or 1017
  if (parts.length > 2 && /^\d{4,8}$/.test(parts[parts.length - 1])) {
    const stamp = parts.pop()!;
    variant = variant ? `${variant} · build ${stamp}` : `build ${stamp}`;
  }

  // Merge version pairs like "gpt" + "4.1" -> "GPT-4.1" or "claude" + "3" + "7" -> "Claude 3.7"
  const formatted: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const cur = parts[i];
    const next = parts[i + 1];
    if (cur.toLowerCase() === "gpt" && next && /^\d/.test(next)) {
      formatted.push(`GPT-${next}`);
      i += 1;
      continue;
    }
    if (/^\d$/.test(cur) && next && /^\d$/.test(next) && formatted.length > 0) {
      formatted.push(`${cur}.${next}`);
      i += 1;
      continue;
    }
    formatted.push(prettifyToken(cur));
  }

  const name = formatted.join(" ") || raw;
  const displayParts = [name, typeLabel, ...(variant ? [variant] : [])];

  return {
    id: raw,
    name,
    provider,
    variant,
    type,
    typeLabel,
    displayTitle: displayParts.join(" · "),
    shortLabel: `${name} · ${typeLabel}`,
  };
}

export function combinedModels(settings: ProviderSettings): string[] {
  return [...new Set([...(settings.models ?? []), ...(settings.manualModels ?? [])].filter(Boolean))];
}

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
