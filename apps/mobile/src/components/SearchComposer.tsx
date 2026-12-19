import { Search, X } from "lucide-react";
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
          className="block text-[0.8125rem] leading-[1.125rem] font-medium text-[var(--depth-secondary)]"
        >
          Question or identifier
        </label>
        <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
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
            className="min-h-12 w-full rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-4 py-3 text-[1.0625rem] leading-[1.625rem] text-[var(--depth-ink)] placeholder:text-[var(--depth-secondary)]"
          />
          {busy ? (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-5 text-sm font-semibold text-[var(--depth-ink)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Cancel</span>
            </button>
          ) : (
            <button
              type="submit"
              className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--depth-action-fill)] px-5 text-sm font-semibold text-[var(--depth-action-ink)]"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>Search</span>
            </button>
          )}
        </div>
      </div>

      <p className="text-[0.75rem] leading-[1.125rem] text-[var(--depth-secondary)]">
        Search sends your question and selected manual release. Never paste secrets or raw logs here — use Inspect error so only the selected error code leaves this device.
      </p>

      <div className="flex flex-wrap gap-2" aria-label="Example questions">
        {EXAMPLE_QUESTIONS.map((sample) => (
          <button
            key={sample}
            type="button"
            onClick={() => onQueryChange(sample)}
            className="min-h-12 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-3 text-left text-[0.8125rem] leading-[1.125rem] text-[var(--depth-secondary)] hover:border-[var(--depth-action)] hover:text-[var(--depth-ink)]"
          >
            {sample}
          </button>
        ))}
      </div>
    </form>
  );
}
