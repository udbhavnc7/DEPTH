import { ChevronDown, Layers } from "lucide-react";
import type { Major } from "../lib/protocol";

interface ScopePillProps {
  profileName: string | null;
  activeMajor: Major | null;
  temporaryOverride: Major | null;
  onSelectMajor: (major: Major) => void;
  onOpenScopeSheet: () => void;
}

export function ScopePill({
  profileName,
  activeMajor,
  temporaryOverride,
  onSelectMajor,
  onOpenScopeSheet,
}: ScopePillProps) {
  const effectiveMajor = temporaryOverride ?? activeMajor;

  return (
    <section
      aria-label="Manual release scope"
      className="depth-card depth-card-accent p-3.5"
    >
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--depth-source)]/35 bg-[var(--depth-source)]/10">
            <Layers className="h-4 w-4 text-[var(--depth-source)]" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[0.7rem] font-medium uppercase tracking-wider text-[var(--depth-secondary)]">
              {profileName ? profileName : "Quick start"}
            </p>
            <p className="truncate text-[1.0625rem] font-semibold tracking-tight text-[var(--depth-ink)]">
              {effectiveMajor ? `PostgreSQL ${effectiveMajor}` : "Choose release"}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenScopeSheet}
          className="depth-press inline-flex min-h-12 shrink-0 items-center gap-1 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface-elevated)] px-3 text-sm font-semibold text-[var(--depth-action)] hover:border-[var(--depth-action)]/60"
          aria-label="Switch release scope"
        >
          <span>Switch</span>
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {temporaryOverride && (
        <p className="mt-2 inline-flex rounded-full border border-[var(--depth-review)]/60 bg-[var(--depth-review)]/15 px-2.5 py-0.5 text-[0.75rem] font-semibold text-[var(--depth-review)]">
          Once (profile stays {activeMajor})
        </p>
      )}

      {/* Tactile segmented release switcher (kokonutui smooth-tab aesthetic) */}
      <div
        className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-excerpt-bg)] p-1"
        role="group"
        aria-label="Quick release selection"
      >
        {(["16", "17"] as const).map((major) => {
          const selected = effectiveMajor === major;
          return (
            <button
              key={major}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelectMajor(major)}
              className={`depth-press inline-flex min-h-12 items-center justify-center gap-1.5 rounded-lg px-2 text-[0.8125rem] sm:text-sm font-semibold whitespace-nowrap ${
                selected
                  ? "bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)] shadow-sm"
                  : "text-[var(--depth-secondary)] hover:bg-[var(--depth-surface-elevated)] hover:text-[var(--depth-ink)]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  selected ? "bg-[#70e4f3]" : "bg-[var(--depth-line-strong)]"
                }`}
              />
              <span>PostgreSQL {major}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
