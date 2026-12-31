"use client";

import { useMemo, useState } from "react";
import { fetchModels } from "@/lib/llm";
import {
  PROVIDER_PRESETS,
  VIKEY_UNCENSORED_DEFAULT,
  VIKEY_UNCENSORED_MODELS,
  combinedModels,
  describeModel,
  isUncensoredModel,
  presetFor,
} from "@/lib/providers";
import { loadTregKey, saveTregKey } from "@/lib/storage";
import type { ProviderId, ProviderSettings } from "@/lib/types";
import { CopyableModelId } from "./ModelBadge";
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
  const [tregKey, setTregKey] = useState(loadTregKey);
  const [tregStatus, setTregStatus] = useState("");

  const showAdvanced = draft.customBaseUrl || draft.provider === "custom";
  const preset = useMemo(() => presetFor(draft.provider), [draft.provider]);
  const pickerModels = useMemo(
    () => combinedModels(draft).filter((id) => !isUncensoredModel(id)),
    [draft],
  );
  const uncensored = draft.provider === "vikey" && isUncensoredModel(draft.model);
  const activeDescriptor = useMemo(
    () => describeModel(draft.model, draft.provider),
    [draft.model, draft.provider],
  );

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
      model: id === "vikey" ? VIKEY_UNCENSORED_DEFAULT : "",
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
          : models[0] ?? (draft.provider === "vikey" ? VIKEY_UNCENSORED_DEFAULT : draft.model);
      const next = { ...draft, models, model: nextModel };
      persist(next);
      setStatus(
        models.length
          ? `Key saved (${models.length} normal models loaded). Pick Normal or Uncensored, then close.`
          : "Key saved. Pick an Uncensored model below or add a model ID under Advanced.",
      );
    } catch (err) {
      const fallbackModel = draft.model || (draft.provider === "vikey" ? VIKEY_UNCENSORED_DEFAULT : "");
      const next = { ...draft, model: fallbackModel };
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
          <h2 id="settings-title">Model &amp; Provider Setup</h2>
          <button className="hd-btn hd-btn-ghost" type="button" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="hd-dialog-body">
          <p className="hd-help">
            Paste your API key to run the live scan agent. Keys stay in this browser and are never stored on a server.
          </p>

          <div className="hd-provider-grid" role="radiogroup" aria-label="Provider">
            {PROVIDER_PRESETS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="hd-provider-card"
                data-active={draft.provider === item.id}
                onClick={() => pickProvider(item.id)}
              >
                <strong>{item.label}</strong>
                <span>{item.hint}</span>
              </button>
            ))}
          </div>

          {draft.provider === "vikey" ? <VikeyLink /> : null}

          <div className="hd-field">
            <label className="hd-label" htmlFor="api-key">
              {preset.label} API key
            </label>
            <input
              id="api-key"
              className="hd-input"
              type="password"
              autoComplete="off"
              placeholder={draft.provider === "vikey" ? "vk-..." : "Paste your API key"}
              value={draft.apiKey}
              onChange={(event) => setDraft({ ...draft, apiKey: event.target.value })}
            />
          </div>

          <div className="hd-dialog-actions">
            <button
              className="hd-btn hd-btn-primary"
              type="button"
              disabled={busy || !draft.apiKey.trim()}
              onClick={saveAndLoad}
            >
              {busy ? "Loading models…" : "Save key & load models"}
            </button>
          </div>

          {status ? <p className="hd-status-ok">{status}</p> : null}
          {error ? <p className="hd-status-err">{error}</p> : null}

          {draft.model ? (
            <div className="hd-active-model-card">
              <div className="hd-active-model-top">
                <span className="hd-kicker">Active model</span>
                <span className="hd-type-badge" data-type={activeDescriptor.type}>
                  {activeDescriptor.typeLabel}
                </span>
              </div>
              <div className="hd-active-model-name">
                <strong>{activeDescriptor.name}</strong>
                {activeDescriptor.variant ? (
                  <span className="hd-model-variant">{activeDescriptor.variant}</span>
                ) : null}
              </div>
              <div className="hd-active-model-meta">
                <span>Provider: {activeDescriptor.provider}</span>
                <CopyableModelId id={activeDescriptor.id} />
              </div>
            </div>
          ) : null}

          {draft.provider === "vikey" ? (
            <div className="hd-field">
              <span className="hd-label">Model mode</span>
              <div className="hd-mode-grid">
                <button
                  type="button"
                  className="hd-mode-card"
                  data-active={!uncensored}
                  onClick={pickNormal}
                >
                  <div className="hd-mode-card-head">
                    <strong>Normal</strong>
                    <span className="hd-type-badge" data-type="normal">
                      Normal
                    </span>
                  </div>
                  <span>Standard models from Vikey /v1/models</span>
                </button>
                <button
                  type="button"
                  className="hd-mode-card"
                  data-active={uncensored}
                  onClick={() => pickUncensored(isUncensoredModel(draft.model) ? draft.model : VIKEY_UNCENSORED_DEFAULT)}
                >
                  <div className="hd-mode-card-head">
                    <strong>Uncensored</strong>
                    <span className="hd-type-badge" data-type="uncensored">
                      Uncensored
                    </span>
                  </div>
                  <span>Fewer refusals for authorized security testing</span>
                </button>
              </div>

              {uncensored ? (
                <div className="hd-model-option-list" role="radiogroup" aria-label="Vikey uncensored models">
                  {VIKEY_UNCENSORED_MODELS.map((item) => {
                    const selected = draft.model === item.id;
                    return (
                      <div
                        key={item.id}
                        role="radio"
                        aria-checked={selected}
                        tabIndex={0}
                        className="hd-model-option"
                        data-active={selected}
                        onClick={() => pickUncensored(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            pickUncensored(item.id);
                          }
                        }}
                      >
                        <div className="hd-model-option-top">
                          <div>
                            <strong>{item.name}</strong>
                            {item.variant ? (
                              <span className="hd-model-variant"> · {item.variant}</span>
                            ) : null}
                          </div>
                          <div className="hd-model-badges">
                            <span className="hd-provider-pill">{item.provider}</span>
                            <span className="hd-type-badge" data-type="uncensored">
                              {item.typeLabel}
                            </span>
                          </div>
                        </div>
                        <div className="hd-model-option-bottom">
                          <CopyableModelId id={item.id} />
                          {item.recommended ? <span className="hd-rec-tag">Default</span> : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : pickerModels.length > 0 ? (
                <div className="hd-field" style={{ marginTop: 10 }}>
                  <label className="hd-label" htmlFor="vikey-normal-model">
                    Normal model ({pickerModels.length} available)
                  </label>
                  <select
                    id="vikey-normal-model"
                    className="hd-select"
                    value={draft.model}
                    onChange={(event) => persist({ ...draft, model: event.target.value })}
                  >
                    {pickerModels.map((id) => {
                      const desc = describeModel(id, draft.provider);
                      return (
                        <option key={id} value={id}>
                          {desc.displayTitle} ({desc.provider}) — {id}
                        </option>
                      );
                    })}
                  </select>
                </div>
              ) : (
                <p className="hd-help" style={{ marginTop: 8 }}>
                  Click <strong>Save key &amp; load models</strong> to fetch Normal models from <code>/v1/models</code>, or switch to <strong>Uncensored</strong> above.
                </p>
              )}
            </div>
          ) : pickerModels.length > 0 ? (
            <div className="hd-field">
              <label className="hd-label" htmlFor="provider-model">
                Model ({pickerModels.length} available)
              </label>
              <select
                id="provider-model"
                className="hd-select"
                value={draft.model}
                onChange={(event) => persist({ ...draft, model: event.target.value })}
              >
                {pickerModels.map((id) => {
                  const desc = describeModel(id, draft.provider);
                  return (
                    <option key={id} value={id}>
                      {desc.displayTitle} ({desc.provider}) — {id}
                    </option>
                  );
                })}
              </select>
            </div>
          ) : null}

          <details className="hd-details" open={showAdvanced}>
            <summary>Advanced (custom base URL or manual model ID)</summary>
            <div className="hd-stack" style={{ marginTop: 10 }}>
              <div className="hd-field">
                <label className="hd-label" htmlFor="base-url">
                  Base URL
                </label>
                <input
                  id="base-url"
                  className="hd-input"
                  value={draft.baseUrl}
                  placeholder="https://api.vikey.ai/v1"
                  onChange={(event) =>
                    setDraft({ ...draft, baseUrl: event.target.value, customBaseUrl: true })
                  }
                />
              </div>

              <div className="hd-field">
                <label className="hd-label" htmlFor="manual-model">
                  Add a model ID manually
                </label>
                <div className="hd-inline-row">
                  <input
                    id="manual-model"
                    className="hd-input"
                    value={manualId}
                    placeholder="provider/model-id"
                    onChange={(event) => setManualId(event.target.value)}
                  />
                  <button className="hd-btn" type="button" onClick={addManualModel}>
                    Add
                  </button>
                </div>
              </div>
            </div>
          </details>

          <details className="hd-details">
            <summary>Treg (optional OSINT recon)</summary>
            <div className="hd-stack" style={{ marginTop: 10 }}>
              <p className="hd-help">
                Optional. Leave blank and HuntDesk still runs public passive sources.
              </p>
              <div className="hd-inline-row">
                <input
                  className="hd-input"
                  type="password"
                  placeholder="Treg API key"
                  value={tregKey}
                  onChange={(event) => setTregKey(event.target.value)}
                />
                <button
                  className="hd-btn"
                  type="button"
                  onClick={() => {
                    saveTregKey(tregKey.trim());
                    setTregStatus(tregKey.trim() ? "Treg key saved on this device." : "Treg key cleared.");
                  }}
                >
                  Save
                </button>
              </div>
              {tregStatus ? <p className="hd-status-ok">{tregStatus}</p> : null}
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
