import { AlertTriangle, Sparkles } from "lucide-react";
import type { Answer, Hit } from "../lib/protocol";

interface ExplanationPanelProps {
  answer: Answer | null;
  loading: boolean;
  onOpenCitation: (hit: Hit, triggerEl: HTMLButtonElement) => void;
}

export function ExplanationPanel({ answer, loading, onOpenCitation }: ExplanationPanelProps) {
  if (loading) {
    return (
      <section
        aria-busy="true"
        aria-label="Explanation loading"
        className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4 text-[0.9375rem] text-[var(--depth-secondary)]"
      >
        Verifying cited explanation against PostgreSQL passages...
      </section>
    );
  }

  if (!answer) {
    return null;
  }

  if (answer.status === "unavailable") {
    return (
      <section
        aria-label="Explanation unavailable"
        className="flex items-start gap-3 rounded-xl border border-[var(--depth-review)]/50 bg-[var(--depth-surface)] p-4"
      >
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--depth-review)]" aria-hidden="true" />
        <div>
          <p className="font-semibold text-[var(--depth-ink)]">Explanation unavailable</p>
          <p className="mt-1 text-[0.875rem] text-[var(--depth-secondary)]">
            Model generation did not complete. Verified manual passages below remain usable.
          </p>
        </div>
      </section>
    );
  }

  if (answer.status === "abstained") {
    return (
      <section
        aria-label="Explanation limitation"
        className="flex items-start gap-3 rounded-xl border border-[var(--depth-source)]/50 bg-[var(--depth-surface)] p-4"
      >
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--depth-source)]" aria-hidden="true" />
        <div>
          <p className="font-semibold text-[var(--depth-ink)]">Manual limitation</p>
          <p className="mt-1 text-[0.875rem] text-[var(--depth-secondary)]">
            The selected manual cannot establish server-specific runtime values or unverified claims. Check the passages below directly.
          </p>
        </div>
      </section>
    );
  }

  const hitById = new Map(answer.results.hits.map((h) => [h.chunk_id, h]));

  return (
    <section
      aria-label="Cited explanation"
      className="depth-card depth-card-accent depth-compare-enter space-y-3 border-[var(--depth-action)]/45 p-4"
    >
      <div className="flex items-center gap-2 text-[0.75rem] font-semibold uppercase tracking-wider text-[var(--depth-action)]">
        <Sparkles className="h-4 w-4" aria-hidden="true" />
        <span>Cited explanation · PostgreSQL {answer.results.scope.major}</span>
      </div>

      <ul className="space-y-2.5">
        {answer.claims.map((claim, idx) => (
          <li key={`${idx}-${claim.evidence.join("-")}`} className="text-[1.0625rem] leading-[1.625rem] text-[var(--depth-ink)]">
            <span>{claim.text}</span>
            <span className="ml-2 inline-flex flex-wrap gap-1.5 align-middle">
              {claim.evidence.map((chunkId) => {
                const hit = hitById.get(chunkId);
                if (!hit) return null;
                return (
                  <button
                    key={chunkId}
                    type="button"
                    onClick={(e) => onOpenCitation(hit, e.currentTarget)}
                    aria-label={`Open cited passage ${hit.rank}: ${hit.heading}`}
                    className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--depth-source)]/50 bg-[var(--depth-source)]/10 px-3 font-mono text-xs font-semibold text-[var(--depth-source)]"
                  >
                    [{hit.rank}]
                  </button>
                );
              })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
