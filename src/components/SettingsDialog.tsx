"use client";

import { useMemo, useState } from "react";
import { fetchModels } from "@/lib/llm";
import {
  PROVIDER_PRESETS,
  VIKEY_UNCENSORED_DEFAULT,
  VIKEY_UNCENSORED_MODELS,
  combinedModels,
  isUncensoredModel,
  presetFor,
} from "@/lib/providers";
import { loadTregKey, saveTregKey } from "@/lib/storage";
import type { ProviderId, ProviderSettings } from "@/lib/types";
import { VikeyLink } from "./VikeyLink";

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
  const [manualId, setManualId] = useState("");
  const [showVersions, setShowVersions] = useState(false);
  const [tregKey, setTregKey] = useState(loadTregKey);
  const [tregStatus, setTregStatus] = useState("");

  const showAdvanced = draft.customBaseUrl || draft.provider === "custom";
  const preset = useMemo(() => presetFor(draft.provider), [draft.provider]);
  const pickerModels = combinedModels(draft).filter((id) => !isUncensoredModel(id));
  const uncensored = draft.provider === "vikey" && isUncensoredModel(draft.model);

  if (!open) return null;

  function persist(next: ProviderSettings) {
    setDraft(next);
    onSave(next);
  }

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

  function pickNormal() {
    const fallback = pickerModels[0] ?? draft.models.find((id) => !isUncensoredModel(id)) ?? "";
    persist({ ...draft, model: fallback });
  }

  function pickUncensored(id = VIKEY_UNCENSORED_DEFAULT) {
    const manualModels = [...new Set([...(draft.manualModels ?? []), id])];
    persist({ ...draft, model: id, manualModels });
  }

  function addManualModel() {
    const id = manualId.trim();
    if (!id) return;
    const manualModels = [...new Set([...(draft.manualModels ?? []), id])];
    persist({ ...draft, manualModels, model: id });
    setManualId("");
    setStatus("Model added. You can close this window.");
  }

  async function saveAndLoad() {
    setBusy(true);
    setError("");
    setStatus("Checking the key…");
    try {
      const models = await fetchModels(draft);
      const keepUncensored = draft.provider === "vikey" && isUncensoredModel(draft.model);
      const nextModel = keepUncensored
        ? draft.model
        : models.includes(draft.model)
          ? draft.model
          : models[0] ?? draft.model;
      const next = { ...draft, models, model: nextModel };
      persist(next);
      setStatus(
        models.length
          ? "Key saved. Pick Normal or Uncensored, then close."
          : "Key saved. If the list is empty, use Uncensored or Advanced.",
      );
    } catch (err) {
      const next = { ...draft };
      persist(next);
      setStatus("Key saved on this device. You can still pick Uncensored.");
      setError(err instanceof Error ? err.message : "Key salah atau saldo habis.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hd-overlay" onClick={onClose} role="presentation">
      <div
        className="hd-dialog hd-glass"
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
          {draft.provider === "vikey" ? <VikeyLink /> : null}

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

          {draft.provider === "vikey" ? (
            <div className="hd-stack">
              <div className="hd-kicker">Gaya jawaban · Reply style</div>
              <div className="hd-segment" role="radiogroup" aria-label="Reply style">
                <button
                  className="hd-segment-btn"
                  type="button"
                  role="radio"
                  aria-checked={!uncensored}
                  data-active={!uncensored}
                  onClick={pickNormal}
                >
                  Normal
                </button>
                <button
                  className="hd-segment-btn"
                  type="button"
                  role="radio"
                  aria-checked={uncensored}
                  data-active={uncensored}
                  onClick={() => pickUncensored()}
                >
                  Uncensored
                </button>
              </div>
              <p className="hd-help">
                {uncensored
                  ? "Uncensored (jarang nolak / fewer refusals). HuntDesk sets the model for you."
                  : "Normal is the default. Uncensored (jarang nolak / fewer refusals) is optional."}
              </p>
              {uncensored ? (
                <div className="hd-stack">
                  <button className="hd-btn hd-btn-ghost" type="button" onClick={() => setShowVersions((value) => !value)}>
                    {showVersions ? "Hide versions" : "Choose version"}
                  </button>
                  {showVersions
                    ? VIKEY_UNCENSORED_MODELS.map((item) => (
                        <button
                          key={item.id}
                          className="hd-chip"
                          type="button"
                          data-active={draft.model === item.id}
                          onClick={() => pickUncensored(item.id)}
                        >
                          {item.label}
                        </button>
                      ))
                    : null}
                </div>
              ) : pickerModels.length > 0 ? (
                <label className="hd-label">
                  Model
                  <select
                    className="hd-select"
                    value={pickerModels.includes(draft.model) ? draft.model : pickerModels[0]}
                    onChange={(event) => persist({ ...draft, model: event.target.value })}
                  >
                    {pickerModels.map((model) => (
                      <option key={model} value={model}>
                        {model}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
          ) : pickerModels.length > 0 || draft.models.length > 0 ? (
            <label className="hd-label">
              Model
              <select
                className="hd-select"
                value={draft.model}
                onChange={(event) => persist({ ...draft, model: event.target.value })}
              >
                {combinedModels(draft).map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="hd-label" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={showAdvanced}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  customBaseUrl: event.target.checked,
                })
              }
            />
            Advanced: custom base URL and model id
          </label>

          {showAdvanced ? (
            <>
              <label className="hd-label">
                Base URL
                <input
                  className="hd-input"
                  value={draft.baseUrl}
                  placeholder="https://api.vikey.ai/v1"
                  onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value })}
                />
              </label>
              <label className="hd-label">
                Add model by ID
                <input
                  className="hd-input"
                  value={manualId}
                  placeholder="provider/model-id"
                  onChange={(event) => setManualId(event.target.value)}
                />
              </label>
              <button className="hd-btn" type="button" onClick={addManualModel}>
                Add model
              </button>
            </>
          ) : (
            <p className="hd-help">
              Base URL: <span style={{ fontFamily: "var(--font-jetbrains), monospace" }}>{draft.baseUrl || "—"}</span>
            </p>
          )}

          <div className="hd-stack">
            <div className="hd-kicker">Treg (OSINT recon) · optional</div>
            <p className="hd-help">
              Optional. Paste a Treg key if you want extra passive recon during Fresh bug. HuntDesk
              still works without it, using security.txt, DNS, and public host search. The key stays
              in this browser and is never logged. Get a key at{" "}
              <a href="https://treg.to" target="_blank" rel="noopener">
                treg.to
              </a>
              .
            </p>
            <label className="hd-label">
              Treg API key / Kunci Treg
              <input
                className="hd-input"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={tregKey}
                placeholder="Optional — leave blank to skip"
                onChange={(event) => setTregKey(event.target.value)}
              />
            </label>
            <div className="hd-chips">
              <button
                className="hd-btn"
                type="button"
                onClick={() => {
                  saveTregKey(tregKey);
                  setTregStatus(tregKey.trim() ? "Treg key saved on this device." : "Treg stays off.");
                }}
              >
                Save Treg key
              </button>
              <button
                className="hd-btn"
                type="button"
                onClick={() => {
                  setTregKey("");
                  saveTregKey("");
                  setTregStatus("Treg key removed from this device.");
                }}
              >
                Remove Treg key
              </button>
            </div>
            {tregStatus ? <p className="hd-help">{tregStatus}</p> : null}
          </div>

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
                const cleared = { ...draft, apiKey: "", models: [], manualModels: [], model: "" };
                persist(cleared);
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
