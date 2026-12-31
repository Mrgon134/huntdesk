export type ThemePreference = "light" | "dark" | "system";

export type ProviderId =
  | "vikey"
  | "openai"
  | "openrouter"
  | "anthropic"
  | "custom";

export type ProviderSettings = {
  provider: ProviderId;
  apiKey: string;
  baseUrl: string;
  model: string;
  models: string[];
  customBaseUrl: boolean;
};

export type ProgramScope = {
  name: string;
  inScope: string;
  outOfScope: string;
  isPracticeLab: boolean;
};

export type ChatRole = "user" | "assistant";

export type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: number;
};

export type TimelineStatus = "running" | "done" | "blocked" | "info";

export type TimelineStep = {
  id: string;
  title: string;
  detail: string;
  status: TimelineStatus;
  createdAt: number;
};

export type EvidenceKind = "http" | "note" | "screenshot";

export type EvidenceItem = {
  id: string;
  kind: EvidenceKind;
  title: string;
  request?: string;
  response?: string;
  note?: string;
  createdAt: number;
};

export type Severity = "critical" | "high" | "medium" | "low" | "info";

export type Finding = {
  id: string;
  title: string;
  severity: Severity;
  summary: string;
  steps: string;
  impact: string;
  remediation: string;
  createdAt: number;
};

export type HuntSession = {
  program: ProgramScope;
  messages: ChatMessage[];
  timeline: TimelineStep[];
  evidence: EvidenceItem[];
  findings: Finding[];
  reportMarkdown: string;
};

export type ScopeVerdict = {
  allowed: boolean;
  reason: string;
  matched?: string;
};

export type ChecklistItem = {
  id: string;
  label: string;
  done: boolean;
};
