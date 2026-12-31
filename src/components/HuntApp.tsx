"use client";

import { Command, Moon, Settings, Sun } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { runLiveTurn } from "@/lib/agent-loop";
import { runDemoTurn, runGuidedPracticeDemo } from "@/lib/demo-agent";
import { createId } from "@/lib/ids";
import { PRODUCT_NAME } from "@/lib/product";
import { emptyHuntSession, practiceLabSession } from "@/lib/practice-lab";
import { hasUsableKey } from "@/lib/providers";
import { sessionReportMarkdown } from "@/lib/report";
import {
  loadHuntSession,
  loadSettings,
  loadTheme,
  saveHuntSession,
  saveSettings,
  saveTheme,
} from "@/lib/storage";
import type { HuntSession, ProviderSettings, ThemePreference } from "@/lib/types";
import { ChatPanel } from "./ChatPanel";
import { CommandPalette } from "./CommandPalette";
import { EvidencePanel } from "./EvidencePanel";
import { Mark } from "./Mark";
import { ScopePanel } from "./ScopePanel";
import { SettingsDialog } from "./SettingsDialog";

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
  const [mobilePane, setMobilePane] = useState<MobilePane>("chat");
  const sessionRef = useRef<HuntSession>(session);
  const abortRef = useRef<AbortController | null>(null);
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

  const live = hasUsableKey(settings) && Boolean(settings.model);

  const startPracticeLab = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setMobilePane("chat");
    const lab = practiceLabSession();
    replaceSession(lab);
    setDraft("");
    try {
      await runGuidedPracticeDemo({
        getSession: () => sessionRef.current,
        setSession: patchSession,
        setDraft,
      });
    } finally {
      setBusy(false);
    }
  }, [busy, patchSession, replaceSession]);

  const send = useCallback(
    async (text?: string) => {
      const content = (text ?? composer).trim();
      if (!content || busy) return;
      setComposer("");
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
            session: {
              ...sessionRef.current,
              messages: sessionRef.current.messages,
            },
            patch: patchSession,
            setDraft,
            signal: abortRef.current.signal,
          });
        } else {
          await runDemoTurn(content, {
            getSession: () => sessionRef.current,
            setSession: patchSession,
            setDraft,
          });
        }
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "The model could not finish that turn. Try again.";
        patchSession((current) => ({
          ...current,
          messages: [
            ...current.messages,
            {
              id: createId("msg"),
              role: "assistant",
              content: message,
              createdAt: Date.now(),
            },
          ],
        }));
        setDraft("");
      } finally {
        setBusy(false);
      }
    },
    [busy, composer, live, patchSession, settings],
  );

  const exportReport = useCallback(() => {
    const markdown = session.reportMarkdown || sessionReportMarkdown(session);
    if (!markdown) return;
    const blob = new Blob([markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(session.program.name || "huntdesk-report").replace(/\s+/g, "-").toLowerCase()}.md`;
    link.click();
    URL.revokeObjectURL(url);
  }, [session]);

  const draftReport = useCallback(() => {
    patchSession((current) => ({
      ...current,
      reportMarkdown: sessionReportMarkdown(current),
    }));
  }, [patchSession]);

  const actions = useMemo(
    () => [
      { id: "lab", label: "Start Practice Lab", run: () => void startPracticeLab() },
      { id: "settings", label: "Open provider settings", run: () => setSettingsOpen(true) },
      {
        id: "theme",
        label: resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme",
        run: () => setTheme(resolvedTheme === "dark" ? "light" : "dark"),
      },
      { id: "report", label: "Draft report", run: draftReport },
      { id: "export", label: "Export report markdown", run: exportReport },
      {
        id: "reset",
        label: "Clear current hunt",
        run: () => {
          replaceSession(emptyHuntSession());
          setDraft("");
        },
      },
    ],
    [draftReport, exportReport, replaceSession, resolvedTheme, startPracticeLab],
  );

  return (
    <div className="hd-app">
      <header className="hd-topbar">
        <div className="hd-brand">
          <Mark />
          {PRODUCT_NAME}
        </div>
        <div className="hd-top-center">
          <span className="hd-program-name">
            {session.program.name || "No program selected"}
          </span>
        </div>
        <div className="hd-top-actions">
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

      <div className="hd-shell">
        <div className="hd-pane" data-active={mobilePane === "scope"}>
          <ScopePanel
            program={session.program}
            onChange={(program) => patchSession((current) => ({ ...current, program }))}
            onStartLab={() => void startPracticeLab()}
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
            onStartLab={() => void startPracticeLab()}
            onOpenSettings={() => setSettingsOpen(true)}
            onSuggestion={(value) => void send(value)}
          />
        </div>
        <div className="hd-pane" data-active={mobilePane === "evidence"}>
          <EvidencePanel session={session} onExport={exportReport} onDraftReport={draftReport} />
        </div>
      </div>

      <nav className="hd-mobile-tabs">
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
