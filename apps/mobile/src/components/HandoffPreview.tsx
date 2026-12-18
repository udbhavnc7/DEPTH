import { Check, Copy, Share2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface HandoffPreviewProps {
  markdown: string;
  onClose: () => void;
}

export function HandoffPreview({ markdown, onClose }: HandoffPreviewProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);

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

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const handleShare = async () => {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "DEPTH Review Note", text: markdown });
      } catch {
        // User cancellation is neutral (ERROR_HANDLING.md)
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="handoff-preview-title"
        className="depth-sheet-enter depth-sheet-shadow depth-safe-bottom max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-[20px] border border-[var(--depth-line)] bg-[var(--depth-surface)] p-5 sm:rounded-[20px]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="handoff-preview-title" className="text-[1.375rem] font-semibold text-[var(--depth-ink)]">
              Public Markdown handoff
            </h2>
            <p className="mt-1 text-[0.8125rem] text-[var(--depth-secondary)]">
              Excluded: private notes, project labels, and raw error logs.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close handoff preview"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--depth-line)] text-[var(--depth-ink)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <pre className="mt-4 overflow-x-auto whitespace-pre-wrap rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-4 font-mono text-[0.875rem] leading-[1.35rem] text-[var(--depth-ink)]">
          <code>{markdown}</code>
        </pre>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)]"
          >
            {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            <span>{copied ? "Copied Markdown" : "Copy Markdown"}</span>
          </button>

          {typeof navigator !== "undefined" && typeof navigator.share === "function" && (
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-ink)]"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              <span>Share</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
