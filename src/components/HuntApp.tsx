"use client";

import { ChevronDown, Menu, Moon, Sparkles, Sun, Upload } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Toaster, toast } from "sonner";
import { ReportSessionContext } from "./ReportDownload";
import { labelReportMarkdown } from "@/lib/report-parts";
import { buildEvidenceReport, findingEvidence, reportToMarkdown } from "@/lib/evidence-report";
import { findReportFinding } from "./ReportDraftPreview";
import { runLiveTurn } from "@/lib/agent-loop";
import { isFreshDiscoverCommand } from "@/lib/commands";
import { createId } from "@/lib/ids";
import { isAffirmative, isNegative, looksLikeProgramPaste, parseProgramPaste } from "@/lib/intake";
import { PRODUCT_NAME } from "@/lib/product";
import { emptyHuntSession, practiceLabSession } from "@/lib/practice-lab";
import { makeRecord, scopeFromLists } from "@/lib/program";
import { describeModel, hasUsableKey } from "@/lib/providers";
import { findingToMarkdown, humanizeFinding, sessionReportMarkdown } from "@/lib/report";
import { mergeCoverage } from "@/lib/coverage";
import { analyzeNextStep, leadKey } from "@/lib/post-scan";
import { runScopedScan, type ScanProgress } from "@/lib/scanner";
import {
  loadHuntSession,
  loadSettings,
  loadTheme,
  saveHuntSession,
  saveSettings,
  saveTheme,
} from "@/lib/storage";
import type {
  ChatMessage,
  CoverageSummary,
  DiscoverResult,
  Finding,
  FreshProgram,
  HuntSession,
  ModelMeta,
  MorningSummary,
  OvernightDuration,
  OvernightState,
  ProviderSettings,
  RankedLead,
  ScanDepthMode,
  ScanPhase,
  ScanRunData,
  ScanToolCallLog,
  ScanVerdict,
  SerializedAgentMessage,
  ThemePreference,
} from "@/lib/types";
import { ChatPanel } from "./ChatPanel";
import { CommandPalette } from "./CommandPalette";
import { EvidencePanel } from "./EvidencePanel";
import { Mark } from "./Mark";
import { ScopePanel } from "./ScopePanel";
import { SettingsDialog } from "./SettingsDialog";

function resolveTheme(preference: ThemePreference): "light" | "dark" {
  if (preference === "light" || preference === "dark") return preference;
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function assistantMessage(
  content: string,
  card?: ChatMessage["card"],
  extras?: { model?: ModelMeta; isPracticeLab?: boolean },
): ChatMessage {
  return {
    id: createId("msg"),
    role: "assistant",
    content,
    createdAt: Date.now(),
    card,
    model: extras?.model,
    isPracticeLab: extras?.isPracticeLab,
  };
}

function userMessage(content: string): ChatMessage {
  return { id: createId("msg"), role: "user", content, createdAt: Date.now() };
}

type IntakeApiResponse = {
  ok: boolean;
  needsKey?: boolean;
  error?: string;
  programName?: string;
  fetchedUrl?: string;
  fetchedStatus?: number;
  fetchedOk?: boolean;
  bountySummary?: string;
  submitContact?: string;
  link?: string;
  inScope?: string[];
  outOfScope?: string[];
  rules?: string[];
  candidateSubdomains?: string[];
  candidateNote?: string;
  model?: ModelMeta;
};

type StepResult = {
  done: boolean;
  forceNextFinish?: boolean;
  history: SerializedAgentMessage[];
  coverageDelta?: CoverageSummary;
  verdict?: ScanVerdict;
  findings?: Finding[];
  rankedLeads?: RankedLead[];
  nextManualTests?: string[];
  notCovered?: string[];
  summaryMarkdown?: string;
};

type WakeLockSentinelLike = { release: () => Promise<void> };

function durationToMs(duration: OvernightDuration): number | null {
  if (duration === "1h") return 60 * 60 * 1000;
  if (duration === "4h") return 4 * 60 * 60 * 1000;
  if (duration === "8h") return 8 * 60 * 60 * 1000;
  return null;
}

async function waitForWindow(until: number, signal: AbortSignal, onTick: () => void): Promise<boolean> {
  while (Date.now() < until) {
    if (signal.aborted) return false;
    onTick();
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, Math.max(0, Math.min(1000 * 15, until - Date.now())));
      signal.addEventListener("abort", done, { once: true });
    });
  }
  return !signal.aborted;
}

function mergeFocusedLeads(updated: RankedLead[], previous: RankedLead[], focused: RankedLead): RankedLead[] {
  const merged = [...updated];
  const keys = new Set(updated.map(leadKey));
  for (const lead of previous) {
    const key = leadKey(lead);
    if (key === leadKey(focused) || keys.has(key)) continue;
    keys.add(key);
    merged.push(lead);
  }
  return merged;
}

function findLatestScanMessageId(session: HuntSession): string | null {
  for (let i = session.messages.length - 1; i >= 0; i -= 1) {
    if (session.messages[i]?.card?.type === "scan") return session.messages[i].id;
  }
  return null;
}

function findLatestBountySummary(session: HuntSession): string | undefined {
  for (let i = session.messages.length - 1; i >= 0; i -= 1) {
    const card = session.messages[i]?.card;
    if (card?.type === "scope" && card.bounty) return card.bounty;
    if (card?.type === "intake" && card.bounty) return card.bounty;
  }
  return undefined;
}

