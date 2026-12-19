import { AlertCircle, CheckSquare, Play, Pause, RefreshCw, Share2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  classifyReviewResult,
  collectChangedDecisions,
  MAX_REVIEW_BATCH,
  type ChangedDecisionItem,
  type DeviceStoreClient,
  type ReviewHumanStatus,
  type ReviewRowRecord,
  type ReviewRunRecord,
  type SavedDecision,
} from "../lib/deviceStore";
import type { SearchAdapter } from "../lib/fixtureAdapter";
import type { Catalog, Major, Scope } from "../lib/protocol";
import { ReviewRow } from "./ReviewRow";

const MAX_CONCURRENCY = 2;

interface UpgradeWorkspaceProps {
  mode: "review" | "inbox";
  decisions: SavedDecision[];
  runs: ReviewRunRecord[];
  catalog: Catalog | null;
  adapter: SearchAdapter | null;
  deviceStore: DeviceStoreClient;
  scopeForMajor: (major: Major) => Scope;
  onRefresh: () => Promise<void>;
  onRefreshCatalog?: () => Promise<void>;
  onOpenHandoff: (markdown: string) => void;
  onStageFromInbox: () => void;
}

export function UpgradeWorkspace({
  mode,
  decisions,
  runs,
  catalog,
  adapter,
  deviceStore,
  scopeForMajor,
  onRefresh,
  onRefreshCatalog,
  onOpenHandoff,
  onStageFromInbox,
}: UpgradeWorkspaceProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [targetMajor, setTargetMajor] = useState<Major>("17");
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [queueRunning, setQueueRunning] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [refreshingInbox, setRefreshingInbox] = useState(false);

  const runGenRef = useRef(0);
  const controllersRef = useRef<Set<AbortController>>(new Set());

  useEffect(() => {
    if (!activeRunId && runs.length > 0) {
      setActiveRunId(runs[0]!.id);
    }
  }, [activeRunId, runs]);

  useEffect(() => {
    return () => {
      runGenRef.current += 1;
      for (const ctrl of controllersRef.current) {
        ctrl.abort();
      }
      controllersRef.current.clear();
    };
  }, []);

  const activeRun = useMemo(
    () => runs.find((r) => r.id === activeRunId) ?? null,
    [activeRunId, runs]
  );

  const summaryCounts = useMemo(() => {
    const rows: ReviewRowRecord[] = activeRun?.rows ?? [];
    const needReview = rows.filter(
      (r) => r.machine_label === "contradictory" || r.machine_label === "missing"
    ).length;
    const failed = rows.filter((r) => r.machine_label === "failed").length;
    const pending = rows.filter((r) => r.machine_label === "pending").length;
    return { needReview, failed, pending };
  }, [activeRun]);

  const changedItems: ChangedDecisionItem[] = useMemo(
    () => collectChangedDecisions(decisions, catalog),
    [catalog, decisions]
  );

  const targetScope = scopeForMajor(targetMajor);
  const isTargetRetired = useMemo(() => {
    const entry = catalog?.entries.find((e) => e.scope.snapshot === targetScope.snapshot);
    return entry?.state === "retired";
  }, [catalog, targetScope.snapshot]);

  const tooManySelected = selectedIds.length > MAX_REVIEW_BATCH;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const executeQueueRows = async (
    run: ReviewRunRecord,
    targetRowIds: string[],
    overrideScope?: Scope
  ) => {
    if (!adapter) {
      setErrorBanner("Search adapter unavailable while offline.");
      return;
    }
    const pinnedScope = overrideScope ?? scopeForMajor(run.target_major);
    const catalogEntry = catalog?.entries.find((e) => e.scope.snapshot === pinnedScope.snapshot);
    if (catalogEntry?.state === "retired") {
      await deviceStore.setReviewRunStatus(run.id, "paused", new Date().toISOString());
      setErrorBanner(`Target snapshot ${pinnedScope.snapshot} is retired. Review paused.`);
      await onRefresh();
      return;
    }

    const gen = ++runGenRef.current;
    setErrorBanner(null);
    setQueueRunning(true);
    await deviceStore.setReviewRunStatus(run.id, "running", new Date().toISOString());
    await onRefresh();

    const queue = run.rows.filter((r) => targetRowIds.includes(r.decision_id));
    let cursor = 0;
    let hadInterruption = false;

    const runWorker = async () => {
      while (runGenRef.current === gen) {
        const idx = cursor;
        cursor += 1;
        if (idx >= queue.length) return;
        const row = queue[idx]!;
        const controller = new AbortController();
        controllersRef.current.add(controller);
        try {
          // Public query + mode only; private notes and project labels never leave device (F29/F30)
          const res = await adapter.search(
            {
              scope: pinnedScope,
              mode: row.mode,
              text: row.question,
              limit: 5,
              trace: false,
            },
            controller.signal
          );
          if (controller.signal.aborted || runGenRef.current !== gen) {
            hadInterruption = true;
            return;
          }
          const classified = classifyReviewResult(row.prior_verdict, res);
          await deviceStore.updateReviewRowResult({
            run_id: run.id,
            decision_id: row.decision_id,
            machine_label: classified.machineLabel,
            new_snapshot: res.scope.snapshot,
            new_finding: classified.newFinding,
            new_verdict: classified.newVerdict,
            new_source_url: classified.newSourceUrl,
            error_message: null,
            updated_at: new Date().toISOString(),
          });
          await onRefresh();
        } catch (err) {
          if (controller.signal.aborted || runGenRef.current !== gen) {
            hadInterruption = true;
            return;
          }
          const msg = err instanceof Error ? err.message : "Lookup failed";
          await deviceStore.updateReviewRowResult({
            run_id: run.id,
            decision_id: row.decision_id,
            machine_label: "failed",
            new_snapshot: null,
            new_finding: null,
            new_verdict: null,
            new_source_url: null,
            error_message: msg,
            updated_at: new Date().toISOString(),
          });
          await onRefresh();
        } finally {
          controllersRef.current.delete(controller);
        }
      }
    };

    const workers = Array.from(
      { length: Math.min(MAX_CONCURRENCY, Math.max(1, queue.length)) },
      () => runWorker()
    );
    await Promise.all(workers);

    if (runGenRef.current === gen && !hadInterruption) {
      const latestRuns = await deviceStore.listReviewRuns();
      const updated = latestRuns.find((r) => r.id === run.id);
      const hasPending = updated?.rows.some((r) => r.machine_label === "pending") ?? false;
      await deviceStore.setReviewRunStatus(
        run.id,
        hasPending ? "paused" : "completed",
        new Date().toISOString()
      );
      await onRefresh();
      setQueueRunning(false);
    }
  };

  const handleStartBatch = async () => {
    if (selectedIds.length === 0 || selectedIds.length > MAX_REVIEW_BATCH) return;
    if (isTargetRetired) {
      setErrorBanner(`Target snapshot ${targetScope.snapshot} is retired. Choose an active release.`);
      return;
    }

    const picked = decisions.filter((d) => selectedIds.includes(d.id));
    const rows = picked.map((d) => {
      const cap = d.captures.find((c) => c.major !== targetMajor) ?? d.captures[0]!;
      return {
        decision_id: d.id,
        question: d.question,
        mode: d.mode,
        prior_major: cap.major,
        prior_snapshot: cap.snapshot,
        prior_finding: cap.finding,
        prior_verdict: cap.verdict,
      };
    });

    const created = await deviceStore.createReviewRun({
      id: `run-${Date.now()}`,
      target_major: targetMajor,
      target_snapshot: targetScope.snapshot,
      created_at: new Date().toISOString(),
      rows,
    });
    setActiveRunId(created.id);
    await onRefresh();
    void executeQueueRows(
      created,
      created.rows.map((r) => r.decision_id),
      targetScope
    );
  };

  const handlePauseCancel = async () => {
    runGenRef.current += 1;
    for (const ctrl of controllersRef.current) {
      ctrl.abort();
    }
    controllersRef.current.clear();
    setQueueRunning(false);
    if (activeRun) {
      await deviceStore.setReviewRunStatus(activeRun.id, "paused", new Date().toISOString());
      await onRefresh();
    }
  };

  const handleResumeRemaining = () => {
    if (!activeRun || queueRunning) return;
    const pendingIds = activeRun.rows
      .filter((r) => r.machine_label === "pending")
      .map((r) => r.decision_id);
    if (pendingIds.length === 0) return;
    void executeQueueRows(activeRun, pendingIds);
  };

  const handleRetryRow = (decisionId: string) => {
    if (!activeRun || queueRunning) return;
    void executeQueueRows(activeRun, [decisionId]);
  };

  const handleToggleHumanStatus = async (
    decisionId: string,
    nextStatus: ReviewHumanStatus
  ) => {
    if (!activeRun) return;
    await deviceStore.setReviewRowHumanStatus(
      activeRun.id,
      decisionId,
      nextStatus,
      new Date().toISOString()
    );
    await onRefresh();
  };

  const handleExportChecklist = async () => {
    if (!activeRun) return;
    const md = await deviceStore.previewUpgradeChecklist(activeRun);
    onOpenHandoff(md);
  };

  const handleRefreshInbox = async () => {
    setRefreshingInbox(true);
    try {
      await onRefreshCatalog?.();
    } finally {
      setRefreshingInbox(false);
    }
  };

  if (mode === "inbox") {
    return (
      <section aria-label="Change inbox" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
          <div>
            <h2 className="text-lg font-semibold text-[var(--depth-ink)]">Change inbox</h2>
            <p className="mt-1 text-xs text-[var(--depth-secondary)]">
              Checks saved snapshots against public catalog metadata locally. No search query is sent.
            </p>
          </div>
          <button
            type="button"
            disabled={refreshingInbox}
            onClick={() => void handleRefreshInbox()}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-action)] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshingInbox ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Refresh metadata</span>
          </button>
        </div>

        {changedItems.length === 0 ? (
          <div className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-5 text-[0.9375rem] text-[var(--depth-secondary)]">
            All saved decisions match the current catalog snapshots.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-[var(--depth-review)]">
                {changedItems.length} saved{" "}
                {changedItems.length === 1 ? "decision affected" : "decisions affected"}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedIds(changedItems.slice(0, MAX_REVIEW_BATCH).map((c) => c.decision.id));
                  setActiveRunId(null);
                  onStageFromInbox();
                }}
                className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)]"
              >
                <CheckSquare className="h-4 w-4" aria-hidden="true" />
                <span>Stage in Upgrade Review</span>
              </button>
            </div>
            <ul className="space-y-2.5">
              {changedItems.map((item) => (
                <li
                  key={item.decision.id}
                  data-testid={`inbox-item-${item.decision.id}`}
                  className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs text-[var(--depth-source)]">
                      PostgreSQL {item.major} · {item.priorSnapshot} {"->"} {item.currentSnapshot}
                    </span>
                    <span className="rounded-md border border-[var(--depth-review)]/50 bg-[var(--depth-review)]/15 px-2 py-0.5 text-xs font-semibold text-[var(--depth-review)]">
                      {item.reason === "retired_snapshot"
                        ? "Captured snapshot retired"
                        : "Newer snapshot available"}
                    </span>
                  </div>
                  <p className="mt-1.5 text-base font-semibold text-[var(--depth-ink)]">
                    {item.decision.title}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--depth-secondary)]">
                    {item.decision.question}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    );
  }

  // Upgrade Review view (F29-F32)
  return (
    <section aria-label="Upgrade review workspace" className="space-y-4">
      {errorBanner && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--depth-review)]/60 bg-[var(--depth-surface)] p-4 text-sm text-[var(--depth-review)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorBanner}</span>
        </div>
      )}

      {/* Batch Preview & Setup (F29) */}
      <div className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-[var(--depth-ink)]">
              Batch upgrade review
            </h2>
            <p className="mt-0.5 text-xs text-[var(--depth-secondary)]">
              Up to {MAX_REVIEW_BATCH} questions per run · 2 concurrent · Private notes never leave device.
            </p>
          </div>
          <span
            data-testid="batch-selection-count"
            className={`font-mono text-xs font-semibold ${
              tooManySelected ? "text-[var(--depth-review)]" : "text-[var(--depth-source)]"
            }`}
          >
            Selected: {selectedIds.length} / {MAX_REVIEW_BATCH}
          </span>
        </div>

        <div className="flex flex-wrap gap-2" aria-label="Target upgrade release">
          {(["16", "17"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={targetMajor === m}
              onClick={() => setTargetMajor(m)}
              className={`min-h-12 rounded-xl border px-3.5 text-sm font-semibold ${
                targetMajor === m
                  ? "border-[var(--depth-action-fill)] bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)]"
                  : "border-[var(--depth-line)] text-[var(--depth-ink)]"
              }`}
            >
              Target PG {m} ({scopeForMajor(m).snapshot})
            </button>
          ))}
        </div>

        {decisions.length === 0 ? (
          <p className="text-sm text-[var(--depth-secondary)]">
            Save decisions to your offline Library before running an upgrade batch.
          </p>
        ) : (
          <ul className="max-h-60 space-y-1.5 overflow-y-auto pr-1" aria-label="Select saved decisions for batch review">
            {decisions.map((d) => {
              const checked = selectedIds.includes(d.id);
              return (
                <li key={d.id}>
                  <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 py-2 text-sm text-[var(--depth-ink)]">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelect(d.id)}
                      className="h-4 w-4 accent-[var(--depth-action-fill)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{d.title}</span>
                      <span className="block truncate text-xs text-[var(--depth-secondary)]">
                        {d.question}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}

        {tooManySelected && (
          <p
            role="alert"
            className="rounded-lg border border-[var(--depth-review)]/50 bg-[var(--depth-review)]/15 px-3 py-2 text-xs font-semibold text-[var(--depth-review)]"
          >
            Narrow selection to {MAX_REVIEW_BATCH} items before confirming a run.
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={
              queueRunning ||
              selectedIds.length === 0 ||
              tooManySelected ||
              !adapter
            }
            onClick={() => void handleStartBatch()}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)] disabled:opacity-50"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>Confirm review run ({selectedIds.length})</span>
          </button>

          {decisions.length > 0 && selectedIds.length === 0 && (
            <button
              type="button"
              onClick={() =>
                setSelectedIds(decisions.slice(0, MAX_REVIEW_BATCH).map((d) => d.id))
              }
              className="min-h-12 rounded-xl border border-[var(--depth-line)] px-3.5 text-sm font-medium text-[var(--depth-ink)]"
            >
              Select up to 10
            </button>
          )}
        </div>
      </div>

      {/* Existing Runs Selector & Queue View (F30-F32) */}
      {runs.length > 0 && (
        <div className="space-y-3">
          {runs.length > 1 && (
            <div className="flex flex-wrap gap-2" aria-label="Saved review runs">
              {runs.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={activeRun?.id === r.id}
                  onClick={() => setActiveRunId(r.id)}
                  className={`min-h-10 rounded-lg border px-3 text-xs font-medium ${
                    activeRun?.id === r.id
                      ? "border-[var(--depth-action)] text-[var(--depth-action)]"
                      : "border-[var(--depth-line)] text-[var(--depth-secondary)]"
                  }`}
                >
                  PG {r.target_major} ({r.status})
                </button>
              ))}
            </div>
          )}

          {activeRun && (
            <div className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-[var(--depth-ink)]">
                    Target: PostgreSQL {activeRun.target_major} ({activeRun.target_snapshot})
                  </h3>
                  <p data-testid="review-status-summary" className="mt-0.5 text-xs text-[var(--depth-secondary)]">
                    {summaryCounts.needReview} need review · {summaryCounts.failed} lookup failed ·{" "}
                    {summaryCounts.pending} pending
                  </p>
                </div>

                <span className="rounded-md border border-[var(--depth-line)] px-2.5 py-0.5 font-mono text-xs font-semibold uppercase text-[var(--depth-secondary)]">
                  {activeRun.status}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {queueRunning && (
                  <button
                    type="button"
                    onClick={() => void handlePauseCancel()}
                    className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-review)] px-4 text-sm font-semibold text-[var(--depth-review)]"
                  >
                    <Pause className="h-4 w-4" aria-hidden="true" />
                    <span>Pause review</span>
                  </button>
                )}

                {!queueRunning && summaryCounts.pending > 0 && (
                  <button
                    type="button"
                    disabled={!adapter}
                    onClick={handleResumeRemaining}
                    className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)] disabled:opacity-50"
                  >
                    <Play className="h-4 w-4" aria-hidden="true" />
                    <span>Resume remaining ({summaryCounts.pending})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleExportChecklist()}
                  className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-action)]"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  <span>Export checklist</span>
                </button>
              </div>

              <ul className="space-y-2.5">
                {activeRun.rows.map((row) => (
                  <ReviewRow
                    key={row.decision_id}
                    row={row}
                    busy={queueRunning}
                    canRetry={Boolean(adapter)}
                    onToggleHumanStatus={(id, next) => void handleToggleHumanStatus(id, next)}
                    onRetryRow={handleRetryRow}
                  />
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
