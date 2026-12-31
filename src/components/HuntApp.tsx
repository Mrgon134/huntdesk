"use client";

import { Menu, Moon, Sun } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Toaster, toast } from "sonner";
import { runLiveTurn } from "@/lib/agent-loop";
import { isFreshDiscoverCommand } from "@/lib/commands";
import { runDemoTurn } from "@/lib/demo-agent";
import { createId } from "@/lib/ids";
import { isAffirmative, isNegative, looksLikeProgramPaste, parseProgramPaste } from "@/lib/intake";
import { PRODUCT_NAME } from "@/lib/product";
import { emptyHuntSession, practiceLabSession } from "@/lib/practice-lab";
import { hasUsableKey } from "@/lib/providers";
import { humanizeFinding, sessionReportMarkdown } from "@/lib/report";
import { runScopedScan, type ScanProgress } from "@/lib/scanner";
import {
  loadHuntSession,
  loadSettings,
  loadTheme,
  loadTregKey,
  saveHuntSession,
  saveSettings,
  saveTheme,
} from "@/lib/storage";
import type {
  ChatMessage,
  DiscoverResult,
  FreshProgram,
  HuntSession,
  LookupResult,
  ProviderSettings,
  ThemePreference,
} from "@/lib/types";
import { ChatPanel } from "./ChatPanel";
import { CommandPalette } from "./CommandPalette";
import { EvidencePanel } from "./EvidencePanel";
import { Mark } from "./Mark";
import { applyLookup } from "./ProgramStep";
import { ScopePanel } from "./ScopePanel";
import { SettingsDialog } from "./SettingsDialog";

