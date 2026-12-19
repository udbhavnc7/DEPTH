import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  XCircle,
} from "lucide-react";
import type { ReviewHumanStatus, ReviewMachineLabel, ReviewRowRecord } from "../lib/deviceStore";

interface ReviewRowProps {
  row: ReviewRowRecord;
  busy: boolean;
  canRetry: boolean;
  onToggleHumanStatus: (decisionId: string, nextStatus: ReviewHumanStatus) => void;
  onRetryRow: (decisionId: string) => void;
}

function MachineLabelBadge({ label }: { label: ReviewMachineLabel }) {
  if (label === "matching") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[var(--depth-supported)]/50 bg-[var(--depth-supported)]/15 px-2.5 py-0.5 text-xs font-semibold text-[var(--depth-supported)]">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Matching</span>
      </span>
    );
  }
  if (label === "contradictory") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[var(--depth-review)]/50 bg-[var(--depth-review)]/15 px-2.5 py-0.5 text-xs font-semibold text-[var(--depth-review)]">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Contradictory</span>
      </span>
    );
  }
  if (label === "missing") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[var(--depth-review)]/50 bg-[var(--depth-review)]/15 px-2.5 py-0.5 text-xs font-semibold text-[var(--depth-review)]">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Missing evidence</span>
      </span>
    );
  }
  if (label === "failed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-red-400/50 bg-red-500/15 px-2.5 py-0.5 text-xs font-semibold text-red-300">
        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Lookup failed</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-[var(--depth-line)] px-2.5 py-0.5 text-xs font-medium text-[var(--depth-secondary)]">
      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Pending</span>
    </span>
  );
}

export function ReviewRow({
  row,
  busy,
  canRetry,
  onToggleHumanStatus,
  onRetryRow,
}: ReviewRowProps) {
  const isReviewed = row.human_status === "reviewed";

  return (
    <li
      data-testid={`review-row-${row.decision_id}`}
      className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <MachineLabelBadge label={row.machine_label} />
          <span
            className={`rounded-md border px-2 py-0.5 font-mono text-xs font-semibold ${
              isReviewed
                ? "border-[var(--depth-supported)]/40 text-[var(--depth-supported)]"
                : "border-[var(--depth-action)]/40 text-[var(--depth-action)]"
            }`}
          >
            Human: {isReviewed ? "Reviewed" : "Open"}
          </span>
        </div>

        <span className="font-mono text-xs text-[var(--depth-secondary)]">
          PG {row.prior_major} ({row.prior_snapshot})
        </span>
      </div>

      <div>
        <h4 className="text-base font-semibold text-[var(--depth-ink)]">{row.question}</h4>
        <p className="mt-1 text-xs text-[var(--depth-secondary)]">
          Prior: {row.prior_finding} ({row.prior_verdict})
        </p>
        {row.error_message && (
          <p className="mt-1.5 text-xs text-red-300">Error: {row.error_message}</p>
        )}
        {!row.error_message && row.new_finding && (
          <p className="mt-1.5 border-l-2 border-[var(--depth-source)] pl-2.5 text-sm text-[var(--depth-ink)]">
            {row.new_finding}
          </p>
        )}
        {row.new_source_url && (
          <p className="mt-1 break-all font-mono text-[0.75rem] text-[var(--depth-source)]">
            {row.new_source_url}
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onToggleHumanStatus(row.decision_id, isReviewed ? "open" : "reviewed")}
          className="inline-flex min-h-12 items-center rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-action)]"
        >
          {isReviewed ? "Reopen" : "Mark reviewed"}
        </button>

        {(row.machine_label === "failed" ||
          row.machine_label === "missing" ||
          row.machine_label === "pending") && (
          <button
            type="button"
            disabled={busy || !canRetry}
            onClick={() => onRetryRow(row.decision_id)}
            className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-medium text-[var(--depth-ink)] disabled:opacity-50"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Retry row</span>
          </button>
        )}
      </div>
    </li>
  );
}
