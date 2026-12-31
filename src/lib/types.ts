export type ThemePreference = "light" | "dark" | "system";

export type ProviderId =
  | "vikey"
  | "openai"
  | "openrouter"
  | "anthropic"
  | "custom";

export type ModelMeta = {
  id: string;
  name: string;
  provider: string;
  variant?: string;
  type: "uncensored" | "normal";
  typeLabel: "Uncensored" | "Normal";
};

export type ProviderSettings = {
  provider: ProviderId;
  apiKey: string;
  baseUrl: string;
  model: string;
  models: string[];
  manualModels: string[];
  customBaseUrl: boolean;
};

export type PlatformId =
  | "hackerone"
  | "bugcrowd"
  | "intigriti"
  | "yeswehack"
  | "synack"
  | "hackenproof"
  | "immunefi"
  | "openbugbounty"
  | "vdp"
  | "manual"
  | "practice";

export type HuntStep = "program" | "scan" | "findings" | "report";

export type ProgramScope = {
  name: string;
  inScope: string;
  outOfScope: string;
  isPracticeLab: boolean;
};

export type BountyRange = {
  min?: number;
  max?: number;
  currency: string;
};

export type Reputation = {
  source: "live" | "sample" | "unknown";
  responseHours?: number;
  averageBounty?: number;
  reports?: number;
  note: string;
};

export type ScopeDiff = {
  added: string[];
  removed: string[];
  checkedAt: number;
};

export type ProgramRecord = {
  id: string;
  name: string;
  platform: PlatformId;
  handle?: string;
  url?: string;
  submitUrl?: string;
  rules?: string;
  bounty?: BountyRange;
  reputation: Reputation;
  importedAt: number;
  previousInScope?: string;
  previousOutOfScope?: string;
  scopeDiff?: ScopeDiff;
  fallback?: string;
};

export type ScanPhase = "scope" | "recon" | "probing" | "analysis" | "report";

export type ScanDepthMode = "standard" | "deep" | "overnight";

export type ScanToolCallLog = {
  id: string;
  tool: string;
  label: string;
  status: "running" | "done" | "warn" | "blocked" | "error";
  httpStatus?: number;
  summary?: string;
  durationMs?: number;
  request?: string;
  responseExcerpt?: string;
  detail?: string;
};

export type CoverageCheck = {
  name: string;
  count: number;
  status: "done" | "skipped" | "warn";
  note?: string;
};

export type RateLimitWindow = {
  host: string;
  observedAt: number;
  retryAt: number | null;
};

export type CoverageSummary = {
  rateLimits?: RateLimitWindow[];
  hostsCovered: string[];
  httpRequests: number;
  subdomainsFound: number;
  dnsRecords: number;
  jsBundlesScanned: number;
  endpointsExtracted: number;
  exposedPathsChecked: number;
  headerChecks: number;
  corsChecks: number;
  redirectChecks: number;
  blockedOutOfScope: number;
  durationMs: number;
  checks: CoverageCheck[];
};

export type RankedLead = {
  plainLanguage?: string;
  title: string;
  priority: "high" | "medium" | "low";
  target: string;
  reason: string;
  nextStep: string;
};

export type ScanVerdict = {
  status: "bugs_found" | "no_bug_confirmed";
  bugCount: number;
  headline: string;
  summary: string;
  reportWorthySummary: string;
  notCovered: string[];
};

export type OvernightDuration = "1h" | "4h" | "8h" | "until_stopped";

export type OvernightState = {
  active: boolean;
  duration: OvernightDuration;
  startedAt: number;
  endsAt: number | null;
  passesCompleted: number;
  stepsCompleted: number;
  maxSteps: number;
  wakeLockActive?: boolean;
};

export type MorningSummary = {
  finishedAt: number;
  elapsedMs: number;
  passesCompleted: number;
  stepsCompleted: number;
  hostsCovered: string[];
  findingsCount: number;
  headline: string;
  highlights: string[];
  topLeads: RankedLead[];
};

export type SerializedAgentMessage =
  | { role: "system" | "user"; content: string }
  | {
      role: "assistant";
      content: string;
      tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
    }
  | { role: "tool"; tool_call_id: string; content: string };

export type ScanRunData = {
  runId: string;
  programName: string;
  bountySummary?: string;
  phase: ScanPhase;
  completedPhases: ScanPhase[];
  status: "running" | "done" | "stopped" | "error";
  mode?: ScanDepthMode;
  passNumber?: number;
  stepCount?: number;
  isThinking?: boolean;
  thinkingElapsedSec?: number;
  thinkingPreview?: string;
  canRetryStep?: boolean;
  reasoning: string[];
  toolCalls: ScanToolCallLog[];
  findings?: Finding[];
  verdict?: ScanVerdict;
  coverage?: CoverageSummary;
  rankedLeads?: RankedLead[];
  nextManualTests?: string[];
  notCovered?: string[];
  summaryMarkdown?: string;
  overnight?: OvernightState;
  morningSummary?: MorningSummary;
  history?: SerializedAgentMessage[];
  chasedLeads?: string[];
  waitingUntil?: number;
  error?: string;
};

