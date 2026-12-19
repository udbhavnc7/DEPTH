import { AlertTriangle, BookmarkPlus, Eye, FileWarning, Share2, ShieldCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DeviceStoreClient, SqlstateExtraction } from "../lib/deviceStore";
import type { SearchAdapter } from "../lib/fixtureAdapter";
import type { Major, Query, Results, Scope } from "../lib/protocol";

interface ErrorInspectorProps {
  activeMajor: Major | null;
  scopeForMajor: (major: Major) => Scope;
  adapter: SearchAdapter | null;
  deviceStore: DeviceStoreClient;
  onSaveFinding: (question: string, results: Results) => void;
  onExportHandoff: (summaryHeading: string, results: Results) => void;
  onClose: () => void;
}

export function ErrorInspector({
  activeMajor,
  scopeForMajor,
  adapter,
  deviceStore,
  onSaveFinding,
  onExportHandoff,
  onClose,
}: ErrorInspectorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [rawPaste, setRawPaste] = useState("");
  const [extraction, setExtraction] = useState<SqlstateExtraction>({
    truncated: false,
    candidates: [],
  });
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [lookupMajor, setLookupMajor] = useState<Major>(activeMajor ?? "16");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Results | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setLookupMajor(activeMajor ?? "16");
    setRawPaste("");
    setExtraction({ truncated: false, candidates: [] });
    setSelectedCode(null);
  }, [activeMajor]);

  // Discard volatile paste buffer when leaving foreground or closing (`04_ERRORS_PRD.md` / `PRIVACY.md`)
  useEffect(() => {
    textareaRef.current?.focus();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        setRawPaste("");
        setExtraction({ truncated: false, candidates: [] });
        setSelectedCode(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setRawPaste("");
        onClose();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("keydown", onKey);
    return () => {
      setRawPaste("");
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  useEffect(() => {
    if (!rawPaste.trim()) {
      setExtraction({ truncated: false, candidates: [] });
      setSelectedCode(null);
      return;
    }
    let cancelled = false;
    void deviceStore.inspectErrorPaste(rawPaste).then((res) => {
      if (cancelled) return;
      setExtraction(res);
      // Multiple candidates MUST NEVER auto-submit or pre-select (`AT-F17` / `UI_UX.md`)
      setSelectedCode((prev) => (prev && res.candidates.includes(prev) ? prev : null));
    });
    return () => {
      cancelled = true;
    };
  }, [deviceStore, rawPaste]);

  const effectiveCandidate =
    selectedCode ?? (/^[0-9A-Z]{5}$/.test(manualCode.trim().toUpperCase()) ? manualCode.trim().toUpperCase() : null);

  const handleConfirmLookup = async () => {
    if (!effectiveCandidate) return;
    if (!adapter) {
      setErrorMsg("Search service unavailable offline.");
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setResult(null);
    try {
      const scope = scopeForMajor(lookupMajor);
      const query: Query = {
        scope,
        mode: "sqlstate",
        text: effectiveCandidate,
        limit: 5,
        trace: false,
      };
      const res = await adapter.search(query);
      setResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "SQLSTATE lookup failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearPaste = () => {
    setRawPaste("");
    setExtraction({ truncated: false, candidates: [] });
    setSelectedCode(null);
    setManualCode("");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--depth-sheet-backdrop)] backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleClearPaste();
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="error-inspector-title"
        className="depth-sheet-enter depth-sheet-shadow depth-safe-bottom max-h-[92dvh] w-full max-w-xl space-y-4 overflow-y-auto rounded-t-[20px] border border-[var(--depth-line)] bg-[var(--depth-surface)] p-5 sm:rounded-[20px]"
      >
        <div className="depth-grab-handle sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-[0.75rem] font-semibold uppercase tracking-wide text-[var(--depth-supported)]">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Local inspection only</span>
            </div>
            <h2 id="error-inspector-title" className="mt-1 text-[1.375rem] font-semibold text-[var(--depth-ink)]">
              Inspect error privately
            </h2>
          </div>

          <button
            type="button"
            onClick={() => {
              handleClearPaste();
              onClose();
            }}
            aria-label="Close error inspector"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--depth-line)] text-[var(--depth-ink)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <p className="text-[0.875rem] text-[var(--depth-secondary)]">
          Paste logs here (max 8 KiB, volatile memory only). Raw logs never enter history, telemetry, or network requests.
        </p>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="error-paste-buffer" className="text-[0.8125rem] font-medium text-[var(--depth-secondary)]">
              Raw error paste (stays on device)
            </label>
            {rawPaste && (
              <button
                type="button"
                onClick={handleClearPaste}
                className="min-h-10 px-2 text-xs font-medium text-[var(--depth-action)]"
              >
                Clear paste
              </button>
            )}
          </div>
          <textarea
            id="error-paste-buffer"
            ref={textareaRef}
            rows={4}
            value={rawPaste}
            onChange={(e) => setRawPaste(e.target.value)}
            placeholder="Paste error line containing e.g. SQLSTATE: 23505..."
            autoComplete="off"
            spellCheck={false}
            className="mt-1.5 w-full rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3 font-mono text-[0.875rem] text-[var(--depth-ink)]"
          />
          {extraction.truncated && (
            <p className="mt-1 text-[0.75rem] text-[var(--depth-review)]">
              Input exceeded 8 KiB; only the first 8 KiB were scanned locally.
            </p>
          )}
        </div>

        {extraction.candidates.length > 0 ? (
          <div className="space-y-2">
            <p className="text-[0.8125rem] font-medium text-[var(--depth-secondary)]">
              Choose one detected SQLSTATE code ({extraction.candidates.length} found):
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Detected SQLSTATE candidates">
              {extraction.candidates.map((code) => {
                const selected = selectedCode === code;
                return (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedCode(code)}
                    className={`min-h-12 rounded-xl border px-4 font-mono text-sm font-semibold ${
                      selected
                        ? "border-[var(--depth-action-fill)] bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)]"
                        : "border-[var(--depth-line)] text-[var(--depth-ink)]"
                    }`}
                  >
                    {code}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div>
            <label htmlFor="manual-sqlstate-input" className="block text-[0.8125rem] font-medium text-[var(--depth-secondary)]">
              Or enter 5-character SQLSTATE code directly
            </label>
            <input
              id="manual-sqlstate-input"
              type="text"
              maxLength={5}
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value.toUpperCase())}
              placeholder="23505"
              className="mt-1 min-h-12 w-40 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 font-mono text-sm text-[var(--depth-ink)]"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[0.8125rem] text-[var(--depth-secondary)]">Manual release:</span>
          {(["16", "17"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={lookupMajor === m}
              onClick={() => setLookupMajor(m)}
              className={`min-h-12 rounded-xl border px-3.5 text-sm font-semibold ${
                lookupMajor === m
                  ? "border-[var(--depth-action)] text-[var(--depth-action)]"
                  : "border-[var(--depth-line)] text-[var(--depth-ink)]"
              }`}
            >
              PostgreSQL {m}
            </button>
          ))}
        </div>

        {effectiveCandidate && (
          <div
            data-testid="outgoing-preview"
            className="space-y-3 rounded-xl border border-[var(--depth-source)]/40 bg-[var(--depth-canvas)] p-4"
          >
            <div className="flex items-center gap-2 text-[0.8125rem] font-semibold text-[var(--depth-source)]">
              <Eye className="h-4 w-4" aria-hidden="true" />
              <span>Preview: choose what to send</span>
            </div>
            <p className="font-mono text-sm text-[var(--depth-ink)]">
              PostgreSQL {lookupMajor} / SQLSTATE {effectiveCandidate}
            </p>
            <p className="text-[0.8125rem] text-[var(--depth-secondary)]">
              EXCLUDED: Original log paste, project label, and private notes.
            </p>
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleConfirmLookup()}
              className="min-h-12 w-full rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)] disabled:opacity-50"
            >
              {loading ? "Looking up appendix..." : `Look up ${effectiveCandidate}`}
            </button>
          </div>
        )}

        {errorMsg && (
          <p className="text-[0.875rem] text-[var(--depth-review)]">{errorMsg}</p>
        )}

        {result && (
          <div
            data-testid="condition-card"
            className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-4"
          >
            {result.hits.length === 0 ? (
              <div className="flex items-start gap-2">
                <FileWarning className="mt-0.5 h-5 w-5 shrink-0 text-[var(--depth-review)]" aria-hidden="true" />
                <p className="text-[0.9375rem] text-[var(--depth-ink)]">
                  No documented SQLSTATE condition matched in PostgreSQL {result.scope.major}.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-[var(--depth-source)]">
                    {result.finding?.label ?? `SQLSTATE ${effectiveCandidate}`}
                  </span>
                  <span className="text-xs text-[var(--depth-secondary)]">
                    PostgreSQL {result.scope.major} Appendix A
                  </span>
                </div>

                <p className="border-l-2 border-[var(--depth-source)] pl-3 text-[0.9375rem] text-[var(--depth-ink)]">
                  {result.hits[0]?.excerpt}
                </p>

                <div className="flex items-start gap-2 rounded-lg border border-[var(--depth-review)]/40 bg-[var(--depth-review)]/10 p-3 text-[0.8125rem] text-[var(--depth-ink)]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--depth-review)]" aria-hidden="true" />
                  <span>
                    The SQLSTATE code alone cannot establish which constraint, query, or application bug caused the error.
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onSaveFinding(effectiveCandidate ?? "23505", result)}
                    className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-ink)]"
                  >
                    <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                    <span>Save condition</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onExportHandoff(result.finding?.label ?? `SQLSTATE ${effectiveCandidate}`, result)
                    }
                    className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-action)]"
                  >
                    <Share2 className="h-4 w-4" aria-hidden="true" />
                    <span>Preview Markdown handoff</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
