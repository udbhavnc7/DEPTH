import { ChevronDown, ChevronUp, Cpu } from "lucide-react";
import { useState } from "react";
import type { RetrievalMethod, Timing, Trace } from "../lib/protocol";

interface TraceRowProps {
  trace: Trace;
  method: RetrievalMethod;
  timing: Timing;
}

export function TraceRow({ trace, method, timing }: TraceRowProps) {
  const [open, setOpen] = useState(false);
  const total = trace.lexical_part + trace.dense_part;
  const maxRef = Math.max(total, 1 / (trace.k + 1));
  const lexPct = Math.min(100, (trace.lexical_part / maxRef) * 100);
  const densePct = Math.min(100, (trace.dense_part / maxRef) * 100);

  return (
    <div className="mt-3 border-t border-[var(--depth-line)] pt-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="depth-press inline-flex min-h-12 items-center gap-1.5 rounded-xl px-2.5 text-[0.8125rem] font-semibold text-[var(--depth-secondary)] hover:bg-[var(--depth-surface-elevated)] hover:text-[var(--depth-ink)]"
      >
        <Cpu className="h-4 w-4 text-[var(--depth-source)]" aria-hidden="true" />
        <span>Why this result</span>
        {open ? (
          <ChevronUp className="h-4 w-4" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div
          data-testid="trace-details"
          className="depth-compare-enter mt-2 space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-excerpt-bg)] p-3.5 font-mono text-[0.8125rem]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[var(--depth-secondary)]">
              Method: <strong className="text-[var(--depth-ink)]">{method}</strong> · Rule:{" "}
              {trace.rule} (k={trace.k})
            </span>
            <span className="rounded-md border border-[var(--depth-source)]/35 bg-[var(--depth-source)]/10 px-2 py-0.5 font-semibold text-[var(--depth-source)]">
              Total {total.toFixed(8)}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-[0.75rem]">
            <div className="space-y-1.5 rounded-lg border border-[var(--depth-line)] bg-[var(--depth-surface)] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--depth-secondary)]">Lexical rank</span>
                <span className="font-semibold text-[var(--depth-ink)]">
                  {trace.lexical_rank === null ? "—" : `#${trace.lexical_rank}`} (part{" "}
                  {trace.lexical_part.toFixed(8)})
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--depth-excerpt-bg)]">
                <div
                  className="depth-bar-fill h-full rounded-full bg-[var(--depth-action)]"
                  style={{ width: `${lexPct}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5 rounded-lg border border-[var(--depth-line)] bg-[var(--depth-surface)] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--depth-secondary)]">Dense rank</span>
                <span className="font-semibold text-[var(--depth-ink)]">
                  {trace.dense_rank === null ? "—" : `#${trace.dense_rank}`} (part{" "}
                  {trace.dense_part.toFixed(8)})
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--depth-excerpt-bg)]">
                <div
                  className="depth-bar-fill h-full rounded-full bg-[var(--depth-source)]"
                  style={{ width: `${densePct}%` }}
                />
              </div>
            </div>
          </div>

          <p className="text-[0.72rem] text-[var(--depth-secondary)]">
            Timing (ms, stages overlap): lex={timing.lexical_ms ?? "—"} · dense=
            {timing.dense_ms ?? "—"} · fusion={timing.fusion_ms} · total={timing.retrieval_ms}
          </p>
        </div>
      )}
    </div>
  );
}
