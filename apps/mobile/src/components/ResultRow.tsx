import { AlertTriangle, BookOpen, CheckCircle2, Info } from "lucide-react";
import type { Finding, Hit, Major, RetrievalMethod, Timing } from "../lib/protocol";
import { TraceRow } from "./TraceRow";

interface ResultRowProps {
  hit: Hit;
  major: Major;
  finding: Finding | null;
  method?: RetrievalMethod;
  timing?: Timing;
  onOpenSource: (hit: Hit, triggerEl: HTMLButtonElement) => void;
}

export function ResultRow({
  hit,
  major,
  finding,
  method,
  timing,
  onOpenSource,
}: ResultRowProps) {
  const showFinding = finding && finding.evidence.includes(hit.chunk_id);

  return (
    <article className="depth-card depth-compare-enter p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md border border-[var(--depth-source)]/40 bg-[var(--depth-source)]/12 px-2 py-0.5 font-mono text-[0.72rem] font-semibold tracking-wide text-[var(--depth-source)]">
            PostgreSQL {major}
          </span>
          <span className="font-mono text-[0.75rem] font-medium text-[var(--depth-secondary)]">
            Passage #{hit.rank}
          </span>
        </div>

        {showFinding && <FindingBadge finding={finding} />}
      </div>

      <h2 className="mt-3 break-words text-[1.375rem] leading-[1.75rem] font-semibold tracking-[-0.015em] text-[var(--depth-ink)]">
        {hit.heading}
      </h2>

      <div className="mt-3 rounded-xl border border-[var(--depth-line)] border-l-[3px] border-l-[var(--depth-source)] bg-[var(--depth-excerpt-bg)] px-3.5 py-3">
        <p
          dir="auto"
          className="break-words text-[0.9375rem] leading-[1.55rem] text-[var(--depth-ink)]"
        >
          {hit.excerpt}
        </p>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={(e) => onOpenSource(hit, e.currentTarget)}
          className="depth-press inline-flex min-h-12 min-w-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface-elevated)] px-4 text-sm font-semibold text-[var(--depth-action)] hover:border-[var(--depth-action)]/70"
        >
          <BookOpen className="h-4 w-4" aria-hidden="true" />
          <span>Read source</span>
        </button>

        <span className="font-mono text-[0.7rem] text-[var(--depth-secondary)]">
          Bytes {hit.start_byte}–{hit.end_byte}
        </span>
      </div>

      {hit.trace && method && timing && (
        <TraceRow trace={hit.trace} method={method} timing={timing} />
      )}
    </article>
  );
}

export function FindingBadge({ finding }: { finding: Finding }) {
  if (finding.value === "supported") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--depth-supported)]/45 bg-[var(--depth-supported)]/14 px-2.5 py-0.5 text-[0.75rem] font-semibold text-[var(--depth-supported)]">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Supported</span>
      </span>
    );
  }
  if (finding.value === "unsupported") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--depth-review)]/45 bg-[var(--depth-review)]/14 px-2.5 py-0.5 text-[0.75rem] font-semibold text-[var(--depth-review)]">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Unsupported</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--depth-source)]/45 bg-[var(--depth-source)]/14 px-2.5 py-0.5 text-[0.75rem] font-semibold text-[var(--depth-source)]">
      <Info className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Defined</span>
    </span>
  );
}