function resolveTheme(preference: ThemePreference): "light" | "dark" {
  if (preference === "light" || preference === "dark") return preference;
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function assistantMessage(content: string, card?: ChatMessage["card"]): ChatMessage {
  return { id: createId("msg"), role: "assistant", content, createdAt: Date.now(), card };
}

function userMessage(content: string): ChatMessage {
  return { id: createId("msg"), role: "user", content, createdAt: Date.now() };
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
  const resolvedTheme = resolveTheme(theme);
  const live = hasUsableKey(settings) && Boolean(settings.model);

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
    (programName: string) => {
      setPendingAuth(true);
      append([
        assistantMessage(
          `I filled scope for ${programName} internally. Are you authorized to test this program? Reply yes to start the scan, or no to stop.`,
          { type: "auth", programName },
        ),
      ]);
    },
    [append],
  );

  const runScan = useCallback(async () => {
    if (!sessionRef.current.authorization?.accepted && !sessionRef.current.program.isPracticeLab) {
      toast.error("Confirm authorization before scanning.");
      return;
    }
    scanAbortRef.current?.abort();
    scanAbortRef.current = new AbortController();
    const signal = scanAbortRef.current.signal;
    setBusy(true);
    setScanProgress({ current: 0, total: 1, label: "Starting scan" });
    append([
      assistantMessage(
        `Scanning the derived surface for ${sessionRef.current.program.name || "this program"}. I will stay inside the hosts I extracted.`,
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
            findings: (stream.findings ?? current.findings).map((finding) => humanizeFinding(finding, current)),
          }));
        },
        signal,
      );
      if (signal.aborted) return;
      const findings = (patch.findings ?? sessionRef.current.findings).map((finding) =>
        humanizeFinding(finding, sessionRef.current),
      );
      patchSession((current) => ({
        ...current,
        ...patch,
        findings,
        step: "findings",
      }));
      const findingCards = findings.slice(0, 8).map((finding) =>
        assistantMessage(`${finding.severity.toUpperCase()}: ${finding.title}`, {
          type: "finding",
          findingId: finding.id,
        }),
      );
      const reportSession = { ...sessionRef.current, findings };
      const markdown = sessionReportMarkdown(reportSession);
      const submitHref = reportSession.record?.submitUrl;
      const submitLabel = submitHref?.startsWith("mailto:") ? "Email the report" : "Open submit page";
      append([
        assistantMessage(
          findings.length
            ? `Scan finished. I found ${findings.length} item${findings.length === 1 ? "" : "s"} to review.`
            : "Scan finished. No findings were recorded from the safe checks.",
        ),
        ...findingCards,
        ...(markdown
          ? [
              assistantMessage("Here is a humanized report draft. Copy it, or open the submit contact.", {
                type: "report",
                markdown,
                submitHref,
                submitLabel,
              }),
            ]
          : []),
      ]);
    } catch (error) {
      if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        append([assistantMessage("Scan stopped.")]);
        return;
      }
      append([assistantMessage(error instanceof Error ? error.message : "Scan failed.")]);
    } finally {
      setBusy(false);
      setScanProgress(null);
    }
  }, [append, patchSession]);

  const confirmAuthorization = useCallback(() => {
    setPendingAuth(false);
    patchSession((current) => ({
      ...current,
      authorization: {
        accepted: true,
        at: Date.now(),
        programId: current.record?.id ?? "manual",
      },
    }));
    append([assistantMessage("Authorization saved. Starting the comprehensive scan.")]);
    void runScan();
  }, [append, patchSession, runScan]);

  const declineAuthorization = useCallback(() => {
    setPendingAuth(false);
    append([assistantMessage("Okay. I will not scan until you confirm you are authorized.")]);
  }, [append]);

  const applyLookupToSession = useCallback(
    (result: LookupResult, parsedName?: string) => {
      if (!result.ok || !result.scope) return false;
      patchSession((current) => {
        const next = applyLookup(current, result);
        next.reconNotes = result.passiveNotes ?? [];
        if (parsedName) {
          next.program = { ...next.program, name: parsedName };
          if (next.record) next.record = { ...next.record, name: parsedName };
        }
        return next;
      });
      return true;
    },
    [patchSession],
  );

  const lookupTarget = useCallback(
    async (url: string) => {
      const response = await fetch("/api/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, tregKey: loadTregKey().trim() || undefined }),
      });
      return (await response.json()) as LookupResult;
    },
    [],
  );

  const intakeProgram = useCallback(
    async (text: string) => {
      const parsed = parseProgramPaste(text);
      setBusy(true);
      setDraft("Reading that program and filling scope…");
      try {
        const target = parsed.link || parsed.domain;
        if (!target) {
          append([
            assistantMessage(
              "I could not find a program link or domain in that paste. Add the program URL or site, then send it again.",
            ),
          ]);
          return;
        }
        const result = await lookupTarget(target);
        const ok = applyLookupToSession(result, parsed.name);
        if (!ok) {
          append([
            assistantMessage(
              result.error ||
                "I could not derive hosts from that program yet. Paste the program URL again, or try Practice Lab.",
            ),
          ]);
          return;
        }
        patchSession((current) => ({
          ...current,
          program: {
            ...current.program,
            name: parsed.name || current.program.name,
            outOfScope: [current.program.outOfScope, ...parsed.outOfScopeHints].filter(Boolean).join("\n"),
          },
          record: current.record
            ? {
                ...current.record,
                name: parsed.name || current.record.name,
                url: parsed.link || current.record.url,
                submitUrl: parsed.submitUrl || current.record.submitUrl,
                bounty:
                  parsed.bountyMin != null || parsed.bountyMax != null
                    ? { min: parsed.bountyMin, max: parsed.bountyMax, currency: parsed.currency }
                    : current.record.bounty,
                rules: parsed.raw.slice(0, 4000),
              }
            : current.record,
          reconNotes: [
            ...(current.reconNotes ?? []),
            ...(parsed.scopeHints.length ? [`Pasted scope hints: ${parsed.scopeHints.join(", ")}`] : []),
          ],
          authorization: null,
        }));
        const hosts = sessionRef.current.program.inScope
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
          .slice(0, 8);
        append([
          assistantMessage(
            [
              `I read ${parsed.name}.`,
              parsed.bountySummary ? `Bounty: ${parsed.bountySummary}` : "",
              parsed.scopeHints.length ? `Scope hints: ${parsed.scopeHints.join(", ")}` : "",
              parsed.submitEmail ? `Submit: ${parsed.submitEmail}` : "",
              parsed.link ? `Link: ${parsed.link}` : "",
              hosts.length ? `Derived hosts: ${hosts.join(", ")}` : "",
            ]
              .filter(Boolean)
              .join("\n"),
            {
              type: "intake",
              name: parsed.name,
              bounty: parsed.bountySummary,
              scope: parsed.scopeHints.length ? parsed.scopeHints : hosts,
              submit: parsed.submitEmail || parsed.submitUrl,
              link: parsed.link,
            },
          ),
        ]);
        askAuthorization(parsed.name);
      } catch {
        append([assistantMessage("I could not read that program. Paste the link again.")]);
      } finally {
        setBusy(false);
        setDraft("");
      }
    },
    [append, applyLookupToSession, askAuthorization, lookupTarget, patchSession],
  );

  const openDiscover = useCallback(async () => {
    setBusy(true);
    setDraft("Listing fresh public programs…");
    patchSession((current) => ({ ...current, advanced: false }));
    try {
      const response = await fetch("/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tregReady: loadTregKey().trim().length > 8 }),
      });
      const result = (await response.json()) as DiscoverResult;
      if (!result.ok || result.programs.length === 0) {
        append([
          assistantMessage(result.error || "I could not load public program lists right now. Paste a program post instead."),
        ]);
        return;
      }
      append([
        assistantMessage(
          "Here are fresh public programs. Pick one card. I will fill scope, then ask if you are authorized before scanning.",
          { type: "programs", programs: result.programs.slice(0, 8) },
        ),
      ]);
    } catch {
      append([assistantMessage("Could not load public program lists.")]);
    } finally {
      setBusy(false);
      setDraft("");
    }
  }, [append, patchSession]);

  const pickDiscovered = useCallback(
    async (program: FreshProgram) => {
      append([userMessage(program.url), assistantMessage(`Opening ${program.name} and filling scope.`)]);
      await intakeProgram(`${program.name}\nLink: ${program.url}`);
    },
    [append, intakeProgram],
  );

  const startPracticeLab = useCallback(() => {
    const lab = practiceLabSession();
    replaceSession({
      ...lab,
      messages: [
        assistantMessage(
          "Practice Lab is ready. Northwind Notes is a fictional target. Nothing leaves this browser.",
        ),
      ],
    });
    setPendingAuth(true);
    patchSession((current) => ({
      ...current,
      messages: [
        ...current.messages,
        assistantMessage("Are you authorized to test this Practice Lab target? Reply yes to start the scan.", {
          type: "auth",
          programName: "Practice Lab",
        }),
      ],
    }));
  }, [patchSession, replaceSession]);

  const copyReport = useCallback(async () => {
    const markdown = sessionRef.current.reportMarkdown || sessionReportMarkdown(sessionRef.current);
    if (!markdown) return;
    await navigator.clipboard.writeText(markdown);
    toast.success("Report copied.");
  }, []);

  const openSubmit = useCallback(() => {
    const href = sessionRef.current.record?.submitUrl;
    if (!href) {
      toast.message("No submit contact yet. Copy the report and send it yourself.");
      return;
    }
    window.open(href, "_blank", "noopener");
  }, []);

  const send = useCallback(
    async (text?: string) => {
      const content = (text ?? composer).trim();
      if (!content) return;
      const lower = content.toLowerCase();
      if (lower === "stop" || lower === "panic" || lower === "berhenti") {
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
      setBusy(true);
      append([userMessage(content)]);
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
        append([
          assistantMessage(error instanceof Error ? error.message : "The model could not finish that turn. Try again."),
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
      settings,
      startPracticeLab,
    ],
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
      if (event.key === "Escape") {
        setPaletteOpen(false);
        setSettingsOpen(false);
        setDrawerOpen(false);
        setMoreOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const actions = useMemo(
    () => [
      { id: "fresh", label: "Scan fresh", run: () => void send("scan fresh") },
      { id: "lab", label: "Practice Lab", run: () => startPracticeLab() },
      { id: "settings", label: "Open provider settings", run: () => setSettingsOpen(true) },
      {
        id: "advanced",
        label: session.advanced ? "Back to chat" : "Open buried Advanced desk",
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

  const hasDrawerContent = session.evidence.length > 0 || session.findings.length > 0 || Boolean(session.reportMarkdown);
  const progressLabel = scanProgress
    ? `${scanProgress.current}/${scanProgress.total} ${scanProgress.label}`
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
        </div>
      </header>

      {moreOpen ? (
        <aside className="hd-menu hd-glass" aria-label="HuntDesk menu">
          <p className="hd-kicker">Open when you need it</p>
          <Link href="/docs" onClick={() => setMoreOpen(false)}>Docs</Link>
          <Link href="/how-it-works" onClick={() => setMoreOpen(false)}>How it works</Link>
          <button type="button" onClick={() => { setSettingsOpen(true); setMoreOpen(false); }}>Settings, keys, and Treg</button>
          <button type="button" onClick={() => { startPracticeLab(); setMoreOpen(false); }}>Practice Lab</button>
          <button type="button" onClick={() => { void send("scan fresh"); setMoreOpen(false); }}>Scan fresh programs</button>
          <button type="button" onClick={() => { setDrawerOpen(true); setMoreOpen(false); }} disabled={!hasDrawerContent}>
            Findings, evidence, and report
          </button>
          <button
            type="button"
            onClick={() => {
              patchSession((current) => ({ ...current, advanced: !current.advanced }));
              setMoreOpen(false);
            }}
          >
            {session.advanced ? "Back to chat" : "Advanced scope desk"}
          </button>
          <button type="button" onClick={() => setPaletteOpen(true)}>Command bar</button>
          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          >
            {resolvedTheme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
            {resolvedTheme === "dark" ? "Light theme" : "Dark theme"}
          </button>
          <button
            type="button"
            onClick={() => {
              replaceSession(emptyHuntSession());
              setPendingAuth(false);
              setDrawerOpen(false);
              setMoreOpen(false);
            }}
          >
            New hunt
          </button>
        </aside>
      ) : null}

      {session.advanced ? (
        <div className="hd-banner hd-advanced-banner" style={{ margin: "10px 12px 0", borderRadius: 12 }}>
          <span>You are in the buried Advanced desk. Switch back to chat for the simple hunt.</span>
          <button
            className="hd-btn hd-btn-primary"
            type="button"
            onClick={() => patchSession((current) => ({ ...current, advanced: false }))}
          >
            Back to chat
          </button>
        </div>
      ) : null}

      <div className="hd-stage hd-chat-stage">
        {session.advanced ? (
          <div className="hd-stage-card hd-glass">
            <div className="hd-shell">
              <div className="hd-pane" data-active="true">
                <ScopePanel
                  program={session.program}
                  onChange={(program) => patchSession((current) => ({ ...current, program }))}
                  onStartLab={startPracticeLab}
                />
              </div>
              <div className="hd-pane" data-active="true">
                <ChatPanel
                  session={session}
                  draft={draft}
                  busy={busy}
                  composer={composer}
                  pendingAuth={pendingAuth}
                  progressLabel={progressLabel}
                  onComposer={setComposer}
                  onSend={() => void send()}
                  onPickProgram={(program) => void pickDiscovered(program)}
                  onConfirmAuth={confirmAuthorization}
                  onDeclineAuth={declineAuthorization}
                  onCopyReport={() => void copyReport()}
                  onOpenSubmit={openSubmit}
                />
              </div>
              <div className="hd-pane" data-active="true">
                <EvidencePanel
                  session={session}
                  onExport={() => void copyReport()}
                  onDraftReport={() => {
                    const markdown = sessionReportMarkdown(sessionRef.current);
                    patchSession((current) => ({ ...current, reportMarkdown: markdown }));
                  }}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="hd-chat-layout">
            <div className="hd-stage-card hd-glass hd-chat-column">
              <ChatPanel
                session={session}
                draft={draft}
                busy={busy}
                composer={composer}
                pendingAuth={pendingAuth}
                progressLabel={progressLabel}
                onComposer={setComposer}
                onSend={() => void send()}
                onPickProgram={(program) => void pickDiscovered(program)}
                onConfirmAuth={confirmAuthorization}
                onDeclineAuth={declineAuthorization}
                onCopyReport={() => void copyReport()}
                onOpenSubmit={openSubmit}
              />
            </div>
            {drawerOpen && hasDrawerContent ? (
              <aside className="hd-stage-card hd-glass hd-drawer">
                <EvidencePanel
                  session={session}
                  onExport={() => void copyReport()}
                  onDraftReport={() => {
                    const markdown = sessionReportMarkdown(sessionRef.current);
                    patchSession((current) => ({ ...current, reportMarkdown: markdown }));
                  }}
                />
              </aside>
            ) : null}
          </div>
        )}
      </div>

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
