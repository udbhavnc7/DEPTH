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

  return (
    <div className="mt-3 border-t border-[var(--depth-line)] pt-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-12 items-center gap-1.5 rounded-xl px-2 text-[0.8125rem] font-medium text-[var(--depth-secondary)] hover:text-[var(--depth-ink)]"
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
          className="mt-2 space-y-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3 font-mono text-[0.8125rem]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[var(--depth-secondary)]">
              Method: <strong className="text-[var(--depth-ink)]">{method}</strong> · Rule:{" "}
              {trace.rule} (k={trace.k})
            </span>
            <span className="font-semibold text-[var(--depth-source)]">
              Total {total.toFixed(8)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[0.75rem]">
            <div className="rounded-lg border border-[var(--depth-line)] p-2">
              <p className="text-[var(--depth-secondary)]">Lexical rank</p>
              <p className="text-[var(--depth-ink)]">
                {trace.lexical_rank === null ? "—" : `#${trace.lexical_rank}`} (part{" "}
                {trace.lexical_part.toFixed(8)})
              </p>
            </div>
            <div className="rounded-lg border border-[var(--depth-line)] p-2">
              <p className="text-[var(--depth-secondary)]">Dense rank</p>
              <p className="text-[var(--depth-ink)]">
                {trace.dense_rank === null ? "—" : `#${trace.dense_rank}`} (part{" "}
                {trace.dense_part.toFixed(8)})
              </p>
            </div>
          </div>

          <p className="text-[0.75rem] text-[var(--depth-secondary)]">
            Timing (ms, stages overlap): lex={timing.lexical_ms ?? "—"} · dense=
            {timing.dense_ms ?? "—"} · fusion={timing.fusion_ms} · total={timing.retrieval_ms}
          </p>
        </div>
      )}
    </div>
  );
}
