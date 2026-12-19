import { ArrowUpRight, Search, ShieldCheck, X } from "lucide-react";
import type { FormEvent } from "react";
import type { Major } from "../lib/protocol";

interface SearchComposerProps {
  query: string;
  onQueryChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  busy: boolean;
  effectiveMajor: Major | null;
}

const EXAMPLE_QUESTIONS = [
  "Can MERGE use RETURNING?",
  "Where is max_connections documented?",
];

export function SearchComposer({
  query,
  onQueryChange,
  onSubmit,
  onCancel,
  busy,
  effectiveMajor,
}: SearchComposerProps) {
  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };

  return (
    <form onSubmit={handleFormSubmit} role="search" className="space-y-3">
      <div>
        <label
          htmlFor="depth-question-input"
          className="sr-only"
        >
          Question or identifier
        </label>
        <div className="depth-composer-shell depth-card flex flex-col gap-2 p-2 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 px-2">
            <Search
              className="h-5 w-5 shrink-0 text-[var(--depth-source)]"
              aria-hidden="true"
            />
            <input
              id="depth-question-input"
              type="search"
              dir="auto"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={
                effectiveMajor
                  ? `Ask PostgreSQL ${effectiveMajor} manual...`
                  : "Select 16 or 17, then ask a question..."
              }
              maxLength={512}
              autoComplete="off"
              spellCheck={false}
              className="min-h-12 w-full bg-transparent text-[1.0625rem] leading-[1.625rem] text-[var(--depth-ink)] placeholder:text-[var(--depth-secondary)]/85 focus:outline-none"
            />
          </div>
          {busy ? (
            <button
              type="button"
              onClick={onCancel}
              className="depth-press inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-2 rounded-xl border border-[var(--depth-line-strong)] bg-[var(--depth-surface-elevated)] px-5 text-sm font-semibold text-[var(--depth-ink)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Cancel</span>
            </button>
          ) : (
            <button
              type="submit"
              className="depth-press inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--depth-action-fill)] px-5 text-sm font-semibold text-[var(--depth-action-ink)] hover:bg-[var(--depth-action-fill-hover)]"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>Search</span>
            </button>
          )}
        </div>
      </div>

      <p className="flex items-start gap-2 px-1 text-[0.75rem] leading-[1.125rem] text-[var(--depth-secondary)]">
        <ShieldCheck
          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--depth-supported)]"
          aria-hidden="true"
        />
        <span>
          Search sends your question and selected manual release. Never paste secrets or raw logs here — use Inspect error so only the selected error code leaves this device.
        </span>
      </p>

      <div className="flex flex-wrap gap-2" aria-label="Example questions">
        {EXAMPLE_QUESTIONS.map((sample) => (
          <button
            key={sample}
            type="button"
            onClick={() => onQueryChange(sample)}
            className="depth-press inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-3.5 text-left text-[0.8125rem] leading-[1.125rem] font-medium text-[var(--depth-secondary)] hover:border-[var(--depth-action)]/60 hover:text-[var(--depth-ink)]"
          >
            <span>{sample}</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--depth-action)]" aria-hidden="true" />
          </button>
        ))}
      </div>
    </form>
  );
}
