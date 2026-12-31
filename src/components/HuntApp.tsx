"use client";

import { Command, Moon, Settings, Sun } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Toaster, toast } from "sonner";
import { runLiveTurn } from "@/lib/agent-loop";
import { runDemoTurn } from "@/lib/demo-agent";
import { briefFromWriteup } from "@/lib/brief";
import { parseOpenApi, suggestedActions } from "@/lib/extras";
import { createId } from "@/lib/ids";
import { parsePluginPack, runPlugins } from "@/lib/plugins";
import { PRODUCT_NAME } from "@/lib/product";
import { diffScope } from "@/lib/program";
import { downloadAirgapPack, downloadProofPackage } from "@/lib/proof";
import { emptyHuntSession, practiceLabSession } from "@/lib/practice-lab";
import { hasUsableKey } from "@/lib/providers";
import { humanizeFinding, sessionReportMarkdown } from "@/lib/report";
import { replayInSandbox } from "@/lib/sandbox";
import { runScopedScan, type ScanProgress } from "@/lib/scanner";
import { formatScopeNotice, loadWatchedPrograms, noticeFromScopes, watchProgram, watchesDue } from "@/lib/watch";
import {
  loadHuntSession,
  loadPlatformToken,
  loadSettings,
  loadTheme,
  loadTregKey,
  saveHuntSession,
  savePlatformToken,
  saveSettings,
  saveTheme,
} from "@/lib/storage";
import type {
  DiscoverResult,
  FreshProgram,
  HuntSession,
  HuntStep,
  LookupResult,
  ProviderSettings,
  ThemePreference,
} from "@/lib/types";
import { ChatPanel } from "./ChatPanel";
import { VikeyLink } from "./VikeyLink";
import { CommandPalette } from "./CommandPalette";
import { EvidencePanel } from "./EvidencePanel";
import { FindingsStep } from "./FindingsStep";
import { Mark } from "./Mark";
import { ProgramStep, applyLookup } from "./ProgramStep";
import { ReportStep } from "./ReportStep";
import { ScanStep } from "./ScanStep";
import { ScopePanel } from "./ScopePanel";
import { SettingsDialog } from "./SettingsDialog";

const STEPS: Array<{ id: HuntStep; label: string }> = [
  { id: "program", label: "Program" },
  { id: "scan", label: "Scan" },
  { id: "findings", label: "Findings" },
  { id: "report", label: "Report" },
];

type MobilePane = "scope" | "chat" | "evidence";

