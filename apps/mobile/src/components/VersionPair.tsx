import {
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  BookOpen,
  CheckCircle2,
  RefreshCw,
  Share2,
} from "lucide-react";
import type { Hit, Major, Results } from "../lib/protocol";
import { FindingBadge } from "./ResultRow";

export type CompareSideState =
  | { status: "loading"; major: Major }
  | { status: "ready"; major: Major; results: Results }
  | { status: "error"; major: Major; message: string };

export type CompareVerdict =
  | { kind: "capability_changed"; label: string }
  | { kind: "wording_changed"; label: string }
  | { kind: "equivalent"; label: string }
  | { kind: "needs_review"; label: string }
  | { kind: "insufficient"; label: string };

export function computeCompareVerdict(
  left: CompareSideState,
  right: CompareSideState
): CompareVerdict | null {
  if (left.status !== "ready" || right.status !== "ready") {
    return null;
  }
  if (left.results.hits.length === 0 || right.results.hits.length === 0) {
    return { kind: "insufficient", label: "Insufficient evidence" };
  }

  const lf = left.results.finding;
  const rf = right.results.finding;
  if (lf && rf && lf.predicate === rf.predicate) {
    if (
      (lf.value === "supported" && rf.value === "unsupported") ||
      (lf.value === "unsupported" && rf.value === "supported")
    ) {
      return { kind: "capability_changed", label: "Capability changed" };
    }
    if (lf.value === rf.value) {
      const lText = left.results.hits[0]?.excerpt ?? "";
      const rText = right.results.hits[0]?.excerpt ?? "";
      if (lText === rText) {
        return { kind: "equivalent", label: "Equivalent evidence" };
      }
      return { kind: "wording_changed", label: "Wording changed" };
    }
  }

  return { kind: "needs_review", label: "Needs review" };
}

interface VersionPairProps {
  question: string;
  activeMajor: Major | null;
  profileName: string | null;
  left: CompareSideState;
  right: CompareSideState;
  onRetrySide: (major: Major) => void;
  onOpenHit: (hit: Hit, results: Results, triggerEl: HTMLButtonElement) => void;
  onSaveBoth?: (left: Results, right: Results) => void;
  onExportBoth?: (left: Results, right: Results) => void;
  onBack: () => void;
}

export function VersionPair({
  question,
  activeMajor,
  profileName,
  left,
  right,
  onRetrySide,
  onOpenHit,
  onSaveBoth,
  onExportBoth,
  onBack,
}: VersionPairProps) {
  const verdict = computeCompareVerdict(left, right);
  const bothReady =
    left.status === "ready" &&
    right.status === "ready" &&
    left.results.hits.length > 0 &&
    right.results.hits.length > 0;

  return (
    <section aria-label="Version comparison" className="depth-compare-enter space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-medium text-[var(--depth-ink)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to search</span>
        </button>

        <span
          data-testid="compare-profile-status"
          className="font-mono text-[0.75rem] uppercase tracking-wide text-[var(--depth-secondary)]"
        >
          {profileName
            ? `${profileName} stays on ${activeMajor}`
            : `Active release stays on ${activeMajor ?? "16"}`}
        </span>
      </div>

      <div className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <p className="text-[0.8125rem] text-[var(--depth-secondary)]">
          Comparing PostgreSQL 16 and 17
        </p>
        <h2 className="mt-1 text-[1.375rem] leading-[1.75rem] font-semibold text-[var(--depth-ink)]">
          {question}
        </h2>

        {verdict && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2" data-testid="compare-verdict">
            <VerdictPill verdict={verdict} />
            {bothReady && (
              <div className="flex flex-wrap gap-2">
                {onSaveBoth && (
                  <button
                    type="button"
                    onClick={() => onSaveBoth(left.results, right.results)}
                    className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)]"
                  >
                    <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                    <span>Save both</span>
                  </button>
                )}
                {onExportBoth && (
                  <button
                    type="button"
                    onClick={() => onExportBoth(left.results, right.results)}
                    className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-action)]"
                  >
                    <Share2 className="h-4 w-4" aria-hidden="true" />
                    <span>Export handoff</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <div data-testid="compare-columns" className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <CompareColumn side={left} onRetry={onRetrySide} onOpenHit={onOpenHit} />
        <CompareColumn side={right} onRetry={onRetrySide} onOpenHit={onOpenHit} />
      </div>
    </section>
  );
}

function VerdictPill({ verdict }: { verdict: CompareVerdict }) {
  if (verdict.kind === "capability_changed") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--depth-review)]/50 bg-[var(--depth-review)]/15 px-3 py-1 text-sm font-semibold text-[var(--depth-review)]">
        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
        <span>{verdict.label}</span>
      </span>
    );
  }
  if (verdict.kind === "equivalent") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--depth-supported)]/50 bg-[var(--depth-supported)]/15 px-3 py-1 text-sm font-semibold text-[var(--depth-supported)]">
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
        <span>{verdict.label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--depth-source)]/50 bg-[var(--depth-source)]/15 px-3 py-1 text-sm font-semibold text-[var(--depth-source)]">
      <span>{verdict.label}</span>
    </span>
  );
}

function CompareColumn({
  side,
  onRetry,
  onOpenHit,
}: {
  side: CompareSideState;
  onRetry: (major: Major) => void;
  onOpenHit: (hit: Hit, results: Results, triggerEl: HTMLButtonElement) => void;
}) {
  return (
    <article
      aria-label={`PostgreSQL ${side.major} comparison panel`}
      className="flex flex-col justify-between rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4"
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[0.8125rem] font-semibold text-[var(--depth-secondary)]">
            POSTGRESQL / {side.major}
          </span>
          {side.status === "ready" && side.results.finding && (
            <FindingBadge finding={side.results.finding} />
          )}
        </div>

        {side.status === "loading" && (
          <p className="mt-3 text-[0.9375rem] text-[var(--depth-secondary)]" aria-busy="true">
            Searching PostgreSQL {side.major} manual...
          </p>
        )}

        {side.status === "error" && (
          <div className="mt-3 space-y-3">
            <p className="text-[0.9375rem] font-medium text-[var(--depth-review)]">
              Lookup failed for PostgreSQL {side.major}
            </p>
            <p className="text-[0.8125rem] text-[var(--depth-secondary)]">{side.message}</p>
            <button
              type="button"
              onClick={() => onRetry(side.major)}
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-action)]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Retry PostgreSQL {side.major}</span>
            </button>
          </div>
        )}

        {side.status === "ready" && side.results.hits.length === 0 && (
          <p className="mt-3 text-[0.9375rem] text-[var(--depth-secondary)]">
            No matching passage found in PostgreSQL {side.major}.
          </p>
        )}

        {side.status === "ready" && side.results.hits[0] && (
          <div className="mt-3 space-y-2">
            <h3 className="text-lg font-semibold text-[var(--depth-ink)]">
              {side.results.hits[0].heading}
            </h3>
            <p className="border-l-2 border-[var(--depth-source)] pl-3 text-[0.9375rem] leading-[1.45rem] text-[var(--depth-ink)]">
              {side.results.hits[0].excerpt}
            </p>
          </div>
        )}
      </div>

      {side.status === "ready" && side.results.hits[0] && (
        <div className="mt-4">
          <button
            type="button"
            onClick={(e) => onOpenHit(side.results.hits[0]!, side.results, e.currentTarget)}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-action)]"
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            <span>Open manual / {side.major}</span>
          </button>
        </div>
      )}
    </article>
  );
}
