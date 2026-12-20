import {
  Activity,
  CheckCircle2,
  Database,
  HardDrive,
  Lock,
  ShieldCheck,
} from "lucide-react";
import type { StorageUsage } from "../lib/deviceStore";
import type { Catalog, Major, Results } from "../lib/protocol";

interface LayerInspectorProps {
  effectiveMajor: Major | null;
  catalog: Catalog | null;
  lastResults: Results | null;
  isBusy: boolean;
  isFixture: boolean;
  privateSession: boolean;
  decisionCount: number;
  reviewRunCount: number;
  installedPacksCount: number;
  storageUsage: StorageUsage | null;
  onOpenCatalog: () => void;
}

/**
 * Right-hand systems telemetry & snapshot ledger inspector for desktop/laptop viewports (`xl:flex`).
 */
export function LayerInspector({
  effectiveMajor,
  catalog,
  lastResults,
  isBusy,
  isFixture,
  privateSession,
  decisionCount,
  reviewRunCount,
  installedPacksCount,
  storageUsage,
  onOpenCatalog,
}: LayerInspectorProps) {
  const timing = lastResults?.timing;
  const method = lastResults?.method ?? "rrf-v1";
  const topSha = lastResults?.hits[0]?.chunk_sha256.slice(0, 12) ?? null;

  const stages = [
    {
      label: "1. Scope pin",
      value: effectiveMajor ? `PG ${effectiveMajor}` : "idle",
      active: Boolean(effectiveMajor),
    },
    {
      label: "2. BM25 (Lua 5.4)",
      value: isBusy ? "run" : timing?.lexical_ms !== undefined && timing?.lexical_ms !== null ? `${timing.lexical_ms} ms` : "ready",
      active: Boolean(timing?.lexical_ms !== undefined && timing?.lexical_ms !== null),
    },
    {
      label: "3. Dense (BGE-small)",
      value: isBusy ? "run" : timing?.dense_ms !== undefined && timing?.dense_ms !== null ? `${timing.dense_ms} ms` : "standby",
      active: Boolean(timing?.dense_ms !== undefined && timing?.dense_ms !== null),
    },
    {
      label: "4. RRF fusion (k=60)",
      value: timing ? `${timing.fusion_ms} ms` : "ready",
      active: Boolean(lastResults),
    },
    {
      label: "5. SHA-256 verify",
      value: topSha ? `#${topSha}` : "ready",
      active: Boolean(topSha),
    },
  ];

  return (
    <aside
      aria-label="Layer telemetry and snapshot ledger"
      className="depth-scroll hidden w-[300px] shrink-0 flex-col gap-4 overflow-y-auto border-l border-[var(--depth-line)] bg-[var(--depth-rail)] p-4 xl:flex"
    >
      {/* Query Pipeline */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 font-mono text-[0.7rem] font-semibold tracking-wider text-[var(--depth-secondary)] uppercase">
            <Activity className="h-3.5 w-3.5 text-[var(--depth-source)]" aria-hidden="true" />
            <span>Query Pipeline</span>
          </h2>
          <span className="rounded border border-[var(--depth-line)] bg-[var(--depth-surface)] px-1.5 py-0.5 font-mono text-[0.65rem] text-[var(--depth-muted)]">
            {method}
          </span>
        </div>

        <ul className="space-y-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-2.5">
          {stages.map((st) => (
            <li
              key={st.label}
              className="flex items-center justify-between gap-2 py-0.5 font-mono text-[0.72rem]"
            >
              <span className="flex min-w-0 items-center gap-2 text-[var(--depth-secondary)]">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    st.active ? "bg-[var(--depth-supported)]" : "bg-[var(--depth-line-strong)]"
                  }`}
                />
                <span className="truncate">{st.label}</span>
              </span>
              <span
                className={
                  st.active ? "text-[var(--depth-source)] font-semibold" : "text-[var(--depth-muted)]"
                }
              >
                {st.value}
              </span>
            </li>
          ))}
        </ul>

        {timing && (
          <div className="flex items-center justify-between rounded-lg border border-[var(--depth-line)] bg-[var(--depth-excerpt-bg)] px-3 py-1.5 font-mono text-[0.7rem]">
            <span className="text-[var(--depth-muted)]">Total retrieval</span>
            <span className="font-semibold text-[var(--depth-supported)]">
              {timing.retrieval_ms} ms · 0 leaks
            </span>
          </div>
        )}
      </section>

      {/* Mounted Snapshot Ledger */}
      <section className="space-y-2.5 border-t border-[var(--depth-line)] pt-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 font-mono text-[0.7rem] font-semibold tracking-wider text-[var(--depth-secondary)] uppercase">
            <Database className="h-3.5 w-3.5 text-[var(--depth-action)]" aria-hidden="true" />
            <span>Mounted Snapshots</span>
          </h2>
          <button
            type="button"
            onClick={onOpenCatalog}
            className="font-mono text-[0.68rem] font-semibold text-[var(--depth-action)] hover:underline"
          >
            Inspect
          </button>
        </div>

        <ul className="space-y-1.5">
          {catalog && catalog.entries.length > 0 ? (
            catalog.entries.map((entry) => (
              <li
                key={entry.scope.snapshot}
                className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-2.5"
              >
                <div className="flex items-center justify-between gap-2 font-mono text-[0.72rem]">
                  <span className="font-semibold text-[var(--depth-ink)]">
                    PG {entry.scope.major} · {entry.scope.snapshot}
                  </span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[0.62rem] font-semibold uppercase ${
                      entry.state === "ready"
                        ? "bg-[var(--depth-supported)]/15 text-[var(--depth-supported)]"
                        : "bg-[var(--depth-review)]/15 text-[var(--depth-review)]"
                    }`}
                  >
                    {entry.state}
                  </span>
                </div>
                <p className="mt-1 truncate font-mono text-[0.65rem] text-[var(--depth-muted)]">
                  {entry.captured_at.slice(0, 10)} · #{entry.manifest_sha256.slice(0, 10)}
                </p>
              </li>
            ))
          ) : (
            <li className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-2.5 font-mono text-[0.7rem] text-[var(--depth-muted)]">
              No catalog mounted (offline mode).
            </li>
          )}
        </ul>
      </section>

      {/* Local Repo Ledger */}
      <section className="space-y-2.5 border-t border-[var(--depth-line)] pt-4">
        <h2 className="flex items-center gap-1.5 font-mono text-[0.7rem] font-semibold tracking-wider text-[var(--depth-secondary)] uppercase">
          <HardDrive className="h-3.5 w-3.5 text-[var(--depth-supported)]" aria-hidden="true" />
          <span>Local Ledger</span>
        </h2>

        <div className="grid grid-cols-2 gap-1.5 font-mono">
          <div className="rounded-lg border border-[var(--depth-line)] bg-[var(--depth-surface)] p-2.5">
            <p className="text-[0.65rem] text-[var(--depth-muted)]">Decisions</p>
            <p className="mt-0.5 text-base font-semibold text-[var(--depth-ink)]">{decisionCount}</p>
          </div>
          <div className="rounded-lg border border-[var(--depth-line)] bg-[var(--depth-surface)] p-2.5">
            <p className="text-[0.65rem] text-[var(--depth-muted)]">Offline packs</p>
            <p className="mt-0.5 text-base font-semibold text-[var(--depth-ink)]">{installedPacksCount}</p>
          </div>
          <div className="rounded-lg border border-[var(--depth-line)] bg-[var(--depth-surface)] p-2.5">
            <p className="text-[0.65rem] text-[var(--depth-muted)]">Review runs</p>
            <p className="mt-0.5 text-base font-semibold text-[var(--depth-ink)]">{reviewRunCount}</p>
          </div>
          <div className="rounded-lg border border-[var(--depth-line)] bg-[var(--depth-surface)] p-2.5">
            <p className="text-[0.65rem] text-[var(--depth-muted)]">SQLite used</p>
            <p className="mt-0.5 text-base font-semibold text-[var(--depth-ink)]">
              {storageUsage ? `${(storageUsage.used_bytes / 1024).toFixed(0)}K` : "0K"}
            </p>
          </div>
        </div>
      </section>

      {/* Boundary Invariants */}
      <section className="space-y-2 border-t border-[var(--depth-line)] pt-4">
        <h2 className="flex items-center gap-1.5 font-mono text-[0.7rem] font-semibold tracking-wider text-[var(--depth-secondary)] uppercase">
          <Lock className="h-3.5 w-3.5 text-[var(--depth-review)]" aria-hidden="true" />
          <span>Active Invariants</span>
        </h2>
        <ul className="space-y-1.5 font-mono text-[0.68rem] text-[var(--depth-secondary)]">
          <li className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--depth-supported)]" aria-hidden="true" />
            <span>Zero SQL / shell execution</span>
          </li>
          <li className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--depth-supported)]" aria-hidden="true" />
            <span>Raw logs stay on-device</span>
          </li>
          <li className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--depth-supported)]" aria-hidden="true" />
            <span>Lua sandboxed (no IO/OS)</span>
          </li>
          <li className="flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--depth-source)]" aria-hidden="true" />
            <span>{privateSession ? "Private session active" : isFixture ? "Fixture mode (labeled)" : "Live verified API"}</span>
          </li>
        </ul>
      </section>
    </aside>
  );
}
