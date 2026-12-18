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
      className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Layers className="h-4 w-4 shrink-0 text-[var(--depth-source)]" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[0.8125rem] leading-[1.125rem] text-[var(--depth-secondary)]">
              {profileName ? profileName : "Quick start · No profile"}
            </p>
            <p className="text-lg font-semibold tracking-tight text-[var(--depth-ink)]">
              {effectiveMajor ? `PostgreSQL ${effectiveMajor}` : "Choose PostgreSQL release"}
            </p>
          </div>
          {temporaryOverride && (
            <span className="rounded-md border border-[var(--depth-review)] bg-[var(--depth-review)]/15 px-2 py-0.5 text-[0.75rem] font-medium text-[var(--depth-review)]">
              Once (profile stays {activeMajor})
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenScopeSheet}
          className="inline-flex min-h-12 min-w-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] px-3.5 text-sm font-medium text-[var(--depth-action)] hover:bg-[var(--depth-surface-elevated)]"
          aria-label="Switch release scope"
        >
          <span>Switch</span>
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Quick release selection">
        {(["16", "17"] as const).map((major) => {
          const selected = effectiveMajor === major;
          return (
            <button
              key={major}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelectMajor(major)}
              className={`min-h-12 flex-1 rounded-xl border px-4 text-sm font-semibold depth-transition ${
                selected
                  ? "border-[var(--depth-action-fill)] bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)]"
                  : "border-[var(--depth-line)] bg-transparent text-[var(--depth-ink)] hover:border-[var(--depth-action)]"
              }`}
            >
              PostgreSQL {major}
            </button>
          );
        })}
      </div>
    </section>
  );
}
