"use client";

import { useMemo, useState } from "react";

export type PaletteAction = {
  id: string;
  label: string;
  run: () => void;
};

type Props = {
  open: boolean;
  actions: PaletteAction[];
  onClose: () => void;
};

export function CommandPalette({ open, actions, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^\//, "");
    if (!q) return actions;
    return actions.filter((action) => action.label.toLowerCase().includes(q) || action.id.includes(q));
  }, [actions, query]);

  if (!open) return null;

  return (
    <div className="hd-overlay" onClick={onClose} role="presentation">
      <div
        className="hd-palette hd-glass"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-label="Command palette"
      >
        <input
          autoFocus
          value={query}
          placeholder="Search commands or type /scan"
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") onClose();
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((value) => Math.min(value + 1, Math.max(filtered.length - 1, 0)));
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((value) => Math.max(value - 1, 0));
            }
            if (event.key === "Enter") {
              event.preventDefault();
              filtered[active]?.run();
              onClose();
            }
          }}
        />
        {filtered.map((action, index) => (
          <button
            key={action.id}
            className="hd-palette-item"
            type="button"
            data-active={index === active}
            onClick={() => {
              action.run();
              onClose();
            }}
          >
            {action.label}
          </button>
        ))}
      </div>
    </div>
  );
}
