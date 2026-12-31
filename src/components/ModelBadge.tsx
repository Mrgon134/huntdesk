"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { ModelMeta } from "@/lib/types";

export function CopyableModelId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);

  async function copy(event: React.MouseEvent) {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
      toast.success("Model ID copied");
      setTimeout(() => setCopied(false), 1400);
    } catch {
      toast.error("Could not copy model ID");
    }
  }

  return (
    <button
      type="button"
      className="hd-model-id-btn"
      onClick={copy}
      title={`Copy model ID: ${id}`}
    >
      <code>{id}</code>
      {copied ? <Check size={11} /> : <Copy size={11} />}
    </button>
  );
}

export function ModelFooter({
  model,
  isPracticeLab,
}: {
  model?: ModelMeta;
  isPracticeLab?: boolean;
}) {
  if (isPracticeLab) {
    return (
      <div className="hd-msg-model-footer">
        <span className="hd-type-badge" data-type="demo">
          Simulated Demo
        </span>
        <span>Practice Lab · no live network requests</span>
      </div>
    );
  }
  if (!model || !model.id) return null;

  return (
    <div className="hd-msg-model-footer">
      <span className="hd-model-footer-name">{model.name}</span>
      <span className="hd-model-footer-sep">·</span>
      <span>{model.provider}</span>
      {model.variant ? (
        <>
          <span className="hd-model-footer-sep">·</span>
          <span>{model.variant}</span>
        </>
      ) : null}
      <span className="hd-type-badge" data-type={model.type}>
        {model.typeLabel}
      </span>
      <CopyableModelId id={model.id} />
    </div>
  );
}
