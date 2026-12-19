import { invoke } from "@tauri-apps/api/core";
import { Check, Copy, ExternalLink, WrapText, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { isTauriRuntime } from "../lib/apiAdapter";
import { isValidPgDocUrl, type Hit, type Scope } from "../lib/protocol";

interface PassageSheetProps {
  hit: Hit;
  scope: Scope;
  capturedAt: string;
  isFixture: boolean;
  onClose: () => void;
  onOpenExternal?: (url: string) => void;
}

export function PassageSheet({
  hit,
  scope,
  capturedAt,
  isFixture,
  onClose,
  onOpenExternal,
}: PassageSheetProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [wrapText, setWrapText] = useState(true);
  const [copied, setCopied] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const isOnline = typeof navigator === "undefined" ? true : navigator.onLine;
  const safeUrl = isValidPgDocUrl(hit.url, scope.major);

  useEffect(() => {
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleCopy = async () => {
    const formatted = `[PostgreSQL ${scope.major} · ${hit.heading}]\n${hit.excerpt}\nSource: ${hit.url}`;
    try {
      await navigator.clipboard?.writeText(formatted);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const handleOpenSource = async () => {
    if (!safeUrl) {
      setUrlError("Blocked unverified manual link.");
      return;
    }
    if (!isOnline) {
      setUrlError("Offline: official upstream link requires connectivity.");
      return;
    }
    setUrlError(null);
    let verifiedUrl = hit.url;
    if (isTauriRuntime()) {
      try {
        verifiedUrl = await invoke<string>("validate_official_source_url", { url: hit.url });
      } catch (err) {
        setUrlError(err instanceof Error ? err.message : "Blocked unverified manual link.");
        return;
      }
    }
    if (onOpenExternal) {
      onOpenExternal(verifiedUrl);
    } else {
      window.open(verifiedUrl, "_blank", "noopener,noreferrer");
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
        aria-labelledby="passage-sheet-title"
        className="depth-sheet-enter depth-sheet-shadow depth-safe-bottom max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-t-[20px] border border-[var(--depth-line)] bg-[var(--depth-surface)] p-5 sm:rounded-[20px]"
      >
        <div className="depth-grab-handle sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-[var(--depth-source)]/40 bg-[var(--depth-source)]/10 px-2 py-0.5 font-mono text-[0.75rem] font-semibold text-[var(--depth-source)]">
                PostgreSQL {scope.major}
              </span>
              <span className="font-mono text-[0.8125rem] text-[var(--depth-secondary)]">
                {scope.snapshot}
              </span>
              {isFixture && (
                <span className="rounded-md border border-[var(--depth-review)]/50 bg-[var(--depth-review)]/15 px-2 py-0.5 font-mono text-[0.75rem] font-semibold text-[var(--depth-review)]">
                  FIXTURE
                </span>
              )}
            </div>
            <h2
              id="passage-sheet-title"
              className="mt-2 text-[1.375rem] leading-[1.75rem] font-semibold text-[var(--depth-ink)]"
            >
              {hit.heading}
            </h2>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close source passage"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--depth-line)] text-[var(--depth-ink)] hover:border-[var(--depth-action)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-1 text-[0.8125rem] leading-[1.125rem] text-[var(--depth-secondary)]">
          Captured {capturedAt} · Bytes {hit.start_byte}–{hit.end_byte}
        </p>

        <div className="depth-highlight-pulse mt-4 rounded-xl border border-[var(--depth-line)] border-l-[3px] border-l-[var(--depth-source)] bg-[var(--depth-excerpt-bg)] p-4">
          <pre
            className={`font-mono text-[0.9375rem] leading-[1.375rem] text-[var(--depth-ink)] ${
              wrapText ? "whitespace-pre-wrap break-words" : "overflow-x-auto whitespace-pre"
            }`}
          >
            <code>{hit.excerpt}</code>
          </pre>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setWrapText((v) => !v)}
            aria-pressed={wrapText}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-medium text-[var(--depth-ink)]"
          >
            <WrapText className="h-4 w-4" aria-hidden="true" />
            <span>{wrapText ? "Wrap: On" : "Wrap: Off"}</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-medium text-[var(--depth-ink)]"
          >
            {copied ? (
              <Check className="h-4 w-4 text-[var(--depth-supported)]" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{copied ? "Copied" : "Copy excerpt"}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenSource}
            disabled={!isOnline || !safeUrl}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)] disabled:opacity-50"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            <span>Open official manual</span>
          </button>
        </div>

        {!isOnline && (
          <p className="mt-2 text-[0.8125rem] text-[var(--depth-review)]">
            Offline: upstream manual opening is disabled. Saved evidence remains readable.
          </p>
        )}
        {urlError && (
          <p className="mt-2 text-[0.8125rem] text-[var(--depth-review)]">{urlError}</p>
        )}

        <p className="mt-4 break-all font-mono text-[0.75rem] text-[var(--depth-secondary)]">
          {hit.url}
        </p>
      </div>
    </div>
  );
}
