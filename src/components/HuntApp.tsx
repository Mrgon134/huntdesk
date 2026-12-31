"use client";

import { ChevronDown, Menu, Moon, Sparkles, Sun } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Toaster, toast } from "sonner";
import { runLiveTurn } from "@/lib/agent-loop";
import { isFreshDiscoverCommand } from "@/lib/commands";
import { createId } from "@/lib/ids";
import { isAffirmative, isNegative, looksLikeProgramPaste, parseProgramPaste } from "@/lib/intake";
import { PRODUCT_NAME } from "@/lib/product";
import { emptyHuntSession, practiceLabSession } from "@/lib/practice-lab";
import { makeRecord, scopeFromLists } from "@/lib/program";
import { describeModel, hasUsableKey } from "@/lib/providers";
import { humanizeFinding, sessionReportMarkdown } from "@/lib/report";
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
  ProviderSettings,
  RankedLead,
  ScanPhase,
  ScanRunData,
  ScanToolCallLog,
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

  const append = useCallback(
    (messages: ChatMessage[]) => {
      patchSession((current) => ({ ...current, messages: [...current.messages, ...messages] }));
    },
    [patchSession],
  );

  const panicStop = useCallback(() => {
    scanAbortRef.current?.abort();
    abortRef.current?.abort();
    setBusy(false);
    setScanProgress(null);
    setDraft("");
    setPendingAuth(false);
    append([assistantMessage("Stopped. No more requests will be sent.")]);
    toast.message("Stopped.");
  }, [append]);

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

  const runLiveAgentScan = useCallback(async () => {
    if (!sessionRef.current.authorization?.accepted && !sessionRef.current.program.isPracticeLab) {
      toast.error("Confirm authorization before scanning.");
      return;
    }

    // Practice Lab stays clearly labeled simulated demo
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
            ? [
                assistantMessage(
                  "Practice Lab report draft:",
                  { type: "report", markdown },
                  { isPracticeLab: true },
                ),
              ]
            : []),
        ]);
      } finally {
        setBusy(false);
        setScanProgress(null);
      }
      return;
    }

    if (!live) {
      promptForKey("Add an API key (e.g. Vikey) in Settings so the real tool-calling agent can scan your confirmed in-scope targets.");
      return;
    }

    scanAbortRef.current?.abort();
    scanAbortRef.current = new AbortController();
    const signal = scanAbortRef.current.signal;
    setBusy(true);
    setScanProgress({ current: 1, total: 5, label: "Scope" });

    const runId = createId("scan");
    const scanMsgId = createId("msg");
    const modelMeta: ModelMeta = {
      id: activeModel.id,
      name: activeModel.name,
      provider: activeModel.provider,
      variant: activeModel.variant,
      type: activeModel.type,
      typeLabel: activeModel.typeLabel,
    };

    const initialScan: ScanRunData = {
      runId,
      programName: sessionRef.current.program.name || "Target",
      phase: "scope",
      completedPhases: [],
      status: "running",
      reasoning: [],
      toolCalls: [],
    };

    const updateScanCard = (updater: (scan: ScanRunData) => ScanRunData) => {
      patchSession((current) => ({
        ...current,
        messages: current.messages.map((msg) =>
          msg.id === scanMsgId && msg.card?.type === "scan"
            ? { ...msg, card: { type: "scan", scan: updater(msg.card.scan) } }
            : msg,
        ),
      }));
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

    try {
      const response = await fetch("/api/agent-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal,
        body: JSON.stringify({
          program: sessionRef.current.program,
          authorized: true,
          settings: {
            provider: settings.provider,
            apiKey: settings.apiKey,
            baseUrl: settings.baseUrl,
            model: settings.model,
          },
        }),
      });

      if (!response.ok || !response.body) {
        let errText = "Could not start live agent scan.";
        try {
          const data = (await response.json()) as { error?: string };
          if (data.error) errText = data.error;
        } catch {
          // Use default message.
        }
        updateScanCard((scan) => ({ ...scan, status: "error", error: errText }));
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const collectedFindings: Finding[] = [];
      const phaseStepMap: Record<ScanPhase, number> = {
        scope: 1,
        recon: 2,
        probing: 3,
        analysis: 4,
        report: 5,
      };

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

          if (evt.type === "phase") {
            const phase = evt.phase as ScanPhase;
            const label = String(evt.label ?? phase);
            setScanProgress({ current: phaseStepMap[phase] ?? 2, total: 5, label });
            updateScanCard((scan) => ({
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
              updateScanCard((scan) => ({ ...scan, reasoning: [...scan.reasoning, text] }));
            }
          } else if (evt.type === "tool_start") {
            const id = String(evt.id ?? createId("tool"));
            const tool = String(evt.tool ?? "tool");
            const label = String(evt.label ?? tool);
            const row: ScanToolCallLog = { id, tool, label, status: "running" };
            updateScanCard((scan) => ({ ...scan, toolCalls: [...scan.toolCalls, row] }));
          } else if (evt.type === "tool_result") {
            const id = String(evt.id ?? "");
            const ok = Boolean(evt.ok);
            const blocked = Boolean(evt.blocked);
            const status: ScanToolCallLog["status"] = blocked ? "blocked" : ok ? "done" : "warn";
            updateScanCard((scan) => ({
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
            collectedFindings.push(finding);
            patchSession((current) => ({
              ...current,
              findings: [...current.findings, finding],
            }));
          } else if (evt.type === "coverage" && evt.summary) {
            updateScanCard((scan) => ({ ...scan, coverage: evt.summary as CoverageSummary }));
          } else if (evt.type === "complete") {
            const coverage = evt.coverage as CoverageSummary | undefined;
            const rankedLeads = (evt.rankedLeads as RankedLead[] | undefined) ?? [];
            const nextManualTests = (evt.nextManualTests as string[] | undefined) ?? [];
            const summaryMarkdown = typeof evt.summaryMarkdown === "string" ? evt.summaryMarkdown : "";

            updateScanCard((scan) => ({
              ...scan,
              phase: "report",
              completedPhases: ["scope", "recon", "probing", "analysis", "report"],
              status: "done",
              coverage: coverage ?? scan.coverage,
              rankedLeads,
              nextManualTests,
              summaryMarkdown,
            }));

            const findingCards = collectedFindings.slice(0, 8).map((finding) =>
              assistantMessage(
                `${finding.severity.toUpperCase()}: ${finding.title}`,
                { type: "finding", findingId: finding.id },
                { model: modelMeta },
              ),
            );

            const reportSession = { ...sessionRef.current, findings: sessionRef.current.findings };
            const markdown = collectedFindings.length > 0 ? sessionReportMarkdown(reportSession) : "";
            const submitHref = reportSession.record?.submitUrl;
            const submitLabel = submitHref?.startsWith("mailto:") ? "Email the report" : "Open submit page";

            if (findingCards.length > 0 || markdown) {
              append([
                ...findingCards,
                ...(markdown
                  ? [
                      assistantMessage(
                        "Here is a humanized report draft based strictly on verified evidence.",
                        { type: "report", markdown, submitHref, submitLabel },
                        { model: modelMeta },
                      ),
                    ]
                  : []),
              ]);
            }
          } else if (evt.type === "error") {
            const msg = String(evt.message ?? "Scan failed.");
            updateScanCard((scan) => ({
              ...scan,
              status: "error",
              error: msg,
              coverage: (evt.coverage as CoverageSummary | undefined) ?? scan.coverage,
            }));
          }
        }
      }
    } catch (error) {
      if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        updateScanCard((scan) => ({ ...scan, status: "stopped" }));
        return;
      }
      updateScanCard((scan) => ({
        ...scan,
        status: "error",
        error: error instanceof Error ? error.message : "Live scan failed.",
      }));
    } finally {
      setBusy(false);
      setScanProgress(null);
    }
  }, [activeModel, append, live, patchSession, promptForKey, settings]);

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
    append([assistantMessage("Authorization saved. Launching the live tool-calling scan agent now.")]);
    void runLiveAgentScan();
  }, [append, patchSession, runLiveAgentScan]);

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
      setDraft(`Fetching ${targetUrl} and extracting scope with ${activeModel.name}…`);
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

      if (["stop", "panic", "berhenti"].includes(content.toLowerCase())) {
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
    const markdown = sessionReportMarkdown(sessionRef.current);
    if (!markdown) return;
    try {
      await navigator.clipboard.writeText(markdown);
      toast.success("Report copied.");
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
    <div className="hd-app">
      <Toaster position="top-center" theme={resolvedTheme} />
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
            title={live ? `${activeModel.displayTitle} (${activeModel.id}) — click to change model` : "Add API key & choose model"}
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
  );
}
