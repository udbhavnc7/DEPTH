import { Moon, Sun, Monitor, X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { Major } from "../lib/protocol";
import type { ThemeChoice } from "../state/useAppStore";

interface ScopeSheetProps {
  activeMajor: Major | null;
  profileName: string | null;
  theme: ThemeChoice;
  onSelectScope: (major: Major, profileName: string | null) => void;
  onSelectTheme: (theme: ThemeChoice) => void;
  onClose: () => void;
}

export function ScopeSheet({
  activeMajor,
  profileName,
  theme,
  onSelectScope,
  onSelectTheme,
  onClose,
}: ScopeSheetProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="scope-sheet-title"
        className="depth-sheet-enter depth-sheet-shadow depth-safe-bottom w-full max-w-md rounded-t-[20px] border border-[var(--depth-line)] bg-[var(--depth-surface)] p-5 sm:rounded-[20px]"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="scope-sheet-title" className="text-[1.375rem] font-semibold text-[var(--depth-ink)]">
            Scope &amp; display
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close scope settings"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--depth-line)] text-[var(--depth-ink)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 space-y-2">
          <p className="text-[0.8125rem] font-medium text-[var(--depth-secondary)]">
            PostgreSQL manual release
          </p>
          {(
            [
              { major: "16" as const, label: "PostgreSQL 16", subtitle: "Production profile · 16" },
              { major: "17" as const, label: "PostgreSQL 17", subtitle: "Staging profile · 17" },
            ] as const
          ).map((item) => {
            const selected = activeMajor === item.major;
            return (
              <button
                key={item.major}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  onSelectScope(
                    item.major,
                    item.major === "16" ? "Production" : profileName === "Production" ? "Staging" : profileName
                  );
                  onClose();
                }}
                className={`flex min-h-12 w-full items-center justify-between rounded-xl border px-4 py-3 text-left ${
                  selected
                    ? "border-[var(--depth-action-fill)] bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)]"
                    : "border-[var(--depth-line)] text-[var(--depth-ink)]"
                }`}
              >
                <span className="font-semibold">{item.label}</span>
                <span className="text-[0.8125rem] opacity-85">{item.subtitle}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-5 space-y-2">
          <p className="text-[0.8125rem] font-medium text-[var(--depth-secondary)]">Theme</p>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { value: "dark" as const, label: "Dark", Icon: Moon },
                { value: "light" as const, label: "Light", Icon: Sun },
                { value: "system" as const, label: "System", Icon: Monitor },
              ] as const
            ).map(({ value, label, Icon }) => {
              const selected = theme === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectTheme(value)}
                  className={`inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-medium ${
                    selected
                      ? "border-[var(--depth-action)] text-[var(--depth-action)]"
                      : "border-[var(--depth-line)] text-[var(--depth-ink)]"
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
