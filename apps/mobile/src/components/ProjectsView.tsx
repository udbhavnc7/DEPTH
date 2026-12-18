import { Database, FolderPlus, HardDrive, Moon, Monitor, Shield, Sun, Trash2 } from "lucide-react";
import { useState } from "react";
import type { DeviceStoreClient, ProjectRecord, StorageUsage } from "../lib/deviceStore";
import type { Major } from "../lib/protocol";
import type { ThemeChoice } from "../state/useAppStore";

interface ProjectsViewProps {
  projects: ProjectRecord[];
  activeProjectId: string | null;
  activeMajor: Major | null;
  historyEnabled: boolean;
  privateSession: boolean;
  theme: ThemeChoice;
  usage: StorageUsage | null;
  deviceStore: DeviceStoreClient;
  onSelectProject: (project: ProjectRecord) => void;
  onToggleHistory: (enabled: boolean) => void;
  onTogglePrivate: (enabled: boolean) => void;
  onSelectTheme: (theme: ThemeChoice) => void;
  onOpenCatalog: () => void;
  onRefresh: () => Promise<void>;
}

export function ProjectsView({
  projects,
  activeProjectId,
  historyEnabled,
  privateSession,
  theme,
  usage,
  deviceStore,
  onSelectProject,
  onToggleHistory,
  onTogglePrivate,
  onSelectTheme,
  onOpenCatalog,
  onRefresh,
}: ProjectsViewProps) {
  const [newName, setNewName] = useState("");
  const [newMajor, setNewMajor] = useState<Major>("16");
  const [confirmErase, setConfirmErase] = useState(false);

  const handleAddProject = async () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    await deviceStore.upsertProject({
      id: `proj-${Date.now()}`,
      name: trimmed.slice(0, 80),
      major: newMajor,
      changed_at: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    });
    setNewName("");
    await onRefresh();
  };

  const handleDeleteProject = async (id: string) => {
    await deviceStore.deleteProject(id);
    await onRefresh();
  };

  const handleClearRecents = async () => {
    await deviceStore.clearRecentSearches();
    await onRefresh();
  };

  const handleEraseLibrary = async () => {
    await deviceStore.eraseLocalLibrary();
    setConfirmErase(false);
    await onRefresh();
  };

  return (
    <section aria-label="Projects and settings" className="space-y-4">
      <div className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[1.375rem] font-semibold text-[var(--depth-ink)]">
            Project profiles
          </h2>
          <button
            type="button"
            onClick={onOpenCatalog}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] px-3.5 text-sm font-semibold text-[var(--depth-action)]"
          >
            <Database className="h-4 w-4" aria-hidden="true" />
            <span>Manual catalog</span>
          </button>
        </div>

        <ul className="space-y-2">
          {projects.map((p) => {
            const active = activeProjectId === p.id;
            return (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3"
              >
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectProject(p)}
                  className="min-h-12 flex-1 text-left"
                >
                  <p className="font-semibold text-[var(--depth-ink)]">{p.name}</p>
                  <p className="text-xs text-[var(--depth-secondary)]">PostgreSQL {p.major}</p>
                </button>
                <button
                  type="button"
                  aria-label={`Delete project ${p.name}`}
                  onClick={() => void handleDeleteProject(p.id)}
                  className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--depth-line)] text-[var(--depth-secondary)]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>

        <div className="flex flex-col gap-2 pt-1 sm:flex-row">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New profile (e.g. Analytics)"
            maxLength={80}
            aria-label="New project name"
            className="min-h-12 flex-1 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
          />
          <select
            aria-label="New project PostgreSQL version"
            value={newMajor}
            onChange={(e) => setNewMajor(e.target.value as Major)}
            className="min-h-12 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
          >
            <option value="16">PostgreSQL 16</option>
            <option value="17">PostgreSQL 17</option>
          </select>
          <button
            type="button"
            onClick={() => void handleAddProject()}
            className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)]"
          >
            <FolderPlus className="h-4 w-4" aria-hidden="true" />
            <span>Add profile</span>
          </button>
        </div>
      </div>

      {/* Privacy & History */}
      <div className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <div className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-[var(--depth-supported)]" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-[var(--depth-ink)]">Privacy &amp; history</h2>
        </div>

        <label className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3.5 py-2">
          <span className="text-sm text-[var(--depth-ink)]">Save recent searches on device (opt-in)</span>
          <input
            type="checkbox"
            checked={historyEnabled}
            onChange={(e) => onToggleHistory(e.target.checked)}
            className="h-5 w-5"
          />
        </label>

        <label className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3.5 py-2">
          <span className="text-sm text-[var(--depth-ink)]">Private session (pauses recent history)</span>
          <input
            type="checkbox"
            checked={privateSession}
            onChange={(e) => onTogglePrivate(e.target.checked)}
            className="h-5 w-5"
          />
        </label>

        <div className="grid grid-cols-3 gap-2 pt-1">
          {(
            [
              { value: "dark" as const, label: "Dark", Icon: Moon },
              { value: "light" as const, label: "Light", Icon: Sun },
              { value: "system" as const, label: "System", Icon: Monitor },
            ] as const
          ).map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              aria-pressed={theme === value}
              onClick={() => onSelectTheme(value)}
              className={`inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-medium ${
                theme === value
                  ? "border-[var(--depth-action)] text-[var(--depth-action)]"
                  : "border-[var(--depth-line)] text-[var(--depth-ink)]"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Storage & Erasure (F25) */}
      <div className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <div className="flex items-center gap-2">
          <HardDrive className="h-5 w-5 text-[var(--depth-source)]" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-[var(--depth-ink)]">Local storage</h2>
        </div>

        <p className="text-sm text-[var(--depth-secondary)]">
          {usage
            ? `${usage.decision_count} saved decisions · ${usage.recent_count} recent searches · ${(
                usage.used_bytes / 1024
              ).toFixed(1)} KiB of 50 MB limit`
            : "Local SQLite library"}
        </p>
        <p className="text-xs text-[var(--depth-secondary)]">
          Data stays on this device without cloud accounts. Uninstalling or losing the device removes local saves unless exported.
        </p>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleClearRecents()}
            className="min-h-12 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-ink)]"
          >
            Clear recent searches
          </button>

          {!confirmErase ? (
            <button
              type="button"
              onClick={() => setConfirmErase(true)}
              className="min-h-12 rounded-xl border border-[var(--depth-review)]/50 px-4 text-sm font-semibold text-[var(--depth-review)]"
            >
              Erase local library
            </button>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleEraseLibrary()}
                className="min-h-12 rounded-xl bg-[var(--depth-review)] px-4 text-sm font-semibold text-black"
              >
                Confirm erase all local data
              </button>
              <button
                type="button"
                onClick={() => setConfirmErase(false)}
                className="min-h-12 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-medium text-[var(--depth-ink)]"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
