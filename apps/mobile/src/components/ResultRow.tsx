import { AlertTriangle, BookOpen, Check, CheckCircle2, Copy, Info } from "lucide-react";
import { useState } from "react";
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
  const [copied, setCopied] = useState(false);
  const showFinding = finding && finding.evidence.includes(hit.chunk_id);
  const lines = hit.excerpt.split("\n");
  const shortSha = hit.chunk_sha256.slice(0, 8);

  const handleQuickCopy = async () => {
    try {
      await navigator.clipboard?.writeText(hit.excerpt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  return (
    <article className="depth-card depth-compare-enter overflow-hidden">
      {/* Repo-grade pane header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--depth-line)] bg-[var(--depth-pane-header)] px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="rounded-md border border-[var(--depth-source)]/40 bg-[var(--depth-source)]/12 px-2 py-0.5 font-mono text-[0.7rem] font-semibold tracking-wide text-[var(--depth-source)]">
            PostgreSQL {major}
          </span>
          <span className="font-mono text-[0.72rem] font-medium text-[var(--depth-secondary)]">
            Passage #{hit.rank}
          </span>
          <span className="hidden truncate font-mono text-[0.68rem] text-[var(--depth-muted)] sm:inline">
            {hit.chunk_id} · sha:{shortSha}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {showFinding && <FindingBadge finding={finding} />}
        </div>
      </div>

      <div className="p-4">
        <h2 className="break-words text-[1.25rem] leading-[1.65rem] font-semibold tracking-[-0.015em] text-[var(--depth-ink)]">
          {hit.heading}
        </h2>

        {/* Line-numbered source proof well with cyan margin rail */}
        <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--depth-line)] border-l-[3px] border-l-[var(--depth-source)] bg-[var(--depth-excerpt-bg)]">
          <div className="flex min-w-0 font-mono text-[0.84rem] leading-[1.48rem]">
            <div
              aria-hidden="true"
              className="hidden select-none border-r border-[var(--depth-line)] bg-[var(--depth-pane-header)]/65 px-2.5 py-3 text-right text-[0.72rem] text-[var(--depth-muted)] sm:block"
            >
              {lines.map((_, idx) => (
                <div key={idx}>{String(idx + 1).padStart(2, "0")}</div>
              ))}
            </div>
            <p
              dir="auto"
              className="min-w-0 flex-1 whitespace-pre-wrap break-words px-3.5 py-3 text-[var(--depth-ink)]"
            >
              {hit.excerpt}
            </p>
          </div>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={(e) => onOpenSource(hit, e.currentTarget)}
              className="depth-press inline-flex min-h-12 min-w-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface-elevated)] px-4 text-sm font-semibold text-[var(--depth-action)] hover:border-[var(--depth-action)]/70"
            >
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              <span>Read source</span>
            </button>

            <button
              type="button"
              onClick={() => void handleQuickCopy()}
              aria-label={`Copy passage ${hit.rank}`}
              className="depth-press inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] bg-transparent px-3 text-xs font-semibold text-[var(--depth-secondary)] hover:border-[var(--depth-line-strong)] hover:text-[var(--depth-ink)]"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[var(--depth-supported)]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>

          <span className="font-mono text-[0.7rem] text-[var(--depth-muted)]">
            Bytes {hit.start_byte}–{hit.end_byte}
          </span>
        </div>

        {hit.trace && method && timing && (
          <TraceRow trace={hit.trace} method={method} timing={timing} />
        )}
      </div>
    </article>
  );
}

export function FindingBadge({ finding }: { finding: Finding }) {
  if (finding.value === "supported") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--depth-supported)]/45 bg-[var(--depth-supported)]/14 px-2.5 py-0.5 font-mono text-[0.72rem] font-semibold text-[var(--depth-supported)]">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Supported</span>
      </span>
    );
  }
  if (finding.value === "unsupported") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--depth-review)]/45 bg-[var(--depth-review)]/14 px-2.5 py-0.5 font-mono text-[0.72rem] font-semibold text-[var(--depth-review)]">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Unsupported</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--depth-source)]/45 bg-[var(--depth-source)]/14 px-2.5 py-0.5 font-mono text-[0.72rem] font-semibold text-[var(--depth-source)]">
      <Info className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Defined</span>
    </span>
  );
}
