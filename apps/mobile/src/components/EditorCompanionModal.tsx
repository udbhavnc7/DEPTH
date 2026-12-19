import { Code2, Send, ShieldCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  previewEditorCompanion,
  type EditorCompanionPreview,
} from "../lib/r3Governance";
import type { Major, Query, Scope } from "../lib/protocol";

interface EditorCompanionModalProps {
  activeMajor: Major | null;
  scopeForMajor: (major: Major) => Scope;
  onConfirmLookup: (confirmedQuery: Query) => void;
  onClose: () => void;
}

export function EditorCompanionModal({
  activeMajor,
  scopeForMajor,
  onConfirmLookup,
  onClose,
}: EditorCompanionModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedToken, setSelectedToken] = useState("");
  const [targetMajor, setTargetMajor] = useState<Major>(activeMajor ?? "16");
  const [filePath, setFilePath] = useState("/src/db/queries.sql");
  const [surroundingCode, setSurroundingCode] = useState(
    "-- internal service comment\nSELECT 1; MERGE INTO target..."
  );
  const [privateNotes, setPrivateNotes] = useState("local incident scratchpad");
  const [preview, setPreview] = useState<EditorCompanionPreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleBuildPreview = async () => {
    setError(null);
    try {
      const res = await previewEditorCompanion({
        selectedToken,
        scope: scopeForMajor(targetMajor),
        filePath,
        surroundingCode,
        privateNotes,
      });
      setPreview(res);
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : "Could not preview editor lookup.");
    }
  };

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
        aria-labelledby="editor-companion-title"
        className="depth-sheet-enter depth-sheet-shadow depth-safe-bottom max-h-[90dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-[20px] border border-[var(--depth-line)] bg-[var(--depth-surface)] p-5 sm:rounded-[20px]"
      >
        <div className="depth-grab-handle sm:hidden" aria-hidden="true" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Code2 className="h-5 w-5 text-[var(--depth-source)]" aria-hidden="true" />
            <h2
              id="editor-companion-title"
              className="text-[1.25rem] font-semibold text-[var(--depth-ink)]"
            >
              Editor companion lookup
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close editor companion"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--depth-line)] text-[var(--depth-ink)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <p className="text-xs text-[var(--depth-secondary)]">
          Inspect outbound payload before search. File paths, surrounding code blocks, and private notes stay local on device.
        </p>

        <div className="space-y-3">
          <div>
            <label
              htmlFor="editor-selected-token"
              className="block text-xs font-medium text-[var(--depth-secondary)]"
            >
              Selected editor token (command, setting, or SQLSTATE)
            </label>
            <input
              ref={inputRef}
              id="editor-selected-token"
              type="text"
              value={selectedToken}
              onChange={(e) => {
                setSelectedToken(e.target.value);
                setPreview(null);
              }}
              placeholder="e.g. MERGE RETURNING or 23505"
              className="mt-1 min-h-12 w-full rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
            />
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="editor-scope-major"
              className="text-xs font-medium text-[var(--depth-secondary)]"
            >
              Explicit release scope
            </label>
            <select
              id="editor-scope-major"
              aria-label="Editor lookup release"
              value={targetMajor}
              onChange={(e) => {
                setTargetMajor(e.target.value as Major);
                setPreview(null);
              }}
              className="min-h-12 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
            >
              <option value="16">PostgreSQL 16</option>
              <option value="17">PostgreSQL 17</option>
            </select>
          </div>

          <details className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3">
            <summary className="cursor-pointer text-xs font-semibold text-[var(--depth-secondary)]">
              Local editor context (excluded from outbound request)
            </summary>
            <div className="mt-2.5 space-y-2">
              <input
                aria-label="Local file path (excluded)"
                type="text"
                value={filePath}
                onChange={(e) => setFilePath(e.target.value)}
                className="min-h-10 w-full rounded-lg border border-[var(--depth-line)] bg-[var(--depth-surface)] px-2.5 font-mono text-xs text-[var(--depth-ink)]"
              />
              <textarea
                aria-label="Local surrounding source buffer (excluded)"
                rows={2}
                value={surroundingCode}
                onChange={(e) => setSurroundingCode(e.target.value)}
                className="w-full rounded-lg border border-[var(--depth-line)] bg-[var(--depth-surface)] p-2 font-mono text-xs text-[var(--depth-ink)]"
              />
              <input
                aria-label="Local private notes (excluded)"
                type="text"
                value={privateNotes}
                onChange={(e) => setPrivateNotes(e.target.value)}
                className="min-h-10 w-full rounded-lg border border-[var(--depth-line)] bg-[var(--depth-surface)] px-2.5 text-xs text-[var(--depth-ink)]"
              />
            </div>
          </details>

          <button
            type="button"
            onClick={() => void handleBuildPreview()}
            className="min-h-12 w-full rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-4 text-sm font-semibold text-[var(--depth-action)]"
          >
            Preview editor request
          </button>

          {error && (
            <p role="alert" className="text-xs font-medium text-[var(--depth-review)]">
              {error}
            </p>
          )}

          {preview && (
            <div
              data-testid="editor-preview-panel"
              className="space-y-2.5 rounded-xl border border-[var(--depth-supported)]/50 bg-[var(--depth-canvas)] p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--depth-supported)]">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Minimal outbound payload verified</span>
                </span>
                {preview.stripped_fields.length > 0 && (
                  <span className="font-mono text-[0.7rem] text-[var(--depth-secondary)]">
                    Excluded: {preview.stripped_fields.join(", ")}
                  </span>
                )}
              </div>

              <pre
                data-testid="editor-preview-json"
                className="overflow-x-auto rounded-lg border border-[var(--depth-line)] bg-[var(--depth-surface)] p-2.5 font-mono text-xs text-[var(--depth-ink)]"
              >
                {JSON.stringify(preview.payload, null, 2)}
              </pre>

              <button
                type="button"
                onClick={() => {
                  onConfirmLookup(preview.payload);
                  onClose();
                }}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)]"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>Confirm scoped lookup</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
