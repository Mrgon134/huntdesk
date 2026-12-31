"use client";

import { useMemo, useState } from "react";
import { fetchModels } from "@/lib/llm";
import { PROVIDER_PRESETS, presetFor } from "@/lib/providers";
import type { ProviderId, ProviderSettings } from "@/lib/types";

type Props = {
  open: boolean;
  settings: ProviderSettings;
  onClose: () => void;
  onSave: (settings: ProviderSettings) => void;
};

export function SettingsDialog({ open, settings, onClose, onSave }: Props) {
  const [draft, setDraft] = useState(settings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const showAdvanced = draft.customBaseUrl || draft.provider === "custom";
  const preset = useMemo(() => presetFor(draft.provider), [draft.provider]);

  if (!open) return null;

  function pickProvider(id: ProviderId) {
    const next = presetFor(id);
    setDraft((current) => ({
      ...current,
      provider: id,
      baseUrl: id === "custom" ? current.baseUrl : next.baseUrl,
      customBaseUrl: id === "custom" ? true : current.customBaseUrl,
      models: [],
      model: "",
    }));
    setError("");
    setStatus("");
  }

  async function saveAndLoad() {
    setBusy(true);
    setError("");
    setStatus("Checking the key…");
    try {
      const models = await fetchModels(draft);
      const next = {
        ...draft,
        models,
        model: models.includes(draft.model) ? draft.model : models[0] ?? "",
      };
      setDraft(next);
      onSave(next);
      setStatus(`${models.length} models loaded. Pick one, then close.`);
    } catch (err) {
      setStatus("");
      setError(err instanceof Error ? err.message : "Key salah atau saldo habis.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hd-overlay" onClick={onClose} role="presentation">
      <div
        className="hd-dialog"
        role="dialog"
        aria-labelledby="settings-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="hd-dialog-head">
          <h2 id="settings-title">Provider setup</h2>
          <button className="hd-btn hd-btn-ghost" type="button" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="hd-dialog-body">
          <p className="hd-help">
            Pick a provider, paste the key, save. Vikey only needs the key — the base URL
            is already filled. Keys stay in this browser and are never sent to HuntDesk
            servers.
          </p>

          <div className="hd-chips">
            {PROVIDER_PRESETS.map((item) => (
              <button
                key={item.id}
                className="hd-chip"
                type="button"
                data-active={draft.provider === item.id}
                onClick={() => pickProvider(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <p className="hd-help">{preset.hint}</p>

          <label className="hd-label">
            API key / Kunci API
            <input
              className="hd-input"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={draft.apiKey}
              placeholder="Paste key"
              onChange={(event) => setDraft({ ...draft, apiKey: event.target.value })}
            />
          </label>

          <label className="hd-label" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={showAdvanced}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  customBaseUrl: event.target.checked,
                  provider: event.target.checked && draft.provider !== "custom" ? draft.provider : draft.provider,
                })
              }
            />
            Advanced: custom base URL
          </label>

          {showAdvanced ? (
            <label className="hd-label">
              Base URL
              <input
                className="hd-input"
                value={draft.baseUrl}
                placeholder="https://api.vikey.ai/v1"
                onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value })}
              />
            </label>
          ) : (
            <p className="hd-help">
              Base URL: <span style={{ fontFamily: "var(--font-jetbrains), monospace" }}>{draft.baseUrl || "—"}</span>
            </p>
          )}

          {draft.models.length > 0 ? (
            <label className="hd-label">
              Model
              <select
                className="hd-select"
                value={draft.model}
                onChange={(event) => {
                  const next = { ...draft, model: event.target.value };
                  setDraft(next);
                  onSave(next);
                }}
              >
                {draft.models.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {error ? <p className="hd-error">{error}</p> : null}
          {status ? <p className="hd-help">{status}</p> : null}

          <div className="hd-chips">
            <button className="hd-btn hd-btn-primary" type="button" onClick={saveAndLoad} disabled={busy}>
              {busy ? "Loading models…" : "Save key and load models"}
            </button>
            <button
              className="hd-btn"
              type="button"
              onClick={() => {
                const cleared = { ...draft, apiKey: "", models: [], model: "" };
                setDraft(cleared);
                onSave(cleared);
                setStatus("Key removed from this device.");
              }}
            >
              Remove key
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