export function HuntApp() {
  const [settings, setSettings] = useState<ProviderSettings>(loadSettings);
  const [session, setSession] = useState<HuntSession>(loadHuntSession);
  const [theme, setTheme] = useState<ThemePreference>(loadTheme);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [composer, setComposer] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [pendingAuth, setPendingAuth] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const sessionRef = useRef<HuntSession>(session);
  const abortRef = useRef<AbortController | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const resumedOvernightRef = useRef(false);

  const resolvedTheme = resolveTheme(theme);
  const live = hasUsableKey(settings) && Boolean(settings.model);
  const activeModel = useMemo(
    () => describeModel(settings.model, settings.provider),
    [settings.model, settings.provider],
  );

  const patchSession = useCallback((updater: (current: HuntSession) => HuntSession) => {
    const next = updater(sessionRef.current);
    sessionRef.current = next;
    setSession(next);
  }, []);

  const replaceSession = useCallback((next: HuntSession) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveHuntSession(session);
  }, [session]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", resolvedTheme === "dark");
    saveTheme(theme);
  }, [resolvedTheme, theme]);

  const releaseWakeLock = useCallback(async () => {
    try {
      await wakeLockRef.current?.release();
    } catch {
      // Ignore release errors.
    }
    wakeLockRef.current = null;
  }, []);

  const requestWakeLock = useCallback(async (): Promise<boolean> => {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
      };
      if (!nav.wakeLock) return false;
      wakeLockRef.current = await nav.wakeLock.request("screen");
      return true;
    } catch {
      return false;
    }
  }, []);

  const append = useCallback(
    (messages: ChatMessage[]) => {
      patchSession((current) => ({ ...current, messages: [...current.messages, ...messages] }));
    },
    [patchSession],
  );

  const updateScanCardById = useCallback(
    (scanMsgId: string, updater: (scan: ScanRunData) => ScanRunData) => {
      patchSession((current) => ({
        ...current,
        messages: current.messages.map((msg) =>
          msg.id === scanMsgId && msg.card?.type === "scan"
            ? { ...msg, card: { type: "scan", scan: updater(msg.card.scan) } }
            : msg,
        ),
      }));
    },
    [patchSession],
  );

  const panicStop = useCallback(() => {
    scanAbortRef.current?.abort();
    abortRef.current?.abort();
    void releaseWakeLock();
    setBusy(false);
    setScanProgress(null);
    setDraft("");
    setPendingAuth(false);
    const latestId = findLatestScanMessageId(sessionRef.current);
    if (latestId) {
      updateScanCardById(latestId, (scan) => ({
        ...scan,
        status: scan.status === "running" ? "stopped" : scan.status,
        waitingUntil: undefined,
        isThinking: false,
        overnight: scan.overnight ? { ...scan.overnight, active: false, wakeLockActive: false } : undefined,
      }));
    }
    append([assistantMessage("Stopped. No more requests will be sent.")]);
    toast.message("Stopped.");
  }, [append, releaseWakeLock, updateScanCardById]);

  const askAuthorization = useCallback(
    (programName: string, model?: ModelMeta) => {
      setPendingAuth(true);
      append([
        assistantMessage(
          `Scope for ${programName} is ready. Are you authorized to test these in-scope targets? Reply yes or click confirm to start the live scan agent.`,
          { type: "auth", programName },
          { model },
        ),
      ]);
    },
    [append],
  );

  const promptForKey = useCallback(
    (reason: string) => {
      append([
        assistantMessage(
          "An API key and model are required to run HuntDesk's live scope reader and tool-calling scan agent. HuntDesk will not run a fake or mock scan without a model.",
          { type: "need_key", reason },
        ),
      ]);
    },
    [append],
  );

  const draftFindingReport = useCallback(
    (finding: Finding) => {
      const humanized = humanizeFinding(finding, sessionRef.current);
      const markdown = findingToMarkdown(humanized, sessionRef.current);
      const submitHref = sessionRef.current.record?.submitUrl;
      const submitLabel = submitHref?.startsWith("mailto:") ? "Email the report" : "Open submit page";
      patchSession((current) => ({ ...current, reportMarkdown: markdown }));
      append([
        assistantMessage(
          `Humanized report draft for **${finding.title}** (no AI disclosure included).`,
          { type: "report", markdown, submitHref, submitLabel },
        ),
      ]);
      toast.success("Report draft added to chat.");
    },
    [append, patchSession],
  );

  // Execute ONE streaming step against /api/agent-step
  const executeOneStep = useCallback(
    async (opts: {
      scanMsgId: string;
      mode: ScanDepthMode;
      passNumber: number;
      stepIndex: number;
      history: SerializedAgentMessage[];
      continuePrompt?: string;
      forceFinish?: boolean;
      bountySummary?: string;
      signal: AbortSignal;
    }): Promise<StepResult> => {
      const { scanMsgId, mode, passNumber, stepIndex, history, continuePrompt, forceFinish, bountySummary, signal } = opts;
      const phaseStepMap: Record<ScanPhase, number> = {
        scope: 1,
        recon: 2,
        probing: 3,
        analysis: 4,
        report: 5,
      };

      const startedAt = Date.now();
      let thinkInterval: ReturnType<typeof setInterval> | null = setInterval(() => {
        const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
        updateScanCardById(scanMsgId, (scan) =>
          scan.isThinking ? { ...scan, thinkingElapsedSec: sec } : scan,
        );
      }, 1000);

      updateScanCardById(scanMsgId, (scan) => ({
        ...scan,
        status: "running",
        isThinking: true,
        thinkingElapsedSec: 0,
        error: undefined,
        canRetryStep: false,
      }));

      try {
        const response = await fetch("/api/agent-step", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal,
          body: JSON.stringify({
            program: sessionRef.current.program,
            bountySummary,
            authorized: true,
            mode,
            passNumber,
            stepIndex,
            history,
            continuePrompt,
            forceFinish,
            settings: {
              provider: settings.provider,
              apiKey: settings.apiKey,
              baseUrl: settings.baseUrl,
              model: settings.model,
            },
          }),
        });

        if (!response.ok || !response.body) {
          let errText = `Step request failed (HTTP ${response.status}).`;
          try {
            const data = (await response.json()) as { error?: string };
            if (data.error) errText = data.error;
          } catch {
            // Keep default message.
          }
          throw new Error(errText);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let stepResult: StepResult | null = null;
        let streamError: string | null = null;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith("data:")) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;

            let evt: Record<string, unknown>;
            try {
              evt = JSON.parse(jsonStr) as Record<string, unknown>;
            } catch {
              continue;
            }

            if (evt.type === "thinking_start" || evt.type === "heartbeat") {
              const sec = Number(evt.elapsedSec ?? 0);
              updateScanCardById(scanMsgId, (scan) => ({
                ...scan,
                isThinking: true,
                thinkingElapsedSec: sec,
              }));
              setScanProgress({ current: 2, total: 5, label: `Model thinking (${sec}s)` });
            } else if (evt.type === "thinking_delta") {
              const preview = String(evt.preview ?? "");
              const sec = Number(evt.elapsedSec ?? 0);
              updateScanCardById(scanMsgId, (scan) => ({
                ...scan,
                isThinking: true,
                thinkingElapsedSec: sec,
                thinkingPreview: preview,
              }));
            } else if (evt.type === "thinking_done") {
              const sec = Number(evt.elapsedSec ?? 0);
              updateScanCardById(scanMsgId, (scan) => ({
                ...scan,
                isThinking: false,
                thinkingElapsedSec: sec,
              }));
            } else if (evt.type === "phase") {
              const phase = evt.phase as ScanPhase;
              const label = String(evt.label ?? phase);
              setScanProgress({ current: phaseStepMap[phase] ?? 2, total: 5, label });
              updateScanCardById(scanMsgId, (scan) => ({
                ...scan,
                phase,
                completedPhases:
                  scan.phase !== phase && !scan.completedPhases.includes(scan.phase)
                    ? [...scan.completedPhases, scan.phase]
                    : scan.completedPhases,
              }));
            } else if (evt.type === "reasoning") {
              const text = String(evt.text ?? "").trim();
              if (text) {
                updateScanCardById(scanMsgId, (scan) => ({
                  ...scan,
                  reasoning: [...scan.reasoning, text],
                }));
              }
            } else if (evt.type === "tool_start") {
              const id = String(evt.id ?? createId("tool"));
              const tool = String(evt.tool ?? "tool");
              const label = String(evt.label ?? tool);
              const row: ScanToolCallLog = { id, tool, label, status: "running" };
              updateScanCardById(scanMsgId, (scan) => ({
                ...scan,
                isThinking: false,
                toolCalls: [...scan.toolCalls, row],
              }));
            } else if (evt.type === "tool_result") {
              const id = String(evt.id ?? "");
              const ok = Boolean(evt.ok);
              const blocked = Boolean(evt.blocked);
              const status: ScanToolCallLog["status"] = blocked ? "blocked" : ok ? "done" : "warn";
              updateScanCardById(scanMsgId, (scan) => ({
                ...scan,
                toolCalls: scan.toolCalls.map((item) =>
                  item.id === id
                    ? {
                        ...item,
                        label: String(evt.label ?? item.label),
                        summary: String(evt.summary ?? ""),
                        httpStatus: typeof evt.httpStatus === "number" ? evt.httpStatus : undefined,
                        durationMs: typeof evt.durationMs === "number" ? evt.durationMs : undefined,
                        request: typeof evt.request === "string" ? evt.request : undefined,
                        responseExcerpt: typeof evt.responseExcerpt === "string" ? evt.responseExcerpt : undefined,
                        detail: typeof evt.detail === "string" ? evt.detail : undefined,
                        status,
                      }
                    : item,
                ),
              }));
              if (typeof evt.request === "string") {
                patchSession((current) => ({
                  ...current,
                  evidence: [
                    ...current.evidence,
                    {
                      id: createId("ev"),
                      kind: "http",
                      title: String(evt.label ?? evt.tool ?? "HTTP tool"),
                      request: String(evt.request),
                      response: String(evt.responseExcerpt ?? evt.detail ?? ""),
                      createdAt: Date.now(),
                    },
                  ],
                }));
              }
            } else if (evt.type === "finding" && evt.finding) {
              const finding = humanizeFinding(evt.finding as Finding, sessionRef.current);
              patchSession((current) => ({
                ...current,
                findings: [...current.findings, finding],
              }));
            } else if (evt.type === "step_done") {
              stepResult = {
                done: Boolean(evt.done),
                forceNextFinish: Boolean(evt.forceNextFinish),
                history: (evt.history as SerializedAgentMessage[]) ?? history,
                coverageDelta: evt.coverageDelta as CoverageSummary | undefined,
                verdict: evt.verdict as ScanVerdict | undefined,
                findings: evt.findings as Finding[] | undefined,
                rankedLeads: evt.rankedLeads as RankedLead[] | undefined,
                nextManualTests: evt.nextManualTests as string[] | undefined,
                notCovered: evt.notCovered as string[] | undefined,
                summaryMarkdown: typeof evt.summaryMarkdown === "string" ? evt.summaryMarkdown : undefined,
              };
            } else if (evt.type === "error") {
              streamError = String(evt.message ?? "Step failed.");
            }
          }
        }

        if (streamError) throw new Error(streamError);
        if (!stepResult) throw new Error("Connection ended before step completed.");
        return stepResult;
      } finally {
        if (thinkInterval) {
          clearInterval(thinkInterval);
          thinkInterval = null;
        }
        updateScanCardById(scanMsgId, (scan) => ({ ...scan, isThinking: false }));
      }
    },
    [patchSession, settings, updateScanCardById],
  );

  // Run a full multi-step pass (standard, deep, continue, retry, or overnight loop)
  const runScanPass = useCallback(
    async (opts: {
      existingMsgId?: string;
      mode: ScanDepthMode;
      continuePrompt?: string;
      overnightDuration?: OvernightDuration;
      resumingOvernight?: boolean;
      waitUntil?: number;
      focusedLead?: RankedLead;
    }) => {
      if (!sessionRef.current.authorization?.accepted && !sessionRef.current.program.isPracticeLab) {
        toast.error("Confirm authorization before scanning.");
        return;
      }

      if (sessionRef.current.program.isPracticeLab) {
        scanAbortRef.current?.abort();
        scanAbortRef.current = new AbortController();
        const signal = scanAbortRef.current.signal;
        setBusy(true);
        setScanProgress({ current: 0, total: 4, label: "Starting Practice Lab demo" });
        append([
          assistantMessage(
            "Running simulated Practice Lab scan (demo only — no live network requests).",
            undefined,
            { isPracticeLab: true },
          ),
        ]);
        try {
          const patch = await runScopedScan(
            sessionRef.current,
            sessionRef.current.scanMode,
            setScanProgress,
            (stream) => {
              if (signal.aborted) return;
              patchSession((current) => ({
                ...current,
                timeline: stream.timeline ?? current.timeline,
                evidence: stream.evidence ?? current.evidence,
                findings: (stream.findings ?? current.findings).map((f) => humanizeFinding(f, current)),
              }));
            },
            signal,
          );
          if (signal.aborted) return;
          const findings = (patch.findings ?? sessionRef.current.findings).map((f) =>
            humanizeFinding(f, sessionRef.current),
          );
          patchSession((current) => ({ ...current, ...patch, findings, step: "findings" }));
          const findingCards = findings.slice(0, 6).map((finding) =>
            assistantMessage(
              `${finding.severity.toUpperCase()}: ${finding.title}`,
              { type: "finding", findingId: finding.id },
              { isPracticeLab: true },
            ),
          );
          const markdown = sessionReportMarkdown({ ...sessionRef.current, findings });
          append([
            assistantMessage(
              `Practice Lab demo finished with ${findings.length} simulated findings.`,
              undefined,
              { isPracticeLab: true },
            ),
            ...findingCards,
            ...(markdown
              ? [assistantMessage("Practice Lab report draft:", { type: "report", markdown }, { isPracticeLab: true })]
              : []),
          ]);
        } finally {
          setBusy(false);
          setScanProgress(null);
        }
        return;
      }

      if (!live) {
        promptForKey("Add an API key (e.g. Vikey) in Settings so the live tool-calling agent can scan your confirmed in-scope targets.");
        return;
      }

      scanAbortRef.current?.abort();
      scanAbortRef.current = new AbortController();
      const signal = scanAbortRef.current.signal;
      setBusy(true);

      const bountySummary = findLatestBountySummary(sessionRef.current);
      const modelMeta: ModelMeta = {
        id: activeModel.id,
        name: activeModel.name,
        provider: activeModel.provider,
        variant: activeModel.variant,
        type: activeModel.type,
        typeLabel: activeModel.typeLabel,
      };

      let scanMsgId = opts.existingMsgId;
      let existingScan: ScanRunData | undefined;
      if (scanMsgId) {
        const msg = sessionRef.current.messages.find((m) => m.id === scanMsgId);
        if (msg?.card?.type === "scan") existingScan = msg.card.scan;
      }

      let overnightState: OvernightState | undefined = existingScan?.overnight;
      if (opts.mode === "overnight") {
        const wakeOk = await requestWakeLock();
        if (!opts.resumingOvernight || !overnightState) {
          const duration = opts.overnightDuration ?? "4h";
          const ms = durationToMs(duration);
          overnightState = {
            active: true,
            duration,
            startedAt: Date.now(),
            endsAt: ms ? Date.now() + ms : null,
            passesCompleted: existingScan?.passNumber ?? 0,
            stepsCompleted: existingScan?.stepCount ?? 0,
            maxSteps: duration === "1h" ? 24 : duration === "4h" ? 60 : duration === "8h" ? 100 : 140,
            wakeLockActive: wakeOk,
          };
        } else {
          overnightState = { ...overnightState, active: true, wakeLockActive: wakeOk };
        }
      }

      if (!scanMsgId || !existingScan) {
        scanMsgId = createId("msg");
        const initialScan: ScanRunData = {
          runId: createId("scan"),
          programName: sessionRef.current.program.name || "Target",
          bountySummary,
          phase: "scope",
          completedPhases: [],
          status: "running",
          mode: opts.mode,
          passNumber: 1,
          stepCount: 0,
          isThinking: true,
          thinkingElapsedSec: 0,
          reasoning: [],
          toolCalls: [],
          findings: [],
          overnight: overnightState,
          history: [],
        };
        append([
          {
            id: scanMsgId,
            role: "assistant",
            content: "",
            createdAt: Date.now(),
            card: { type: "scan", scan: initialScan },
            model: modelMeta,
          },
        ]);
        existingScan = initialScan;
      } else {
        updateScanCardById(scanMsgId, (scan) => ({
          ...scan,
          status: "running",
          mode: opts.mode,
          passNumber: opts.continuePrompt ? (scan.passNumber ?? 1) + 1 : scan.passNumber ?? 1,
          error: undefined,
          canRetryStep: false,
          overnight: overnightState ?? scan.overnight,
        }));
      }

      const activeScanId = scanMsgId;
      if (opts.waitUntil) {
        updateScanCardById(opts.existingMsgId ?? activeScanId, (scan) => ({
          ...scan,
          isThinking: false,
          waitingUntil: opts.waitUntil,
          reasoning: [...scan.reasoning, "Waiting for the website to allow checks again. No requests will be sent until then."],
        }));
        const initialWait = await waitForWindow(opts.waitUntil, signal, () => {
          setScanProgress({ current: 1, total: 5, label: "Waiting for the website to allow checks again" });
        });
        updateScanCardById(opts.existingMsgId ?? activeScanId, (scan) => ({
          ...scan,
          waitingUntil: undefined,
          ...(initialWait ? {} : {
            status: "stopped" as const,
            overnight: scan.overnight ? { ...scan.overnight, active: false, wakeLockActive: false } : undefined,
          }),
        }));
        if (!initialWait) {
          await releaseWakeLock();
          setBusy(false);
          setScanProgress(null);
          return;
        }
      }
      let history: SerializedAgentMessage[] = existingScan.history ?? [];
      let passNumber = opts.continuePrompt ? (existingScan.passNumber ?? 1) + 1 : existingScan.passNumber ?? 1;
      let totalSteps = existingScan.stepCount ?? 0;
      let nextContinuePrompt = opts.continuePrompt;

      const MAX_STEPS_PER_PASS = opts.mode === "deep" ? 7 : 6;

      try {
        while (!signal.aborted) {
          let forceNextFinish = false;
          for (let passStep = 0; passStep < MAX_STEPS_PER_PASS; passStep += 1) {
            if (signal.aborted) break;
            const forceFinish = forceNextFinish || passStep === MAX_STEPS_PER_PASS - 1;
            let result: StepResult | null = null;
            let attempt = 0;

            // Auto-retry once on timeout / transient network drop
            while (attempt < 2) {
              try {
                result = await executeOneStep({
                  scanMsgId: activeScanId,
                  mode: opts.mode,
                  passNumber,
                  stepIndex: totalSteps,
                  history,
                  continuePrompt: passStep === 0 ? nextContinuePrompt : undefined,
                  forceFinish,
                  bountySummary,
                  signal,
                });
                nextContinuePrompt = undefined;
                break;
              } catch (err) {
                if (signal.aborted) throw err;
                attempt += 1;
                const msg = err instanceof Error ? err.message : "Step failed.";
                if (attempt < 2) {
                  updateScanCardById(activeScanId, (scan) => ({
                    ...scan,
                    reasoning: [
                      ...scan.reasoning,
                      `Step interrupted (${msg}). Auto-retrying once from saved state…`,
                    ],
                  }));
                  await new Promise((r) => setTimeout(r, 1500));
                } else {
                  updateScanCardById(activeScanId, (scan) => ({
                    ...scan,
                    status: "error",
                    isThinking: false,
                    canRetryStep: true,
                    history,
                    error: `${msg} Your progress (${totalSteps} step(s)) is saved — click Retry this step.`,
                  }));
                  return;
                }
              }
            }

            if (!result) break;
            history = result.history;
            totalSteps += 1;
            forceNextFinish = Boolean(result.forceNextFinish);

            updateScanCardById(activeScanId, (scan) => {
              const mergedCoverage = result!.coverageDelta
                ? mergeCoverage(scan.coverage, result!.coverageDelta)
                : scan.coverage;
              const existingIds = new Set((scan.findings ?? []).map((f) => `${f.title}|${f.asset}`));
              const newFindings = (result!.findings ?? [])
                .map((f) => humanizeFinding(f, sessionRef.current))
                .filter((f) => !existingIds.has(`${f.title}|${f.asset}`));
              const allFindings = [...(scan.findings ?? []), ...newFindings];

              const verdict = result!.verdict
                ? {
                    ...result!.verdict,
                    bugCount: allFindings.length,
                    status: (allFindings.length > 0 ? "bugs_found" : "no_bug_confirmed") as ScanVerdict["status"],
                    headline:
                      allFindings.length > 0
                        ? `Found ${allFindings.length} potential bug${allFindings.length === 1 ? "" : "s"}`
                        : "No bug confirmed yet",
                  }
                : scan.verdict;

              const nextOvernight = scan.overnight
                ? {
                    ...scan.overnight,
                    stepsCompleted: totalSteps,
                    passesCompleted: result!.done ? scan.overnight.passesCompleted + 1 : scan.overnight.passesCompleted,
                  }
                : undefined;

              return {
                ...scan,
                stepCount: totalSteps,
                history,
                coverage: mergedCoverage,
                findings: allFindings,
                verdict,
                rankedLeads:
                  result!.done && opts.focusedLead
                    ? mergeFocusedLeads(result!.rankedLeads ?? [], existingScan?.rankedLeads ?? [], opts.focusedLead)
                    : result!.rankedLeads?.length ? result!.rankedLeads : scan.rankedLeads,
                nextManualTests: result!.nextManualTests?.length ? result!.nextManualTests : scan.nextManualTests,
                notCovered: result!.notCovered?.length ? result!.notCovered : scan.notCovered,
                summaryMarkdown: result!.summaryMarkdown || scan.summaryMarkdown,
                overnight: nextOvernight,
                status: result!.done && opts.mode !== "overnight" ? "done" : "running",
                phase: result!.done ? "report" : scan.phase,
                completedPhases: result!.done
                  ? ["scope", "recon", "probing", "analysis", "report"]
                  : scan.completedPhases,
              };
            });

            if (result.done) break;
          }

          // If NOT overnight mode, stop after completing the pass
          if (opts.mode !== "overnight") break;

          // Overnight mode: check duration & step budget
          const curMsg = sessionRef.current.messages.find((m) => m.id === activeScanId);
          const curScan = curMsg?.card?.type === "scan" ? curMsg.card.scan : undefined;
          const ov = curScan?.overnight;
          const timeUp = Boolean(ov?.endsAt && Date.now() >= ov.endsAt);
          const stepsUp = Boolean(ov && totalSteps >= ov.maxSteps);

          if (signal.aborted || !ov?.active || timeUp || stepsUp) {
            const elapsedMs = ov ? Date.now() - ov.startedAt : 0;
            const findingsCount = curScan?.findings?.length ?? 0;
            const morningSummary: MorningSummary = {
              finishedAt: Date.now(),
              elapsedMs,
              passesCompleted: ov?.passesCompleted ?? passNumber,
              stepsCompleted: totalSteps,
              hostsCovered: curScan?.coverage?.hostsCovered ?? [],
              findingsCount,
              headline:
                findingsCount > 0
                  ? `Overnight hunt complete: ${findingsCount} potential bug(s) flagged for review`
                  : "Overnight hunt complete: no confirmed passive bugs, leads ranked for manual testing",
              highlights: [
                `Executed ${curScan?.coverage?.httpRequests ?? 0} scoped HTTP requests across ${curScan?.coverage?.hostsCovered?.join(", ") || sessionRef.current.program.name}`,
                `Extracted ${curScan?.coverage?.endpointsExtracted ?? 0} endpoints and inspected ${curScan?.coverage?.exposedPathsChecked ?? 0} exposed/API paths`,
                ...(curScan?.nextManualTests?.slice(0, 2) ?? []),
              ],
              topLeads: (curScan?.rankedLeads ?? []).slice(0, 4),
            };
            updateScanCardById(activeScanId, (scan) => ({
              ...scan,
              status: signal.aborted ? "stopped" : "done",
              overnight: scan.overnight ? { ...scan.overnight, active: false, wakeLockActive: false } : undefined,
              morningSummary,
            }));
            break;
          }

          if (opts.waitUntil) {
            updateScanCardById(activeScanId, (scan) => ({
              ...scan,
              status: "done",
              overnight: scan.overnight ? { ...scan.overnight, active: false, wakeLockActive: false } : undefined,
            }));
            break;
          }

          // Polite pause between overnight passes, then rotate to next deeper pass
          passNumber += 1;
          nextContinuePrompt = `Start overnight pass #${passNumber}. Rotate to untested in-scope routes, API docs (discover_api_docs), auth flows (inspect_auth_flows), deeper JS params (discover_js_params), and top ranked leads. Do not repeat identical checks already completed.`;
          setScanProgress({ current: 1, total: 5, label: `Overnight pause before pass #${passNumber}` });
          await new Promise((r) => setTimeout(r, 8000));
        }
      } catch (error) {
        if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
          updateScanCardById(activeScanId, (scan) => ({
            ...scan,
            status: "stopped",
            isThinking: false,
            overnight: scan.overnight ? { ...scan.overnight, active: false, wakeLockActive: false } : undefined,
          }));
          return;
        }
        updateScanCardById(activeScanId, (scan) => ({
          ...scan,
          status: "error",
          isThinking: false,
          canRetryStep: true,
          error: error instanceof Error ? error.message : "Live scan failed.",
        }));
      } finally {
        await releaseWakeLock();
        setBusy(false);
        setScanProgress(null);
      }
    },
    [
      activeModel,
      append,
      executeOneStep,
      live,
      patchSession,
      promptForKey,
      releaseWakeLock,
      requestWakeLock,
      updateScanCardById,
    ],
  );

  // Resume active overnight hunt after a page reload
  useEffect(() => {
    if (resumedOvernightRef.current || !live) return;
    const latestId = findLatestScanMessageId(sessionRef.current);
    if (!latestId) return;
    const msg = sessionRef.current.messages.find((m) => m.id === latestId);
    if (msg?.card?.type === "scan" && msg.card.scan.overnight?.active) {
      resumedOvernightRef.current = true;
      toast.message("Resuming saved overnight hunt…");
      const waitingUntil = msg.card.scan.waitingUntil;
      void runScanPass({
        existingMsgId: latestId,
        mode: "overnight",
        resumingOvernight: true,
        waitUntil: waitingUntil,
        continuePrompt: waitingUntil
          ? "The waiting period is over. Check the highest-ranked previous lead once, passively and strictly in scope. If the website still returns 429, stop and report it."
          : "Resumed after page reload. Continue rotating through remaining in-scope leads and passive checks.",
      });
    }
  }, [live, runScanPass]);

  const handleRetryScan = useCallback(
    (msgId: string) => {
      const msg = sessionRef.current.messages.find((m) => m.id === msgId);
      const mode: ScanDepthMode = msg?.card?.type === "scan" ? msg.card.scan.mode ?? "standard" : "standard";
      void runScanPass({ existingMsgId: msgId, mode });
    },
    [runScanPass],
  );

  const handleContinueScan = useCallback(
    (msgId: string) => {
      void runScanPass({
        existingMsgId: msgId,
        mode: "standard",
        continuePrompt:
          "Continue scanning from where you stopped. Follow up on remaining leads, untested in-scope endpoints, and produce an updated verdict.",
      });
    },
    [runScanPass],
  );

  const handleGoDeeperScan = useCallback(
    (msgId: string) => {
      void runScanPass({
        existingMsgId: msgId,
        mode: "deep",
        continuePrompt:
          "Go deeper on the top leads and all confirmed in-scope hosts (including any newly confirmed subdomains): run discover_api_docs, inspect_auth_flows, discover_js_params, and targeted passive checks on newly discovered routes. Stay passive and strictly in scope.",
      });
    },
    [runScanPass],
  );

  const handleChaseLead = useCallback(
    (msgId: string, lead: RankedLead) => {
      const msg = sessionRef.current.messages.find((m) => m.id === msgId);
      if (msg?.card?.type !== "scan") return;
      const scan = msg.card.scan;
      const state = analyzeNextStep(scan, msg.createdAt);
      const blocked = state.rateLimits.map((r) => r.host + " (until " + new Date(r.end).toISOString() + ")");
      updateScanCardById(msgId, (current) => ({
        ...current,
        chasedLeads: [...new Set([...(current.chasedLeads ?? []), leadKey(lead)])],
      }));
      const remaining = (scan.rankedLeads ?? []).filter((l) => leadKey(l) !== leadKey(lead));
      void runScanPass({
        existingMsgId: msgId,
        mode: "deep",
        focusedLead: lead,
        continuePrompt:
          "Chase ONLY this one selected lead now: " + JSON.stringify(lead) +
          ". Stay passive, low-impact, and strictly within confirmed in-scope hosts. " +
          (blocked.length ? "Do NOT send any requests to these rate-limited hosts, and do not try to bypass their limits: " + blocked.join(", ") + ". " : "") +
          "Do not make state-changing requests. When this lead has been investigated, finish with the usual JSON report. " +
          "Keep the remaining unchecked leads in rankedLeads, ordered by value, and drop this selected lead unless it still needs follow-up. " +
          "Remaining leads: " + JSON.stringify(remaining) +
          ". Add a plainLanguage description to each finding and lead for a non-technical user.",
      });
    },
    [runScanPass, updateScanCardById],
  );

  const handleWaitOvernight = useCallback(
    (msgId: string) => {
      const msg = sessionRef.current.messages.find((m) => m.id === msgId);
      if (msg?.card?.type !== "scan") return;
      const state = analyzeNextStep(msg.card.scan, msg.createdAt);
      const lead = state.leads.find((l) => state.rateLimits.some((r) => {
        try {
          return new URL(/^https?:\/\//i.test(l.target) ? l.target : "https://" + l.target).hostname.toLowerCase() === r.host;
        } catch {
          return false;
        }
      })) ?? state.leads[0];
      const waitUntil = lead
        ? (state.rateLimits.find((r) => {
            try {
              return new URL(/^https?:\/\//i.test(lead.target) ? lead.target : "https://" + lead.target).hostname.toLowerCase() === r.host;
            } catch {
              return false;
            }
          })?.end ?? state.earliest ?? Date.now())
        : (state.earliest ?? Date.now());
      const remaining = Math.max(0, waitUntil - Date.now());
      const duration: OvernightDuration =
        remaining < 55 * 60_000 ? "1h" :
        remaining < 3.75 * 3600_000 ? "4h" :
        remaining < 7.75 * 3600_000 ? "8h" : "until_stopped";
      void runScanPass({
        existingMsgId: msgId,
        mode: "overnight",
        overnightDuration: duration,
        continuePrompt: "The waiting period is over. " +
          (lead ? "Investigate this lead only: " + JSON.stringify(lead) + ". " : "Recheck the previously rate-limited areas once. ") +
          "Stay passive and strictly in scope. If the website still returns 429, stop and report it.",
        waitUntil: waitUntil + 1500,
      });
    },
    [runScanPass],
  );

  const handleStartOvernight = useCallback(
    (msgId: string, duration: OvernightDuration) => {
      void runScanPass({
        existingMsgId: msgId,
        mode: "overnight",
        overnightDuration: duration,
        continuePrompt:
          "Start Overnight Hunt (Menu Nginep). Methodically rotate across in-scope assets, API docs, auth flows, JS parameter discovery, and ranked leads.",
      });
    },
    [runScanPass],
  );

  const handleImportCliFile = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text) as {
          program?: { name?: string; inScope?: string; outOfScope?: string };
          scan?: ScanRunData;
        };
        if (!data.scan) {
          toast.error("That file does not look like a HuntDesk CLI hunt export.");
          return;
        }
        if (data.program?.name) {
          patchSession((current) => ({
            ...current,
            program: {
              name: data.program!.name!,
              inScope: data.program!.inScope ?? current.program.inScope,
              outOfScope: data.program!.outOfScope ?? current.program.outOfScope,
              isPracticeLab: false,
            },
            authorization: { accepted: true, at: Date.now(), programId: data.program!.name! },
          }));
        }
        append([
          assistantMessage(`Imported CLI overnight hunt results from **${file.name}**.`, {
            type: "scan",
            scan: { ...data.scan, status: "done" },
          }),
        ]);
        toast.success("CLI hunt results imported.");
      } catch {
        toast.error("Could not parse that JSON file.");
      }
    },
    [append, patchSession],
  );

  const confirmAuthorization = useCallback(() => {
    setPendingAuth(false);
    patchSession((current) => ({
      ...current,
      authorization: {
        accepted: true,
        at: Date.now(),
        programId: current.record?.id || current.program.name || "active",
      },
      step: "scan",
    }));
    append([assistantMessage("Authorization saved. Launching the live step-by-step scan agent now.")]);
    void runScanPass({ mode: "standard" });
  }, [append, patchSession, runScanPass]);

  const declineAuthorization = useCallback(() => {
    setPendingAuth(false);
    append([
      assistantMessage(
        "Okay, I will not scan that target. Paste another authorized program, type scan fresh, or try Practice Lab.",
      ),
    ]);
  }, [append]);

  const toggleCandidateHost = useCallback(
    (messageId: string, host: string) => {
      let added = false;
      patchSession((current) => {
        const nextMessages = current.messages.map((msg) => {
          if (msg.id !== messageId || msg.card?.type !== "scope") return msg;
          const prevConfirmed = msg.card.confirmedCandidates ?? [];
          const exists = prevConfirmed.includes(host);
          added = !exists;
          const confirmedCandidates = exists
            ? prevConfirmed.filter((h) => h !== host)
            : [...prevConfirmed, host];
          const baseInScope = msg.card.inScope.filter((h) => !prevConfirmed.includes(h));
          const inScope = [...new Set([...baseInScope, ...confirmedCandidates])];
          return {
            ...msg,
            card: {
              ...msg.card,
              confirmedCandidates,
              inScope,
            },
          };
        });

        const existingLines = current.program.inScope
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        const nextInScopeLines = added
          ? [...new Set([...existingLines, host, `https://${host}`])]
          : existingLines.filter((l) => l !== host && l !== `https://${host}`);

        return {
          ...current,
          messages: nextMessages,
          program: {
            ...current.program,
            inScope: nextInScopeLines.join("\n"),
          },
        };
      });
      toast.message(added ? `Added ${host} to confirmed scope` : `Removed ${host} from scan scope`);
    },
    [patchSession],
  );

  const intakeProgram = useCallback(
    async (text: string, explicitUrl?: string) => {
      if (!live) {
        promptForKey(
          "Paste your Vikey (or OpenAI / OpenRouter / Anthropic / Custom) API key in Settings so HuntDesk can fetch the program page, extract real scope, and run live checks.",
        );
        return;
      }

      const parsed = parseProgramPaste(text);
      const targetUrl = explicitUrl || parsed.link || (parsed.domain ? `https://${parsed.domain}` : "");
      if (!targetUrl) {
        append([
          assistantMessage(
            "I could not find a program link or domain in that paste. Include the program URL or domain and send it again.",
          ),
        ]);
        return;
      }

      setBusy(true);
      const intakeStart = Date.now();
      setDraft(`Fetching ${targetUrl} and extracting scope with ${activeModel.name} (reasoning models may take 15–60s)…`);
      const intakeTimer = setInterval(() => {
        const s = Math.floor((Date.now() - intakeStart) / 1000);
        setDraft(`Model is thinking… (${s}s) — extracting real scope from ${targetUrl}`);
      }, 1000);

      try {
        const res = await fetch("/api/intake", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rawText: text,
            url: targetUrl,
            settings: {
              provider: settings.provider,
              apiKey: settings.apiKey,
              baseUrl: settings.baseUrl,
              model: settings.model,
            },
          }),
        });
        const data = (await res.json()) as IntakeApiResponse;
        if (!data.ok) {
          if (data.needsKey) {
            promptForKey(data.error || "API key required.");
          } else {
            append([assistantMessage(data.error || "Could not extract program scope.")]);
          }
          return;
        }

        const inScope = data.inScope ?? [];
        const outOfScope = data.outOfScope ?? [];
        const programName = data.programName || parsed.name || "Program";
        const submitUrl =
          data.submitContact && data.submitContact.includes("@") && !data.submitContact.startsWith("mailto:")
            ? `mailto:${data.submitContact}`
            : data.submitContact || parsed.submitUrl || targetUrl;

        const nextScope = scopeFromLists(
          programName,
          inScope.flatMap((host) => (host.startsWith("http") ? [host] : [host, `https://${host}`])),
          outOfScope,
        );

        patchSession((current) => ({
          ...current,
          program: nextScope,
          record: makeRecord({
            name: programName,
            platform: "vdp",
            url: data.link || targetUrl,
            submitUrl,
            rules: (data.rules ?? []).join("\n"),
            reputation: {
              source: "live",
              note: data.fetchedOk
                ? `Extracted from ${data.fetchedUrl} (HTTP ${data.fetchedStatus})`
                : "Extracted from pasted program details.",
            },
          }),
          authorization: null,
          step: "program",
        }));

        const intro = data.fetchedOk
          ? `Fetched ${data.fetchedUrl} (HTTP ${data.fetchedStatus}) and extracted scope for **${programName}**.`
          : `Extracted scope for **${programName}** from your paste.`;

        append([
          assistantMessage(
            intro,
            {
              type: "scope",
              name: programName,
              fetchedUrl: data.fetchedUrl,
              fetchedStatus: data.fetchedStatus,
              bounty: data.bountySummary || undefined,
              inScope,
              outOfScope,
              rules: data.rules ?? [],
              candidateSubdomains: data.candidateSubdomains ?? [],
              confirmedCandidates: [],
              candidateNote: data.candidateNote,
              submit: data.submitContact || undefined,
              link: data.link || targetUrl,
            },
            { model: data.model },
          ),
        ]);
        askAuthorization(programName, data.model);
      } catch (err) {
        append([
          assistantMessage(
            err instanceof Error ? err.message : "Failed to read that program. Try again.",
          ),
        ]);
      } finally {
        clearInterval(intakeTimer);
        setDraft("");
        setBusy(false);
      }
    },
    [activeModel.name, append, askAuthorization, live, patchSession, promptForKey, settings],
  );

  const openDiscover = useCallback(async () => {
    setBusy(true);
    setDraft("Checking public bug bounty feeds…");
    try {
      const response = await fetch("/api/discover");
      const data = (await response.json()) as DiscoverResult;
      if (!data.ok || !data.programs?.length) {
        append([assistantMessage(data.error || "Could not load fresh programs right now.")]);
        return;
      }
      append([
        assistantMessage(
          `Found ${data.programs.length} fresh programs. Pick one to inspect its scope.`,
          { type: "programs", programs: data.programs },
        ),
      ]);
    } catch {
      append([assistantMessage("Could not load fresh programs right now.")]);
    } finally {
      setDraft("");
      setBusy(false);
    }
  }, [append]);

  const pickFreshProgram = useCallback(
    (program: FreshProgram) => {
      append([userMessage(`Inspect ${program.name} (${program.url})`)]);
      void intakeProgram(`${program.name}\n${program.url}`, program.url);
    },
    [append, intakeProgram],
  );

  const startPracticeLab = useCallback(() => {
    const lab = practiceLabSession();
    replaceSession({
      ...lab,
      messages: [
        assistantMessage(
          "Practice Lab loaded (Simulated Demo — Northwind Notes). No live requests leave your browser. Say yes or click confirm to run the demo scan.",
          { type: "auth", programName: lab.program.name },
          { isPracticeLab: true },
        ),
      ],
    });
    setPendingAuth(true);
    setMoreOpen(false);
  }, [replaceSession]);

  const send = useCallback(
    async (override?: string) => {
      const content = (override ?? composer).trim();
      if (!content) return;
      const lower = content.toLowerCase();

      if (["stop", "panic", "berhenti"].includes(lower)) {
        setComposer("");
        panicStop();
        return;
      }

      if (pendingAuth && isAffirmative(content)) {
        setComposer("");
        append([userMessage(content)]);
        confirmAuthorization();
        return;
      }
      if (pendingAuth && isNegative(content)) {
        setComposer("");
        append([userMessage(content)]);
        declineAuthorization();
        return;
      }

      // Chat shortcuts for Continue / Go deeper / Overnight hunt
      const latestScanId = findLatestScanMessageId(sessionRef.current);
      if (latestScanId && !busy) {
        if (/^(lanjut|continue|resume|teruskan)$/i.test(lower)) {
          setComposer("");
          append([userMessage(content)]);
          handleContinueScan(latestScanId);
          return;
        }
        if (/^(deep|go deeper|gali lagi|dalemin|scan deep|deeper)$/i.test(lower)) {
          setComposer("");
          append([userMessage(content)]);
          handleGoDeeperScan(latestScanId);
          return;
        }
        if (/^(nginep|menu nginep|overnight|overnight hunt|begadang)$/i.test(lower)) {
          setComposer("");
          append([userMessage(content)]);
          handleStartOvernight(latestScanId, "4h");
          return;
        }
      }

      if (isFreshDiscoverCommand(content)) {
        setComposer("");
        append([userMessage(content)]);
        void openDiscover();
        return;
      }
      if (/^(practice lab|start practice lab|lab)$/i.test(content)) {
        setComposer("");
        startPracticeLab();
        return;
      }
      if (looksLikeProgramPaste(content)) {
        setComposer("");
        append([userMessage(content)]);
        void intakeProgram(content);
        return;
      }
      if (busy) return;
      setComposer("");
      append([userMessage(content)]);

      if (!live) {
        promptForKey(
          "Add an API key in Settings to chat with the live HuntDesk agent, or try Practice Lab for a simulated walkthrough.",
        );
        return;
      }

      setBusy(true);
      try {
        abortRef.current?.abort();
        abortRef.current = new AbortController();
        await runLiveTurn({
          settings,
          userText: content,
          session: sessionRef.current,
          patch: patchSession,
          setDraft,
          signal: abortRef.current.signal,
        });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          setDraft("");
          return;
        }
        append([
          assistantMessage(
            error instanceof Error ? error.message : "The model could not finish that turn. Try again.",
          ),
        ]);
        setDraft("");
      } finally {
        setBusy(false);
      }
    },
    [
      append,
      busy,
      composer,
      confirmAuthorization,
      declineAuthorization,
      handleContinueScan,
      handleGoDeeperScan,
      handleStartOvernight,
      intakeProgram,
      live,
      openDiscover,
      panicStop,
      patchSession,
      pendingAuth,
      promptForKey,
      settings,
      startPracticeLab,
    ],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const copyReport = useCallback(async () => {
    const markdown = sessionRef.current.reportMarkdown || sessionReportMarkdown(sessionRef.current);
    if (!markdown) return;
    try {
      const current = sessionRef.current;
      const finding = findReportFinding(markdown, current);
      const source = finding && findingEvidence(finding, current).length > 0
        ? reportToMarkdown(buildEvidenceReport(finding, current))
        : markdown;
      await navigator.clipboard.writeText(labelReportMarkdown(source));
      toast.success("Laporan tersalin. Simpan judul dan body di kolom yang terpisah ya.");
    } catch {
      toast.error("Could not copy report.");
    }
  }, []);

  const openSubmit = useCallback(() => {
    const href = sessionRef.current.record?.submitUrl;
    if (!href) return;
    window.open(href, "_blank", "noopener,noreferrer");
  }, []);

  const actions = useMemo(
    () => [
      { id: "fresh", label: "Scan fresh", run: () => void send("scan fresh") },
      { id: "lab", label: "Practice Lab (Demo)", run: () => startPracticeLab() },
      { id: "settings", label: "Model & provider settings", run: () => setSettingsOpen(true) },
      { id: "import", label: "Import CLI overnight hunt JSON", run: () => fileInputRef.current?.click() },
      {
        id: "advanced",
        label: session.advanced ? "Back to chat" : "Open Advanced desk",
        run: () => patchSession((current) => ({ ...current, advanced: !current.advanced })),
      },
      {
        id: "reset",
        label: "Clear current hunt",
        run: () => {
          replaceSession(emptyHuntSession());
          setDraft("");
          setPendingAuth(false);
          setDrawerOpen(false);
        },
      },
    ],
    [patchSession, replaceSession, send, session.advanced, startPracticeLab],
  );

  const hasDrawerContent =
    session.evidence.length > 0 || session.findings.length > 0 || Boolean(session.reportMarkdown);
  const progressLabel = scanProgress
    ? `Phase ${scanProgress.current}/${scanProgress.total}: ${scanProgress.label}`
    : busy
      ? "Working"
      : "";

  return (
    <ReportSessionContext.Provider value={session}>
    <div className="hd-app">
      <Toaster position="top-center" theme={resolvedTheme} />
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        style={{ display: "none" }}
        onChange={handleImportCliFile}
      />
      <header className="hd-topbar hd-glass">
        <Link className="hd-brand" href="/">
          <Mark />
          {PRODUCT_NAME}
        </Link>
        <nav className="hd-top-center hd-site-links" aria-label="Site">
          <Link href="/docs">Docs</Link>
          <Link href="/how-it-works">How it works</Link>
        </nav>
        <div className="hd-top-actions">
          <button
            type="button"
            className="hd-model-pill"
            data-ready={live}
            onClick={() => setSettingsOpen(true)}
            title={
              live
                ? `${activeModel.displayTitle} (${activeModel.id}) — click to change model`
                : "Add API key & choose model"
            }
          >
            <span className="hd-model-pill-dot" data-ready={live} />
            {live ? (
              <>
                <span className="hd-model-pill-name">{activeModel.name}</span>
                <span className="hd-type-badge" data-type={activeModel.type}>
                  {activeModel.typeLabel}
                </span>
              </>
            ) : (
              <>
                <Sparkles size={13} />
                <span>Add API key</span>
              </>
            )}
            <ChevronDown size={13} />
          </button>

          {busy ? (
            <button className="hd-btn hd-stop" type="button" onClick={panicStop}>
              Stop
            </button>
          ) : null}

          <button
            className="hd-btn hd-btn-ghost"
            type="button"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((open) => !open)}
          >
            <Menu size={16} />
            Menu
          </button>
          {moreOpen ? (
            <div className="hd-menu hd-glass" role="menu">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  setSettingsOpen(true);
                }}
              >
                Model &amp; Settings
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  void send("scan fresh");
                }}
              >
                Scan fresh
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  fileInputRef.current?.click();
                }}
              >
                <Upload size={14} />
                Import CLI hunt JSON
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  startPracticeLab();
                }}
              >
                Practice Lab (Demo)
              </button>
              {hasDrawerContent ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    setDrawerOpen((open) => !open);
                  }}
                >
                  {drawerOpen ? "Hide evidence" : `Evidence & findings (${session.findings.length})`}
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  patchSession((current) => ({ ...current, advanced: !current.advanced }));
                }}
              >
                {session.advanced ? "Back to chat" : "Advanced desk"}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  setTheme(resolvedTheme === "dark" ? "light" : "dark");
                }}
              >
                {resolvedTheme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
                {resolvedTheme === "dark" ? "Light theme" : "Dark theme"}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  replaceSession(emptyHuntSession());
                  setDraft("");
                  setPendingAuth(false);
                  setDrawerOpen(false);
                }}
              >
                New hunt
              </button>
            </div>
          ) : null}
        </div>
      </header>

      <main className={session.advanced ? "hd-shell" : "hd-chat-shell"}>
        {session.advanced ? (
          <ScopePanel
            program={session.program}
            onChange={(program) => patchSession((current) => ({ ...current, program }))}
            onStartLab={startPracticeLab}
          />
        ) : null}

        <ChatPanel
          session={session}
          draft={draft}
          busy={busy}
          composer={composer}
          pendingAuth={pendingAuth}
          progressLabel={progressLabel}
          onComposer={setComposer}
          onSend={() => void send()}
          onPickProgram={pickFreshProgram}
          onConfirmAuth={confirmAuthorization}
          onDeclineAuth={declineAuthorization}
          onCopyReport={() => void copyReport()}
          onOpenSubmit={openSubmit}
          onOpenSettings={() => setSettingsOpen(true)}
          onStartPracticeLab={startPracticeLab}
          onToggleCandidate={toggleCandidateHost}
          onRetryScan={handleRetryScan}
          onContinueScan={handleContinueScan}
          onGoDeeperScan={handleGoDeeperScan}
          onStartOvernight={handleStartOvernight}
          onChaseLead={handleChaseLead}
          onWaitOvernight={handleWaitOvernight}
          onStopScan={panicStop}
          onDraftFindingReport={draftFindingReport}
        />

        {session.advanced || drawerOpen ? (
          <EvidencePanel
            session={session}
            onExport={() => void copyReport()}
            onDraftReport={() => void copyReport()}
          />
        ) : null}
      </main>

      <SettingsDialog
        key={settingsOpen ? "open" : "closed"}
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={setSettings}
      />

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} actions={actions} />
    </div>
    </ReportSessionContext.Provider>
  );
}
