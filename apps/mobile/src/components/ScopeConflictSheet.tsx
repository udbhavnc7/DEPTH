import { useEffect, useRef } from "react";
import type { Major } from "../lib/protocol";
import type { ConflictCheck } from "../lib/scopeConflict";

interface ScopeConflictSheetProps {
  conflict: Exclude<ConflictCheck, { kind: "none" }>;
  profileName: string | null;
  onContinueActive: () => void;
  onUseOnce: (major: Major) => void;
  onPickMissing: (major: Major) => void;
  onCancel: () => void;
}

export function ScopeConflictSheet({
  conflict,
  profileName,
  onContinueActive,
  onUseOnce,
  onPickMissing,
  onCancel,
}: ScopeConflictSheetProps) {
  const firstBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    firstBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="scope-conflict-title"
        className="depth-sheet-enter depth-sheet-shadow depth-safe-bottom w-full max-w-md rounded-t-[20px] border border-[var(--depth-line)] bg-[var(--depth-surface)] p-5 sm:rounded-[20px]"
      >
        {conflict.kind === "missing_scope" && (
          <>
            <h2 id="scope-conflict-title" className="text-[1.375rem] font-semibold text-[var(--depth-ink)]">
              Which PostgreSQL version are you using?
            </h2>
            <p className="mt-2 text-[0.9375rem] text-[var(--depth-secondary)]">
              Choose a manual release before searching so passages never cross versions.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                ref={firstBtnRef}
                type="button"
                onClick={() => onPickMissing("16")}
                className="min-h-12 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)]"
              >
                Use PostgreSQL 16
              </button>
              <button
                type="button"
                onClick={() => onPickMissing("17")}
                className="min-h-12 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-ink)]"
              >
                Use PostgreSQL 17
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="min-h-12 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-medium text-[var(--depth-secondary)]"
              >
                Cancel
              </button>
            </div>
          </>
        )}

        {conflict.kind === "conflict" && (
          <>
            <h2 id="scope-conflict-title" className="text-[1.375rem] font-semibold text-[var(--depth-ink)]">
              {profileName ?? "Active scope"} uses {conflict.activeMajor}. Search{" "}
              {conflict.mentionedMajor} just this once?
            </h2>
            <p className="mt-2 text-[0.9375rem] text-[var(--depth-secondary)]">
              Your saved profile stays on PostgreSQL {conflict.activeMajor}.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                ref={firstBtnRef}
                type="button"
                onClick={() => onUseOnce(conflict.mentionedMajor)}
                className="min-h-12 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)]"
              >
                Use {conflict.mentionedMajor} once
              </button>
              <button
                type="button"
                onClick={onContinueActive}
                className="min-h-12 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-ink)]"
              >
                Continue with {conflict.activeMajor}
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="min-h-12 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-medium text-[var(--depth-secondary)]"
              >
                Cancel
              </button>
            </div>
          </>
        )}

        {conflict.kind === "both_versions" && (
          <>
            <h2 id="scope-conflict-title" className="text-[1.375rem] font-semibold text-[var(--depth-ink)]">
              Both 16 and 17 mentioned
            </h2>
            <p className="mt-2 text-[0.9375rem] text-[var(--depth-secondary)]">
              Choose one release for this search. Side-by-side comparison arrives in Compare.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                ref={firstBtnRef}
                type="button"
                onClick={() => onUseOnce("16")}
                className="min-h-12 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)]"
              >
                Search 16 once
              </button>
              <button
                type="button"
                onClick={() => onUseOnce("17")}
                className="min-h-12 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-ink)]"
              >
                Search 17 once
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="min-h-12 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-medium text-[var(--depth-secondary)]"
              >
                Cancel
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