function resolveTheme(preference: ThemePreference): "light" | "dark" {
  if (preference === "light" || preference === "dark") return preference;
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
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
  const [lookupInput, setLookupInput] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [discoverBusy, setDiscoverBusy] = useState(false);
  const [discoverResult, setDiscoverResult] = useState<DiscoverResult | null>(null);
  const [command, setCommand] = useState("");
  const [openApiDraft, setOpenApiDraft] = useState("");
  const [explain, setExplain] = useState("");
  const [copied, setCopied] = useState(false);
  const [briefDraft, setBriefDraft] = useState("");
  const [pluginDraft, setPluginDraft] = useState("");
  const [airgapPassword, setAirgapPassword] = useState("");
  const [mobilePane, setMobilePane] = useState<MobilePane>("chat");
  const sessionRef = useRef<HuntSession>(session);
  const abortRef = useRef<AbortController | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const resolvedTheme = resolveTheme(theme);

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

  const live = hasUsableKey(settings) && Boolean(settings.model);

  const go = useCallback(
    (step: HuntStep) => {
      patchSession((current) => ({ ...current, step }));
    },
    [patchSession],
  );

  const startPracticeLab = useCallback(() => {
    replaceSession(practiceLabSession());
    setLookupError("");
    toast.success("Practice Lab loaded. Confirm it is the lab, then press Fresh bug.");
  }, [replaceSession]);

  const applyLookupResult = useCallback(
    (result: LookupResult) => {
      if (!result.ok || !result.scope) {
        setLookupError(result.error || result.fallback || "Could not derive scope. Try another URL, or edit scope in Advanced.");
        if (result.program) {
          patchSession((current) => ({ ...current, record: result.program ?? current.record }));
        }
        return;
      }
      patchSession((current) => {
        const next = applyLookup(current, result);
        next.reconNotes = result.passiveNotes ?? [];
        if (next.record && current.program.inScope) {
          const diff = diffScope(current.program.inScope, next.program.inScope);
          next.record = {
            ...next.record,
            previousInScope: current.program.inScope,
            previousOutOfScope: current.program.outOfScope,
            scopeDiff: { ...diff, checkedAt: Date.now() },
          };
          const notice = noticeFromScopes(next.program.name || "This program", current.program.inScope, next.program.inScope);
          next.scopeNotice = notice ? formatScopeNotice(notice) : "";
        }
        return next;
      });
      setLookupError(result.fallback ?? "");
      toast.success("Scope derived. Confirm authorization, then press Fresh bug.");
    },
    [patchSession],
  );

  const lookup = useCallback(
    async (raw?: string) => {
      const url = (raw ?? lookupInput).trim();
      if (!url) {
        setLookupError("Paste a program URL or a domain you are allowed to test.");
        return false;
      }
      setLookupBusy(true);
      setLookupError("");
      try {
        const token = tokenInput.trim();
        if (token && sessionRef.current.record?.platform) {
          savePlatformToken(sessionRef.current.record.platform, token);
        }
        const response = await fetch("/api/lookup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url,
            token: token || undefined,
            tregKey: loadTregKey().trim() || undefined,
          }),
        });
        const result = (await response.json()) as LookupResult;
        applyLookupResult(result);
        if (result.program?.platform) {
          const saved = loadPlatformToken(result.program.platform);
          if (saved && !tokenInput.trim()) setTokenInput(saved);
        }
        return Boolean(result.ok && result.scope);
      } catch {
        setLookupError("Could not derive scope. Try another URL, or edit scope in Advanced.");
        return false;
      } finally {
        setLookupBusy(false);
      }
    },
    [applyLookupResult, lookupInput, tokenInput],
  );

  const openDiscover = useCallback(async () => {
    setDiscoverOpen(true);
    setDiscoverBusy(true);
    go("program");
    try {
      const response = await fetch("/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tregReady: loadTregKey().trim().length > 8 }),
      });
      const result = (await response.json()) as DiscoverResult;
      setDiscoverResult(result);
    } catch {
      setDiscoverResult({ ok: false, programs: [], sources: [], error: "Could not load public program lists." });
    } finally {
      setDiscoverBusy(false);
    }
  }, [go]);

  const freshBug = useCallback(async () => {
    if (sessionRef.current.program.isPracticeLab) {
      go("scan");
      return;
    }
    if (!sessionRef.current.program.inScope.trim()) {
      const ok = await lookup();
      if (!ok) return;
    }
    go("scan");
  }, [go, lookup]);

  const pickDiscovered = useCallback(
    async (program: FreshProgram) => {
      setDiscoverOpen(false);
      setLookupInput(program.url);
      const ok = await lookup(program.url);
      if (ok) go("scan");
    },
    [go, lookup],
  );

  const panicStop = useCallback(() => {
    scanAbortRef.current?.abort();
    abortRef.current?.abort();
    setBusy(false);
    setScanProgress(null);
    patchSession((current) => ({
      ...current,
      timeline: [
        ...current.timeline,
        {
          id: createId("step"),
          title: "Stopped",
          detail: "All in-flight scans and model turns were stopped.",
          status: "blocked",
          createdAt: Date.now(),
        },
      ],
    }));
    toast.message("Stopped. No more requests will be sent.");
  }, [patchSession]);

  const runScan = useCallback(async () => {
    if (busy) return;
    if (!sessionRef.current.authorization?.accepted) {
      toast.error("Confirm authorization before scanning.");
      return;
    }
    scanAbortRef.current?.abort();
    scanAbortRef.current = new AbortController();
    const signal = scanAbortRef.current.signal;
    setBusy(true);
    setScanProgress({ current: 0, total: 1, label: "Starting" });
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
            findings: (stream.findings ?? current.findings).map((finding) => humanizeFinding(finding, current)),
          }));
        },
        signal,
      );
      if (signal.aborted) return;
      patchSession((current) => ({
        ...current,
        ...patch,
        findings: (patch.findings ?? current.findings).map((finding) => humanizeFinding(finding, current)),
        step: "findings",
      }));
      toast.success("Scan finished. Review findings before you draft a report.");
    } catch (error) {
      if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        toast.message("Scan stopped.");
        return;
      }
      toast.error(error instanceof Error ? error.message : "Scan failed.");
    } finally {
      setBusy(false);
      setScanProgress(null);
    }
  }, [busy, patchSession]);

  const draftReport = useCallback(() => {
    patchSession((current) => ({
      ...current,
      reportMarkdown: sessionReportMarkdown({
        ...current,
        findings: current.findings.map((finding) => humanizeFinding(finding, current)),
      }),
      step: "report",
    }));
  }, [patchSession]);

  const copyReport = useCallback(async () => {
    const markdown = sessionRef.current.reportMarkdown || sessionReportMarkdown(sessionRef.current);
    if (!markdown) return;
    await navigator.clipboard.writeText(markdown);
    setCopied(true);
    toast.success("Report copied.");
    window.setTimeout(() => setCopied(false), 1600);
  }, []);

  const openSubmit = useCallback(() => {
    const url = sessionRef.current.record?.submitUrl;
    if (url) window.open(url, "_blank", "noopener");
    else toast.message("No submit URL for this program. Copy the report and paste it on the program page.");
  }, []);

  const send = useCallback(
    async (text?: string) => {
      const content = (text ?? composer).trim();
      if (!content) return;
      const lower = content.toLowerCase();
      if (lower === "stop" || lower === "panic" || lower === "berhenti") {
        setComposer("");
        setCommand("");
        panicStop();
        return;
      }
      if (busy) return;
      setComposer("");
      if (lower.includes("scan fresh bug") || lower.includes("cari fresh bug")) {
        void openDiscover();
        return;
      }
      if (lower === "fresh bug" || lower === "cari bug") {
        void freshBug();
        return;
      }

      if (content.startsWith("/")) {
        const command = content.slice(1).toLowerCase();
        if (command.startsWith("scan")) {
          go("scan");
          return;
        }
        if (command.startsWith("report")) {
          draftReport();
          return;
        }
        if (command.startsWith("lab")) {
          startPracticeLab();
          return;
        }
        if (command.startsWith("explain")) {
          const finding =
            sessionRef.current.findings.find((item) => item.id === sessionRef.current.selectedFindingId) ??
            sessionRef.current.findings[0];
          setExplain(
            finding
              ? `${finding.title}. ${finding.layman || finding.summary} Impact: ${finding.businessImpact || finding.impact}`
              : "Record a finding first.",
          );
          go("findings");
          return;
        }
      }

      setBusy(true);
      setMobilePane("chat");
      patchSession((current) => ({
        ...current,
        messages: [
          ...current.messages,
          { id: createId("msg"), role: "user", content, createdAt: Date.now() },
        ],
      }));

      try {
        if (live) {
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
        } else {
          abortRef.current?.abort();
          abortRef.current = new AbortController();
          await runDemoTurn(
            content,
            {
              getSession: () => sessionRef.current,
              setSession: patchSession,
              setDraft,
            },
            abortRef.current.signal,
          );
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          setDraft("");
          return;
        }
        const message =
          error instanceof Error ? error.message : "The model could not finish that turn. Try again.";
        patchSession((current) => ({
          ...current,
          messages: [
            ...current.messages,
            { id: createId("msg"), role: "assistant", content: message, createdAt: Date.now() },
          ],
        }));
        setDraft("");
      } finally {
        setBusy(false);
      }
    },
    [busy, composer, draftReport, freshBug, go, live, openDiscover, panicStop, patchSession, settings, startPracticeLab],
  );

  const submitCommand = useCallback(() => {
    const value = command.trim();
    if (!value) return;
    setCommand("");
    void send(value);
  }, [command, send]);

  const buildBrief = useCallback(async () => {
    const raw = briefDraft.trim();
    if (!raw) {
      toast.error("Paste a writeup URL or the writeup text.");
      return;
    }
    try {
      if (/^https?:\/\//i.test(raw)) {
        const response = await fetch("/api/brief", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: raw }),
        });
        const payload = (await response.json()) as { ok?: boolean; brief?: HuntSession["huntBrief"]; error?: string };
        if (!payload.ok || !payload.brief) {
          toast.error(payload.error || "Could not read that writeup.");
          return;
        }
        patchSession((current) => ({ ...current, huntBrief: payload.brief ?? null }));
      } else {
        patchSession((current) => ({ ...current, huntBrief: briefFromWriteup(raw) }));
      }
      toast.success("Hunt checklist ready. Stay inside the current scope.");
    } catch {
      toast.error("Could not build that hunt brief.");
    }
  }, [briefDraft, patchSession]);

  const watchCurrent = useCallback(() => {
    const current = sessionRef.current;
    if (!current.program.inScope.trim()) {
      toast.error("Pick a program first.");
      return;
    }
    watchProgram({
      id: current.record?.id ?? current.program.name,
      name: current.program.name || "Watched program",
      url: current.record?.url,
      inScope: current.program.inScope,
      outOfScope: current.program.outOfScope,
      checkedAt: Date.now(),
    });
    toast.success("Watching this program. HuntDesk will check scope again tomorrow.");
  }, []);

  useEffect(() => {
    const due = watchesDue(loadWatchedPrograms());
    if (due.length === 0) return;
    void (async () => {
      for (const item of due) {
        if (!item.url) continue;
        try {
          const response = await fetch("/api/lookup", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: item.url }),
          });
          const result = (await response.json()) as LookupResult;
          if (!result.ok || !result.scope) continue;
          const notice = noticeFromScopes(item.name, item.inScope, result.scope.inScope);
          watchProgram({ ...item, inScope: result.scope.inScope, outOfScope: result.scope.outOfScope, checkedAt: Date.now() });
          if (notice) {
            patchSession((current) => ({ ...current, scopeNotice: formatScopeNotice(notice) }));
            toast.message(formatScopeNotice(notice));
          }
        } catch {
          // A missed daily check should not block the desk.
        }
      }
    })();
  }, [patchSession]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
      if (event.key === "Escape") {
        setPaletteOpen(false);
        setSettingsOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const actions = useMemo(
    () => [
      { id: "lab", label: "/lab Start Practice Lab", run: () => startPracticeLab() },
      { id: "fresh", label: "Fresh bug / Cari bug", run: () => go(session.program.inScope ? "scan" : "program") },
      { id: "discover", label: "Scan fresh bug / Cari fresh bug", run: () => void openDiscover() },
      { id: "scan", label: "/scan Run comprehensive scan", run: () => go("scan") },
      { id: "findings", label: "Open findings", run: () => go("findings") },
      { id: "report", label: "/report Draft report", run: draftReport },
      {
        id: "explain",
        label: "/explain this finding",
        run: () => {
          const finding =
            session.findings.find((item) => item.id === session.selectedFindingId) ?? session.findings[0];
          setExplain(
            finding
              ? `${finding.title}. ${finding.layman || finding.summary}`
              : "Record a finding first.",
          );
          go("findings");
        },
      },
      { id: "settings", label: "Open provider settings", run: () => setSettingsOpen(true) },
      {
        id: "theme",
        label: resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme",
        run: () => setTheme(resolvedTheme === "dark" ? "light" : "dark"),
      },
      {
        id: "advanced",
        label: session.advanced ? "Leave advanced mode" : "Open advanced mode",
        run: () => patchSession((current) => ({ ...current, advanced: !current.advanced })),
      },
      {
        id: "reset",
        label: "Clear current hunt",
        run: () => {
          replaceSession(emptyHuntSession());
          setDraft("");
        },
      },
    ],
    [draftReport, go, openDiscover, patchSession, replaceSession, resolvedTheme, session, startPracticeLab],
  );

  return (
    <div className="hd-app">
      <Toaster position="top-center" theme={resolvedTheme} />
      <header className="hd-topbar hd-glass">
        <div className="hd-brand">
          <Mark />
          {PRODUCT_NAME}
        </div>
        <div className="hd-top-center">
          <nav className="hd-stepper" aria-label="Hunt steps">
            {STEPS.map((step) => (
              <button
                key={step.id}
                type="button"
                data-active={session.step === step.id}
                onClick={() => go(step.id)}
              >
                {session.step === step.id ? (
                  <motion.span className="hd-stepper-pill" layoutId="step-pill" />
                ) : null}
                <span>{step.label}</span>
              </button>
            ))}
          </nav>
        </div>
        <div className="hd-top-actions">
          {busy ? (
            <button className="hd-btn hd-stop" type="button" onClick={panicStop}>
              Stop
            </button>
          ) : null}
          <button
            className="hd-btn hd-btn-ghost"
            type="button"
            onClick={() => patchSession((current) => ({ ...current, advanced: !current.advanced }))}
          >
            {session.advanced ? "Guided" : "Advanced"}
          </button>
          <button className="hd-btn hd-btn-ghost" type="button" onClick={() => setPaletteOpen(true)}>
            <Command size={14} />
            <span>K</span>
          </button>
          <button
            className="hd-btn hd-icon-btn hd-btn-ghost"
            type="button"
            aria-label="Toggle theme"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          >
            {resolvedTheme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button
            className="hd-btn hd-icon-btn hd-btn-ghost"
            type="button"
            aria-label="Settings"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={16} />
          </button>
        </div>
      </header>

      {!live ? (
        <div className="hd-banner" style={{ margin: "10px 12px 0", borderRadius: 12 }}>
          <span>No API key yet. Practice Lab still runs with sample data.</span>
          <span className="hd-chips">
            <button className="hd-btn" type="button" onClick={() => setSettingsOpen(true)}>
              Add Vikey key
            </button>
            <VikeyLink />
          </span>
        </div>
      ) : null}

      <div className="hd-stage">
        {session.advanced ? (
          <div className="hd-stage-card hd-glass">
            <div className="hd-shell">
              <div className="hd-pane" data-active={mobilePane === "scope"}>
                <ScopePanel
                  program={session.program}
                  onChange={(program) => patchSession((current) => ({ ...current, program }))}
                  onStartLab={startPracticeLab}
                />
              </div>
              <div className="hd-pane" data-active={mobilePane === "chat"}>
                <ChatPanel
                  messages={session.messages}
                  draft={draft}
                  timeline={session.timeline}
                  busy={busy}
                  hasKey={live}
                  practiceLab={session.program.isPracticeLab}
                  composer={composer}
                  onComposer={setComposer}
                  onSend={() => void send()}
                  onStartLab={startPracticeLab}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onSuggestion={(value) => void send(value)}
                />
              </div>
              <div className="hd-pane" data-active={mobilePane === "evidence"}>
                <EvidencePanel
                  session={session}
                  onExport={() => void copyReport()}
                  onDraftReport={draftReport}
                />
              </div>
            </div>
            <div className="hd-panel-body" style={{ borderTop: "1px solid var(--border)", maxHeight: 180 }}>
              <div className="hd-kicker">Suggested</div>
              <div className="hd-chips" style={{ marginTop: 8 }}>
                {suggestedActions(session).map((item) => (
                  <button key={item} className="hd-chip" type="button" onClick={() => void send(item)}>
                    {item}
                  </button>
                ))}
              </div>
              <p className="hd-help" style={{ marginTop: 8 }}>
                Privacy mode keeps keys, tokens, and hunt notes in this browser. Collaboration is a local
                stub: copy the hunt JSON if you need to share a draft with a teammate.
              </p>
              <button
                className="hd-btn"
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(JSON.stringify(session, null, 2));
                  toast.success("Hunt JSON copied.");
                }}
              >
                Copy hunt JSON
              </button>
            </div>
          </div>
        ) : (
          <div className="hd-stage-card hd-glass">
            <header className="hd-panel-head">
              <span className="hd-kicker">{session.program.name || "No program selected"}</span>
              <span className="hd-badge">{live ? "Live model" : "Sample data"}</span>
            </header>
            <AnimatePresence mode="wait">
              <motion.div
                key={session.step}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}
              >
                {session.step === "program" ? (
                  <ProgramStep
                    session={session}
                    hasKey={live}
                    lookupInput={lookupInput}
                    tokenInput={tokenInput}
                    lookupBusy={lookupBusy}
                    lookupError={lookupError}
                    discoverOpen={discoverOpen}
                    discoverBusy={discoverBusy}
                    discoverResult={discoverResult}
                    command={command}
                    briefDraft={briefDraft}
                    onBriefDraft={setBriefDraft}
                    onBuildBrief={() => void buildBrief()}
                    onWatch={watchCurrent}
                    onLookupInput={setLookupInput}
                    onTokenInput={setTokenInput}
                    onCommand={setCommand}
                    onCommandSubmit={submitCommand}
                    onFreshBug={() => void freshBug()}
                    onDiscover={() => void openDiscover()}
                    onPickProgram={(program) => void pickDiscovered(program)}
                    onCloseDiscover={() => setDiscoverOpen(false)}
                    onStartLab={startPracticeLab}
                    onOpenSettings={() => setSettingsOpen(true)}
                    onOpenAdvanced={() => patchSession((current) => ({ ...current, advanced: true }))}
                  />
                ) : null}
                {session.step === "scan" ? (
                  <ScanStep
                    session={session}
                    busy={busy}
                    progress={scanProgress}
                    openApiDraft={openApiDraft}
                    onOpenApiDraft={setOpenApiDraft}
                    onImportOpenApi={() => {
                      const endpoints = parseOpenApi(openApiDraft);
                      patchSession((current) => ({ ...current, openApiEndpoints: endpoints }));
                      toast.success(`${endpoints.length} paths imported.`);
                    }}
                    onAuthorize={(accepted) =>
                      patchSession((current) => ({
                        ...current,
                        authorization: accepted
                          ? {
                              accepted: true,
                              at: Date.now(),
                              programId: current.record?.id ?? "manual",
                            }
                          : null,
                      }))
                    }
                    onMode={(scanMode) => patchSession((current) => ({ ...current, scanMode }))}
                    onRate={(scanRateMs) => patchSession((current) => ({ ...current, scanRateMs }))}
                    onScan={() => void runScan()}
                    onStop={panicStop}
                    command={command}
                    onCommand={setCommand}
                    onCommandSubmit={submitCommand}
                    onBack={() => go("program")}
                    onContinue={() => go("findings")}
                  />
                ) : null}
                {session.step === "findings" ? (
                  <FindingsStep
                    session={session}
                    explain={explain}
                    onSelect={(id) => patchSession((current) => ({ ...current, selectedFindingId: id }))}
                    onExplain={() => {
                      const finding =
                        session.findings.find((item) => item.id === session.selectedFindingId) ??
                        session.findings[0];
                      setExplain(
                        finding
                          ? `${finding.title}. ${finding.layman || finding.summary} Business impact: ${
                              finding.businessImpact || finding.impact
                            }`
                          : "Record a finding first.",
                      );
                    }}
                    onAddManual={() => {
                      const finding = humanizeFinding(
                        {
                          id: createId("finding"),
                          title: "Manual finding",
                          severity: "medium",
                          summary: "",
                          steps: "1. Describe the request.\n2. Describe the response.\n3. Note the impact.",
                          impact: "",
                          remediation: "",
                          createdAt: Date.now(),
                          bugType: "other",
                        },
                        session,
                      );
                      patchSession((current) => ({
                        ...current,
                        findings: [...current.findings, finding],
                        selectedFindingId: finding.id,
                      }));
                    }}
                    onReplay={() => {
                      const finding =
                        session.findings.find((item) => item.id === session.selectedFindingId) ?? session.findings[0];
                      if (!finding) return;
                      const replay = replayInSandbox(finding);
                      patchSession((current) => ({
                        ...current,
                        sandboxNote: `${replay.title}\n${replay.note}\n\n${replay.request}\n\n${replay.response}`,
                      }));
                      toast.success("Replayed in Practice Lab. The real target was not contacted.");
                    }}
                    onProof={() => {
                      downloadProofPackage(sessionRef.current);
                      toast.success("Proof ZIP downloaded.");
                    }}
                    pluginDraft={pluginDraft}
                    onPluginDraft={setPluginDraft}
                    onRunPlugins={() => {
                      const extra = pluginDraft.trim() ? parsePluginPack(pluginDraft) : null;
                      const notes = runPlugins(sessionRef.current, extra ? [extra] : []);
                      patchSession((current) => ({
                        ...current,
                        pluginNotes: notes.length ? notes : ["No plugin matched this hunt yet."],
                      }));
                    }}
                    onBack={() => go("scan")}
                    onContinue={draftReport}
                  />
                ) : null}
                {session.step === "report" ? (
                  <ReportStep
                    session={session}
                    copied={copied}
                    onVoice={(voice) =>
                      patchSession((current) => ({
                        ...current,
                        reportPrefs: { ...current.reportPrefs, voice },
                        reportMarkdown: sessionReportMarkdown({
                          ...current,
                          reportPrefs: { ...current.reportPrefs, voice },
                        }),
                      }))
                    }
                    onAi={(aiAssisted) =>
                      patchSession((current) => ({
                        ...current,
                        reportPrefs: { ...current.reportPrefs, aiAssisted },
                        reportMarkdown: sessionReportMarkdown({
                          ...current,
                          reportPrefs: { ...current.reportPrefs, aiAssisted },
                        }),
                      }))
                    }
                    onDraft={draftReport}
                    onCopy={() => void copyReport()}
                    onOpenSubmit={openSubmit}
                    onMarkSubmitted={() => {
                      const finding =
                        session.findings.find((item) => item.id === session.selectedFindingId) ??
                        session.findings[0];
                      if (!finding) return;
                      patchSession((current) => ({
                        ...current,
                        submissions: [
                          ...current.submissions,
                          {
                            id: createId("sub"),
                            findingId: finding.id,
                            title: finding.title,
                            status: "submitted",
                            updatedAt: Date.now(),
                          },
                        ],
                      }));
                      toast.success("Marked as submitted.");
                    }}
                    onProof={() => {
                      downloadProofPackage(sessionRef.current);
                      toast.success("Proof ZIP downloaded.");
                    }}
                    airgapPassword={airgapPassword}
                    onAirgapPassword={setAirgapPassword}
                    onAirgap={() => {
                      downloadAirgapPack(sessionRef.current, airgapPassword);
                      setAirgapPassword("");
                      toast.success("Air-gap pack downloaded.");
                    }}
                    onBack={() => go("findings")}
                  />
                ) : null}
              </motion.div>
            </AnimatePresence>
          </div>
        )}
      </div>

      {session.advanced ? (
        <nav className="hd-mobile-tabs hd-glass">
          {(["scope", "chat", "evidence"] as MobilePane[]).map((pane) => (
            <button
              key={pane}
              type="button"
              data-active={mobilePane === pane}
              onClick={() => setMobilePane(pane)}
            >
              {pane === "scope" ? "Scope" : pane === "chat" ? "Agent" : "Evidence"}
            </button>
          ))}
        </nav>
      ) : null}

      <SettingsDialog
        key={settingsOpen ? "open" : "closed"}
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={setSettings}
      />
      <CommandPalette open={paletteOpen} actions={actions} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
