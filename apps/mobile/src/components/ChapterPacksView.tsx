import { AlertCircle, CheckCircle2, Download, HardDrive, Search, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  DeviceStoreClient,
  InstalledChapterPackSummary,
  LocalPackSearchHit,
} from "../lib/deviceStore";
import type { SearchAdapter } from "../lib/fixtureAdapter";
import type { ChapterPackSummary, Major } from "../lib/protocol";

interface ChapterPacksViewProps {
  installedPacks: InstalledChapterPackSummary[];
  adapter: SearchAdapter | null;
  deviceStore: DeviceStoreClient;
  onRefresh: () => Promise<void>;
}

export function ChapterPacksView({
  installedPacks,
  adapter,
  deviceStore,
  onRefresh,
}: ChapterPacksViewProps) {
  const [availablePacks, setAvailablePacks] = useState<ChapterPackSummary[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [installingKey, setInstallingKey] = useState<string | null>(null);
  const [packError, setPackError] = useState<string | null>(null);

  const [searchMajor, setSearchMajor] = useState<Major | "all">("all");
  const [queryText, setQueryText] = useState("");
  const [localHits, setLocalHits] = useState<LocalPackSearchHit[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  const loadAvailable = async () => {
    if (!adapter?.fetchChapterPacks) return;
    setLoadingCatalog(true);
    setPackError(null);
    try {
      const list = await adapter.fetchChapterPacks();
      setAvailablePacks(list);
    } catch (err) {
      setPackError(err instanceof Error ? err.message : "Could not load downloadable packs.");
    } finally {
      setLoadingCatalog(false);
    }
  };

  useEffect(() => {
    void loadAvailable();
  }, [adapter]);

  const handleInstall = async (summary: ChapterPackSummary) => {
    if (!adapter?.downloadChapterPack) return;
    const key = `${summary.snapshot}:${summary.section_id}`;
    setInstallingKey(key);
    setPackError(null);
    let stageId: string | null = null;
    try {
      const pack = await adapter.downloadChapterPack(summary.snapshot, summary.section_id);
      const now = new Date().toISOString();
      stageId = await deviceStore.stageChapterPack(pack, now);
      await deviceStore.commitStagedChapterPack(stageId, now);
      await onRefresh();
    } catch (err) {
      if (stageId) {
        await deviceStore.abortStagedChapterPack(stageId);
      }
      setPackError(
        err instanceof Error ? err.message : "Pack verification failed; existing pack retained."
      );
    } finally {
      setInstallingKey(null);
    }
  };

  const handleLocalSearch = async () => {
    const trimmed = queryText.trim();
    if (!trimmed) return;
    const hits = await deviceStore.searchChapterPacksLocal(
      searchMajor === "all" ? null : searchMajor,
      trimmed,
      10
    );
    setLocalHits(hits);
    setHasSearched(true);
  };

  return (
    <section aria-label="Offline chapter packs" className="space-y-4">
      {packError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--depth-review)]/60 bg-[var(--depth-surface)] p-4 text-sm text-[var(--depth-review)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{packError}</span>
        </div>
      )}

      {/* Local Keyword Mode (F38) */}
      <div className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-[var(--depth-ink)]">
              Local keyword search
            </h2>
            <p className="mt-0.5 text-xs text-[var(--depth-secondary)]">
              Searches verified downloaded packs on this device only. No server, vector model, or generated claims run here.
            </p>
          </div>
          <span
            data-testid="local-keyword-scope-badge"
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--depth-source)]/50 bg-[var(--depth-source)]/10 px-2.5 py-1 font-mono text-xs font-semibold text-[var(--depth-source)]"
          >
            <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Offline pack · Local keyword only</span>
          </span>
        </div>

        <div className="flex flex-wrap gap-2" aria-label="Local pack release filter">
          {(["all", "16", "17"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={searchMajor === m}
              onClick={() => setSearchMajor(m)}
              className={`min-h-12 rounded-xl border px-3.5 text-sm font-semibold ${
                searchMajor === m
                  ? "border-[var(--depth-action-fill)] bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)]"
                  : "border-[var(--depth-line)] text-[var(--depth-ink)]"
              }`}
            >
              {m === "all" ? "All installed releases" : `PostgreSQL ${m}`}
            </button>
          ))}
        </div>

        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void handleLocalSearch();
          }}
        >
          <input
            type="search"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Keyword in downloaded packs (e.g. RETURNING, 23505)..."
            aria-label="Local chapter pack keyword"
            className="min-h-12 flex-1 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
          />
          <button
            type="submit"
            disabled={installedPacks.length === 0 || queryText.trim().length === 0}
            className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)] disabled:opacity-50"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            <span>Search offline pack</span>
          </button>
        </form>

        {hasSearched && (
          <div className="space-y-2.5">
            {localHits.length === 0 ? (
              <p className="text-sm text-[var(--depth-secondary)]">
                No literal keyword matches in installed chapter packs.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {localHits.map((hit) => (
                  <li
                    key={`${hit.pack_id}:${hit.chunk_id}`}
                    data-testid={`local-pack-hit-${hit.chunk_id}`}
                    className="space-y-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs text-[var(--depth-source)]">
                        Local pack · PG {hit.major} ({hit.snapshot})
                      </span>
                      <span className="font-mono text-[0.75rem] text-[var(--depth-secondary)]">
                        sha:{hit.sha256.slice(0, 12)}
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-[var(--depth-ink)]">
                      {hit.section_title} — {hit.heading}
                    </h3>
                    <p className="text-sm text-[var(--depth-ink)]">{hit.excerpt}</p>
                    <p className="break-all font-mono text-[0.75rem] text-[var(--depth-source)]">
                      {hit.source_url}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Installed Verified Packs */}
      <div className="space-y-2.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <h2 className="text-base font-semibold text-[var(--depth-ink)]">
          Installed verified packs ({installedPacks.length})
        </h2>
        {installedPacks.length === 0 ? (
          <p className="text-sm text-[var(--depth-secondary)]">
            No chapter packs installed on this device yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {installedPacks.map((pack) => (
              <li
                key={pack.id}
                data-testid={`installed-pack-${pack.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 font-mono text-xs text-[var(--depth-supported)]">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      PG {pack.major} ({pack.snapshot}) · {pack.chunk_count} sections ·{" "}
                      {(pack.size_bytes / 1024).toFixed(1)} KiB
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-sm font-semibold text-[var(--depth-ink)]">
                    {pack.title}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Remove pack ${pack.title}`}
                  onClick={() => void deviceStore.removeChapterPack(pack.id).then(onRefresh)}
                  className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--depth-line)] px-3 text-red-300"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Downloadable Signed Packs (F37) */}
      {adapter?.fetchChapterPacks && (
        <div className="space-y-2.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--depth-ink)]">
              Download signed chapter packs
            </h2>
            <button
              type="button"
              disabled={loadingCatalog}
              onClick={() => void loadAvailable()}
              className="min-h-10 rounded-lg border border-[var(--depth-line)] px-3 text-xs font-semibold text-[var(--depth-action)]"
            >
              {loadingCatalog ? "Refreshing..." : "Refresh list"}
            </button>
          </div>
          {availablePacks.length === 0 ? (
            <p className="text-xs text-[var(--depth-secondary)]">
              Connect to the DEPTH service to view signed PostgreSQL chapter packs.
            </p>
          ) : (
            <ul className="space-y-2">
              {availablePacks.map((sum) => {
                const key = `${sum.snapshot}:${sum.section_id}`;
                const busy = installingKey === key;
                return (
                  <li
                    key={key}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[var(--depth-ink)]">{sum.title}</p>
                      <p className="font-mono text-xs text-[var(--depth-secondary)]">
                        PG {sum.major} ({sum.snapshot}) · {(sum.size_bytes / 1024).toFixed(1)} KiB
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleInstall(sum)}
                      className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)] disabled:opacity-50"
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                      <span>{busy ? "Verifying..." : "Install pack"}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
