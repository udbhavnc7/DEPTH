import { Database, FolderPlus, HardDrive, Layers, Moon, Monitor, Shield, Sun, Trash2 } from "lucide-react";
import { useState } from "react";
import type { DeviceStoreClient, ProjectRecord, StorageUsage } from "../lib/deviceStore";
import type { Major } from "../lib/protocol";
import {
  defaultCatalogGates,
  isCatalogGateApproved,
  type CatalogApprovalGate,
  type ProjectProductProfile,
} from "../lib/r3Governance";
import type { ThemeChoice } from "../state/useAppStore";
import { ManifestHintsPanel } from "./ManifestHintsPanel";

interface ProjectsViewProps {
  projects: ProjectRecord[];
  activeProjectId: string | null;
  activeMajor: Major | null;
  productProfiles?: ProjectProductProfile[];
  catalogGates?: CatalogApprovalGate[];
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
  activeMajor,
  productProfiles = [],
  catalogGates,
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
  const [profileError, setProfileError] = useState<string | null>(null);

  const gates = catalogGates ?? defaultCatalogGates();
  const approvedGates = gates.filter((g) => isCatalogGateApproved(g));
  const targetProject =
    projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;
  const activeProductProfile = targetProject
    ? productProfiles.find((p) => p.project_id === targetProject.id)
    : undefined;
  const selectedProduct = activeProductProfile?.product ?? "postgresql";
  const selectedProductGate =
    approvedGates.find((g) => g.product === selectedProduct) ?? approvedGates[0];
  const allowedVersions = selectedProductGate?.allowed_versions ?? ["16", "17"];
  const selectedVersion =
    activeProductProfile && allowedVersions.includes(activeProductProfile.selected_version)
      ? activeProductProfile.selected_version
      : selectedProduct === "postgresql" && activeMajor && allowedVersions.includes(activeMajor)
      ? activeMajor
      : allowedVersions[0] ?? "16";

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

  const handleSwitchProduct = async (nextProduct: string) => {
    if (!targetProject) return;
    setProfileError(null);
    const gate = gates.find((g) => g.product === nextProduct);
    if (!gate || !isCatalogGateApproved(gate)) {
      setProfileError(
        `Catalog '${nextProduct}' is unapproved until license, parser, and benchmark gates pass.`
      );
      return;
    }
    const defaultVer = gate.allowed_versions[0] ?? "16";
    const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    await deviceStore.setProjectProductProfile(targetProject.id, nextProduct, defaultVer, now);
    await onRefresh();
  };

  const handleSelectProductVersion = async (nextVersion: string) => {
    if (!targetProject) return;
    setProfileError(null);
    const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    try {
      await deviceStore.setProjectProductProfile(
        targetProject.id,
        selectedProduct,
        nextVersion,
        now
      );
      await onRefresh();
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "Could not update version profile.");
    }
  };

  return (
    <section aria-label="Projects and settings" className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
      <div className="depth-card depth-card-accent min-w-0 space-y-3 overflow-hidden p-4">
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

        <div className="flex flex-col gap-2 pt-1">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New profile (e.g. Analytics)"
            maxLength={80}
            aria-label="New project name"
            className="min-h-12 w-full min-w-0 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
          />
          <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
            <select
              aria-label="New project PostgreSQL version"
              value={newMajor}
              onChange={(e) => setNewMajor(e.target.value as Major)}
              className="min-h-12 w-full min-w-0 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
            >
              <option value="16">PostgreSQL 16</option>
              <option value="17">PostgreSQL 17</option>
            </select>
            <button
              type="button"
              onClick={() => void handleAddProject()}
              className="depth-press inline-flex min-h-12 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--depth-action-ink)]"
            >
              <FolderPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Add profile</span>
            </button>
          </div>
        </div>

        {targetProject && (
          <div className="min-w-0 space-y-2.5 border-t border-[var(--depth-line)] pt-3">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 shrink-0 text-[var(--depth-source)]" aria-hidden="true" />
              <h3 className="truncate text-sm font-semibold text-[var(--depth-ink)]">
                Multi-product profile for {targetProject.name}
              </h3>
            </div>
            <div className="grid grid-cols-1 gap-2 min-w-0 2xl:grid-cols-2">
              <select
                aria-label="Project product technology"
                value={selectedProduct}
                onChange={(e) => void handleSwitchProduct(e.target.value)}
                className="min-h-12 w-full min-w-0 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
              >
                {gates.map((g) => (
                  <option
                    key={g.catalog_id}
                    value={g.product}
                    disabled={!isCatalogGateApproved(g)}
                  >
                    {g.display_name}
                    {!isCatalogGateApproved(g) ? " (unapproved)" : ""}
                  </option>
                ))}
              </select>

              <select
                aria-label="Allowed versions for selected product"
                value={selectedVersion}
                onChange={(e) => void handleSelectProductVersion(e.target.value)}
                className="min-h-12 w-full min-w-0 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
              >
                {allowedVersions.map((ver) => (
                  <option key={ver} value={ver}>
                    {selectedProduct} {ver}
                  </option>
                ))}
              </select>
            </div>
            {profileError && (
              <p role="alert" className="text-xs text-[var(--depth-review)]">
                {profileError}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Local Manifest Hints (F42) */}
      <ManifestHintsPanel
        onApplySuggestion={async (s) => {
          if (!targetProject) return;
          const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
          await deviceStore.setProjectProductProfile(
            targetProject.id,
            s.product,
            s.version,
            now
          );
          if (s.product === "postgresql" && (s.version === "16" || s.version === "17")) {
            await deviceStore.upsertProject({
              ...targetProject,
              major: s.version,
              changed_at: now,
            });
          }
          await onRefresh();
        }}
      />

      {/* Privacy & History */}
      <div className="depth-card min-w-0 space-y-3 overflow-hidden p-4">
        <div className="flex items-center gap-2">
          <Shield className="h-5 w-5 shrink-0 text-[var(--depth-supported)]" aria-hidden="true" />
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
      <div className="depth-card min-w-0 space-y-3 overflow-hidden p-4">
        <div className="flex items-center gap-2">
          <HardDrive className="h-5 w-5 shrink-0 text-[var(--depth-source)]" aria-hidden="true" />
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
