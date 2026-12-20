import { Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

export interface PaletteCommand {
  id: string;
  label: string;
  group: string;
  shortcut?: string;
  keywords?: string[];
  action: () => void;
}

interface CommandPaletteProps {
  commands: PaletteCommand[];
  onClose: () => void;
}

/**
 * Keyboard-first Ctrl+K / Cmd+K command palette adapted from Kokonut UI `action-search-bar`.
 */
export function CommandPalette({ commands, onClose }: CommandPaletteProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((cmd) => {
      const hay = `${cmd.label} ${cmd.group} ${(cmd.keywords ?? []).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [commands, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((idx) => (filtered.length > 0 ? (idx + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((idx) =>
          filtered.length > 0 ? (idx - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === "Enter" && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex]!.action();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeIndex, filtered, onClose]);

  const groups = useMemo(() => {
    const map = new Map<string, Array<{ cmd: PaletteCommand; index: number }>>();
    filtered.forEach((cmd, index) => {
      const bucket = map.get(cmd.group) ?? [];
      bucket.push({ cmd, index });
      map.set(cmd.group, bucket);
    });
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--depth-sheet-backdrop)] p-4 pt-[9vh] backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="depth-sheet-enter depth-sheet-shadow w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--depth-line-strong)] bg-[var(--depth-surface)]"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--depth-line)] bg-[var(--depth-pane-header)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--depth-source)]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Run a DEPTH command or switch layer..."
            aria-label="Filter commands"
            className="w-full bg-transparent text-[0.9375rem] text-[var(--depth-ink)] placeholder:text-[var(--depth-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="depth-kbd hover:border-[var(--depth-action)] hover:text-[var(--depth-ink)]"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>

        <div className="depth-scroll max-h-[68dvh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-[var(--depth-muted)]">
              No matching commands for “{query}”.
            </p>
          ) : (
            groups.map(([group, entries]) => (
              <div key={group} className="mb-1.5 last:mb-0">
                <p className="px-2.5 py-1 font-mono text-[0.68rem] font-semibold tracking-wider text-[var(--depth-muted)] uppercase">
                  {group}
                </p>
                <ul className="space-y-0.5">
                  {entries.map(({ cmd, index }) => {
                    const active = index === activeIndex;
                    return (
                      <li key={cmd.id}>
                        <button
                          type="button"
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => {
                            cmd.action();
                            onClose();
                          }}
                          className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm ${
                            active
                              ? "bg-[var(--depth-action-fill)]/22 text-[var(--depth-ink)] ring-1 ring-[var(--depth-action)]/50"
                              : "text-[var(--depth-secondary)] hover:bg-[var(--depth-surface-elevated)] hover:text-[var(--depth-ink)]"
                          }`}
                        >
                          <span className="truncate font-medium">{cmd.label}</span>
                          {cmd.shortcut && <kbd className="depth-kbd shrink-0">{cmd.shortcut}</kbd>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--depth-line)] bg-[var(--depth-pane-header)] px-4 py-2 font-mono text-[0.68rem] text-[var(--depth-muted)]">
          <span>↑↓ navigate · ↵ run · esc close</span>
          <span>DEPTH layer</span>
        </div>
      </div>
    </div>
  );
}
