import { useState, type RefObject } from "react";

/**
 * §17 round 30 — the wand beside a rename field: a name from the WHOLE session.
 *
 * onMouseDown + preventDefault, not onClick: both rename fields save on blur, so a click
 * that took focus would commit the half-typed name before the suggestion arrived. The
 * suggestion fills the field, selected; nothing is saved until the user confirms. A null
 * answer (no model, an empty session, a failed call) leaves the field as it was.
 */
export function WandButton({
  suggest,
  onFill,
  inputRef,
}: {
  suggest: () => Promise<string | null>;
  onFill: (name: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
}): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      title={busy ? "Suggesting a name…" : "Suggest a name"}
      aria-label="Suggest a name"
      disabled={busy}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (busy) return;
        setBusy(true);
        void suggest()
          .then((name) => {
            if (!name) return;
            onFill(name);
            requestAnimationFrame(() => inputRef.current?.select());
          })
          .catch(() => {})
          .finally(() => setBusy(false));
      }}
      onClick={(e) => e.stopPropagation()}
      className={`shrink-0 px-0.5 text-ink-soft hover:text-ink cursor-pointer disabled:cursor-default ${busy ? "motion-safe:animate-pulse" : ""}`}
    >
      <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M4 20 15 9" />
        <path d="M15 4v2M15 12v2M11 8h2M17 8h2" />
      </svg>
    </button>
  );
}
