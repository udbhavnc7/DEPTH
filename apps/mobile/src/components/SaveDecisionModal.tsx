import { BookmarkCheck, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CollectionRecord } from "../lib/deviceStore";

interface SaveDecisionModalProps {
  defaultTitle: string;
  collections: CollectionRecord[];
  onSave: (title: string, selectedCollections: string[]) => Promise<void>;
  onClose: () => void;
}

export function SaveDecisionModal({
  defaultTitle,
  collections,
  onSave,
  onClose,
}: SaveDecisionModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(defaultTitle.slice(0, 120));
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const toggleCollection = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setErrorMsg("Enter a title for this saved decision.");
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await onSave(trimmed, selectedIds);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save offline decision.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-decision-title"
        className="depth-sheet-enter depth-sheet-shadow depth-safe-bottom w-full max-w-md space-y-4 rounded-t-[20px] border border-[var(--depth-line)] bg-[var(--depth-surface)] p-5 sm:rounded-[20px]"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="save-decision-title" className="text-[1.375rem] font-semibold text-[var(--depth-ink)]">
            Save decision offline
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close save dialog"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--depth-line)] text-[var(--depth-ink)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div>
          <label htmlFor="decision-title-input" className="block text-[0.8125rem] font-medium text-[var(--depth-secondary)]">
            Decision title
          </label>
          <input
            id="decision-title-input"
            ref={inputRef}
            type="text"
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1.5 min-h-12 w-full rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3.5 text-[1rem] text-[var(--depth-ink)]"
          />
        </div>

        {collections.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="text-[0.8125rem] font-medium text-[var(--depth-secondary)]">
              Collections (optional)
            </legend>
            <div className="flex flex-wrap gap-2">
              {collections.map((col) => {
                const checked = selectedIds.includes(col.id);
                return (
                  <button
                    key={col.id}
                    type="button"
                    aria-pressed={checked}
                    onClick={() => toggleCollection(col.id)}
                    className={`min-h-12 rounded-xl border px-3.5 text-sm font-medium ${
                      checked
                        ? "border-[var(--depth-action-fill)] bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)]"
                        : "border-[var(--depth-line)] text-[var(--depth-ink)]"
                    }`}
                  >
                    {col.name}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        {errorMsg && (
          <p className="text-[0.875rem] text-[var(--depth-review)]">{errorMsg}</p>
        )}

        <div className="flex gap-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)] disabled:opacity-50"
          >
            <BookmarkCheck className="h-4 w-4" aria-hidden="true" />
            <span>{saving ? "Saving..." : "Save to device"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
