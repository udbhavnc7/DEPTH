import {
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  BookOpen,
  CheckCircle2,
  GitCompareArrows,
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
          className="depth-press inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-4 text-sm font-semibold text-[var(--depth-ink)] hover:border-[var(--depth-line-strong)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to search</span>
        </button>

        <span
          data-testid="compare-profile-status"
          className="rounded-full border border-[var(--depth-line)] bg-[var(--depth-surface)] px-3 py-1 font-mono text-[0.7rem] font-semibold uppercase tracking-wider text-[var(--depth-secondary)]"
        >
          {profileName
            ? `${profileName} stays on ${activeMajor}`
            : `Active release stays on ${activeMajor ?? "16"}`}
        </span>
      </div>

      {/* Git-diff style comparison header */}
      <div className="depth-card depth-card-accent overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--depth-line)] bg-[var(--depth-pane-header)] px-4 py-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[0.72rem] font-semibold tracking-wider text-[var(--depth-source)] uppercase">
            <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Diff · PostgreSQL 16 ↔ 17</span>
          </span>
          <span className="font-mono text-[0.68rem] text-[var(--depth-muted)]">
            Two independent snapshot handles
          </span>
        </div>

        <div className="p-4">
          <h2 className="text-[1.25rem] leading-[1.65rem] font-semibold tracking-[-0.015em] text-[var(--depth-ink)]">
            {question}
          </h2>

          {verdict && (
            <div
              className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--depth-line)] pt-3"
              data-testid="compare-verdict"
            >
              <VerdictPill verdict={verdict} />
              {bothReady && (
                <div className="flex flex-wrap gap-2">
                  {onSaveBoth && (
                    <button
                      type="button"
                      onClick={() => onSaveBoth(left.results, right.results)}
                      className="depth-press inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)] hover:bg-[var(--depth-action-fill-hover)]"
                    >
                      <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                      <span>Save both</span>
                    </button>
                  )}
                  {onExportBoth && (
                    <button
                      type="button"
                      onClick={() => onExportBoth(left.results, right.results)}
                      className="depth-press inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface-elevated)] px-4 text-sm font-semibold text-[var(--depth-action)] hover:border-[var(--depth-action)]/60"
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
      </div>

      {/* Side-by-side Git diff panes */}
      <div data-testid="compare-columns" className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <CompareColumn side={left} prefix="---" onRetry={onRetrySide} onOpenHit={onOpenHit} />
        <CompareColumn side={right} prefix="+++" onRetry={onRetrySide} onOpenHit={onOpenHit} />
      </div>
    </section>
  );
}

function VerdictPill({ verdict }: { verdict: CompareVerdict }) {
  if (verdict.kind === "capability_changed") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--depth-review)]/50 bg-[var(--depth-review)]/15 px-3 py-1 font-mono text-xs font-semibold text-[var(--depth-review)]">
        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
        <span>{verdict.label}</span>
      </span>
    );
  }
  if (verdict.kind === "equivalent") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--depth-supported)]/50 bg-[var(--depth-supported)]/15 px-3 py-1 font-mono text-xs font-semibold text-[var(--depth-supported)]">
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
        <span>{verdict.label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--depth-source)]/50 bg-[var(--depth-source)]/15 px-3 py-1 font-mono text-xs font-semibold text-[var(--depth-source)]">
      <span>{verdict.label}</span>
    </span>
  );
}

function CompareColumn({
  side,
  prefix,
  onRetry,
  onOpenHit,
}: {
  side: CompareSideState;
  prefix: "---" | "+++";
  onRetry: (major: Major) => void;
  onOpenHit: (hit: Hit, results: Results, triggerEl: HTMLButtonElement) => void;
}) {
  const value = side.status === "ready" ? side.results.finding?.value : undefined;
  const headerBg =
    value === "supported"
      ? "var(--depth-diff-add-bg)"
      : value === "unsupported"
      ? "var(--depth-diff-rem-bg)"
      : "var(--depth-pane-header)";

  return (
    <article
      aria-label={`PostgreSQL ${side.major} comparison panel`}
      className="depth-card flex min-w-0 flex-col justify-between overflow-hidden"
    >
      <div>
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--depth-line)] px-4 py-2.5"
          style={{ backgroundColor: headerBg }}
        >
          <span className="font-mono text-[0.72rem] font-semibold tracking-wider text-[var(--depth-secondary)]">
            {prefix} POSTGRESQL / {side.major}
          </span>
          {side.status === "ready" && side.results.finding && (
            <FindingBadge finding={side.results.finding} />
          )}
        </div>

        <div className="p-4">
          {side.status === "loading" && (
            <div className="space-y-2.5" aria-busy="true">
              <p className="text-[0.875rem] text-[var(--depth-secondary)]">
                Searching PostgreSQL {side.major} manual...
              </p>
              <div className="depth-skeleton h-5 w-2/3 rounded-md" />
              <div className="depth-skeleton h-14 w-full rounded-lg" />
            </div>
          )}

          {side.status === "error" && (
            <div className="space-y-3">
              <p className="text-[0.9375rem] font-semibold text-[var(--depth-review)]">
                Lookup failed for PostgreSQL {side.major}
              </p>
              <p className="text-[0.8125rem] text-[var(--depth-secondary)]">{side.message}</p>
              <button
                type="button"
                onClick={() => onRetry(side.major)}
                className="depth-press inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface-elevated)] px-4 text-sm font-semibold text-[var(--depth-action)] hover:border-[var(--depth-action)]/60"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Retry PostgreSQL {side.major}</span>
              </button>
            </div>
          )}

          {side.status === "ready" && side.results.hits.length === 0 && (
            <p className="text-[0.9375rem] text-[var(--depth-secondary)]">
              No matching passage found in PostgreSQL {side.major}.
            </p>
          )}

          {side.status === "ready" && side.results.hits[0] && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold tracking-tight text-[var(--depth-ink)]">
                  {side.results.hits[0].heading}
                </h3>
                <span className="font-mono text-[0.65rem] text-[var(--depth-muted)]">
                  {side.results.scope.snapshot}
                </span>
              </div>
              <div className="rounded-lg border border-[var(--depth-line)] border-l-[3px] border-l-[var(--depth-source)] bg-[var(--depth-excerpt-bg)] p-3 font-mono text-[0.82rem] leading-[1.45rem] text-[var(--depth-ink)]">
                {side.results.hits[0].excerpt}
              </div>
            </div>
          )}
        </div>
      </div>

      {side.status === "ready" && side.results.hits[0] && (
        <div className="border-t border-[var(--depth-line)] bg-[var(--depth-pane-header)] px-4 py-2.5">
          <button
            type="button"
            onClick={(e) => onOpenHit(side.results.hits[0]!, side.results, e.currentTarget)}
            className="depth-press inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface-elevated)] px-4 text-sm font-semibold text-[var(--depth-action)] hover:border-[var(--depth-action)]/60"
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            <span>Open manual / {side.major}</span>
          </button>
        </div>
      )}
    </article>
  );
}