export type ScopeCardData = {
  name: string;
  fetchedUrl?: string;
  fetchedStatus?: number;
  bounty?: string;
  inScope: string[];
  outOfScope: string[];
  rules?: string[];
  candidateSubdomains: string[];
  confirmedCandidates?: string[];
  candidateNote?: string;
  submit?: string;
  link?: string;
};

export type ChatRole = "user" | "assistant";

export type ChatCard =
  | {
      type: "intake";
      name: string;
      bounty?: string;
      scope: string[];
      submit?: string;
      link?: string;
    }
  | ({ type: "scope" } & ScopeCardData)
  | { type: "scan"; scan: ScanRunData }
  | { type: "need_key"; reason: string }
  | { type: "programs"; programs: FreshProgram[] }
  | { type: "auth"; programName: string }
  | { type: "finding"; findingId: string }
  | { type: "report"; markdown: string; submitHref?: string; submitLabel?: string };

export type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: number;
  card?: ChatCard;
  model?: ModelMeta;
  isPracticeLab?: boolean;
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

export type BugType =
  | "xss"
  | "idor"
  | "ssrf"
  | "sqli"
  | "auth-bypass"
  | "csrf"
  | "open-redirect"
  | "info-disclosure"
  | "business-logic"
  | "misconfig"
  | "other";

export type Finding = {
  plainLanguage?: string;
  id: string;
  title: string;
  severity: Severity;
  confidence?: "high" | "medium" | "low";
  reportWorthy?: boolean;
  reportWorthyReason?: string;
  evidenceRequest?: string;
  evidenceResponse?: string;
  summary: string;
  steps: string;
  impact: string;
  remediation: string;
  createdAt: number;
  bugType?: BugType;
  asset?: string;
  poc?: string;
  cvssVector?: string;
  cvssScore?: number;
  businessImpact?: string;
  references?: string;
  layman?: string;
  duplicateHint?: string;
};

export type ScanMode = "safe" | "deep";

export type ScanEvent = {
  id: string;
  title: string;
  detail: string;
  status: TimelineStatus;
};

export type AuthorizationAck = {
  accepted: boolean;
  at: number;
  programId: string;
};

export type Submission = {
  id: string;
  findingId: string;
  title: string;
  status: "draft" | "submitted" | "triaged" | "accepted" | "paid" | "duplicate" | "closed";
  bounty?: number;
  updatedAt: number;
};

export type KnowledgeNote = {
  id: string;
  title: string;
  body: string;
  createdAt: number;
};

export type ReportPrefs = {
  voice: "formal" | "casual";
  aiAssisted: boolean;
};

export type HuntBriefState = {
  source: string;
  endpoints: string[];
  patterns: string[];
  payloads: string[];
  checklist: string[];
};

export type HuntSession = {
  program: ProgramScope;
  record: ProgramRecord | null;
  step: HuntStep;
  advanced: boolean;
  messages: ChatMessage[];
  timeline: TimelineStep[];
  evidence: EvidenceItem[];
  findings: Finding[];
  reportMarkdown: string;
  selectedFindingId: string | null;
  scanMode: ScanMode;
  scanRateMs: number;
  authorization: AuthorizationAck | null;
  submissions: Submission[];
  knowledge: KnowledgeNote[];
  openApiEndpoints: string[];
  reportPrefs: ReportPrefs;
  privacyMode: boolean;
  reconNotes: string[];
  huntBrief: HuntBriefState | null;
  scopeNotice: string;
  pluginNotes: string[];
  sandboxNote: string;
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

export type LookupResult = {
  ok: boolean;
  program?: ProgramRecord;
  scope?: ProgramScope;
  error?: string;
  fallback?: string;
  discoveredHosts?: string[];
  passiveNotes?: string[];
};

export type FreshProgram = {
  id: string;
  name: string;
  platform: PlatformId;
  url: string;
  handle?: string;
  bountyMin?: number;
  bountyMax?: number;
  currency?: string;
  responseHours?: number;
  launchedAt?: string;
  updatedAt?: string;
  freshnessDays?: number;
  score: number;
  source: string;
};

export type DiscoverResult = {
  ok: boolean;
  programs: FreshProgram[];
  sources: Array<{ name: string; ok: boolean; note: string }>;
  error?: string;
};
