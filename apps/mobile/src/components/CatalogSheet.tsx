import { AlertTriangle, CheckCircle2, Database, Lock, X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { Catalog, Scope } from "../lib/protocol";
import {
  defaultCatalogGates,
  isCatalogGateApproved,
  missingCatalogGates,
  type CatalogApprovalGate,
} from "../lib/r3Governance";

interface CatalogSheetProps {
  catalog: Catalog | null;
  catalogGates?: CatalogApprovalGate[];
  onSelectSnapshot?: (scope: Scope) => void;
  onSelectApprovedProduct?: (product: string) => void;
  onClose: () => void;
}

export function CatalogSheet({
  catalog,
  catalogGates,
  onSelectSnapshot,
  onSelectApprovedProduct,
  onClose,
}: CatalogSheetProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const gates = catalogGates ?? defaultCatalogGates();

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--depth-sheet-backdrop)] backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="catalog-sheet-title"
        className="depth-sheet-enter depth-sheet-shadow depth-safe-bottom max-h-[88dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-[20px] border border-[var(--depth-line)] bg-[var(--depth-surface)] p-5 sm:rounded-[20px]"
      >
        <div className="depth-grab-handle sm:hidden" aria-hidden="true" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5 text-[var(--depth-source)]" aria-hidden="true" />
            <h2 id="catalog-sheet-title" className="text-[1.375rem] font-semibold text-[var(--depth-ink)]">
              Manual catalog
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close catalog"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--depth-line)] text-[var(--depth-ink)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {!catalog || catalog.entries.length === 0 ? (
          <p className="text-[0.9375rem] text-[var(--depth-secondary)]">
            Catalog unavailable offline. Saved decisions remain readable in Library.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {catalog.entries.map((entry) => {
              const isStale = entry.state === "stale";
              const isRetired = entry.state === "retired";
              return (
                <li
                  key={entry.scope.snapshot}
                  className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--depth-ink)]">
                      PostgreSQL {entry.scope.major} ·{" "}
                      <span className="font-mono text-sm">{entry.scope.snapshot}</span>
                    </span>

                    {entry.state === "ready" && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--depth-supported)]">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Ready</span>
                      </span>
                    )}
                    {isStale && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--depth-review)]">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Stale edition</span>
                      </span>
                    )}
                    {isRetired && (
                      <span className="text-xs font-semibold text-[var(--depth-review)]">
                        Retired · Read-only
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-[0.8125rem] text-[var(--depth-secondary)]">
                    {entry.coverage} · Captured {entry.captured_at}
                  </p>

                  {isStale && (
                    <p className="mt-1 text-[0.8125rem] text-[var(--depth-review)]">
                      Warning: newer snapshot may be available. Prefer a ready release when online.
                    </p>
                  )}

                  {onSelectSnapshot && !isRetired && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSnapshot(entry.scope);
                        onClose();
                      }}
                      className="mt-2 inline-flex min-h-12 items-center rounded-xl border border-[var(--depth-line)] px-3.5 text-sm font-medium text-[var(--depth-action)]"
                    >
                      Use this snapshot
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {/* Catalog expansion approval gates (F39) */}
        <div className="space-y-2.5 border-t border-[var(--depth-line)] pt-3">
          <h3 className="text-sm font-semibold text-[var(--depth-ink)]">
            Catalog governance &amp; expansion gates
          </h3>
          <p className="text-xs text-[var(--depth-secondary)]">
            Additional technology catalogs stay unavailable until license review, parser tests, and an independent judged benchmark all pass.
          </p>
          <ul className="space-y-2">
            {gates.map((gate) => {
              const approved = isCatalogGateApproved(gate);
              const missing = missingCatalogGates(gate);
              return (
                <li
                  key={gate.catalog_id}
                  data-testid={`catalog-gate-${gate.catalog_id}`}
                  className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--depth-ink)]">
                      {gate.display_name}
                    </span>
                    {approved ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--depth-supported)]">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Approved</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--depth-review)]">
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Unavailable · Gates pending</span>
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[var(--depth-secondary)]">
                    License: {gate.license_name} · Versions: {gate.allowed_versions.join(", ")}
                  </p>
                  {!approved ? (
                    <p className="mt-1 text-xs text-[var(--depth-review)]">
                      Blocked until independent gates pass: {missing.join(", ")}
                    </p>
                  ) : (
                    onSelectApprovedProduct && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectApprovedProduct(gate.product);
                          onClose();
                        }}
                        className="mt-2 min-h-10 rounded-lg border border-[var(--depth-line)] px-3 text-xs font-semibold text-[var(--depth-action)]"
                      >
                        Activate {gate.product} profile
                      </button>
                    )
                  )}
                  {!approved && (
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="mt-2 min-h-10 cursor-not-allowed rounded-lg border border-[var(--depth-line)] px-3 text-xs font-medium text-[var(--depth-secondary)] opacity-60"
                    >
                      Unavailable until approved
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
