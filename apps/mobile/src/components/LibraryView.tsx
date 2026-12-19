import {
  AlertCircle,
  BookOpen,
  FolderPlus,
  RefreshCw,
  Search,
  Share2,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  collectChangedDecisions,
  type CollectionRecord,
  type DeviceStoreClient,
  type InstalledChapterPackSummary,
  type InvestigationRecord,
  type RecallCardRecord,
  type ReviewRunRecord,
  type SavedDecision,
} from "../lib/deviceStore";
import type { SearchAdapter } from "../lib/fixtureAdapter";
import type { Catalog, Hit, Major, Results, Scope } from "../lib/protocol";
import { buildPublicHandoffMarkdownLocal } from "../lib/deviceStore";
import { ChapterPacksView } from "./ChapterPacksView";
import { InvestigationsView } from "./InvestigationsView";
import { RecallView } from "./RecallView";
import { TeamCollectionView } from "./TeamCollectionView";
import { UpgradeWorkspace } from "./UpgradeWorkspace";
import type { TeamSpaceClient } from "../lib/r3Governance";

interface LibraryViewProps {
  decisions: SavedDecision[];
  collections: CollectionRecord[];
  reviewRuns?: ReviewRunRecord[];
  investigations?: InvestigationRecord[];
  recallCards?: RecallCardRecord[];
  installedPacks?: InstalledChapterPackSummary[];
  teamClient?: TeamSpaceClient;
  catalog: Catalog | null;
  adapter: SearchAdapter | null;
  deviceStore: DeviceStoreClient;
  scopeForMajor: (major: Major) => Scope;
  onRefresh: () => Promise<void>;
  onRefreshCatalog?: () => Promise<void>;
  onOpenEvidence: (hit: Hit, scope: Scope, capturedAt: string, triggerEl: HTMLButtonElement) => void;
  onOpenHandoff: (markdown: string) => void;
  onConfirmFollowUp?: (major: Major, questionText: string) => void;
}

export function LibraryView({
  decisions,
  collections,
  reviewRuns = [],
  investigations = [],
  recallCards = [],
  installedPacks = [],
  teamClient,
  catalog,
  adapter,
  deviceStore,
  scopeForMajor,
  onRefresh,
  onRefreshCatalog,
  onOpenEvidence,
  onOpenHandoff,
  onConfirmFollowUp,
}: LibraryViewProps) {
  const [subView, setSubView] = useState<
    "decisions" | "review" | "inbox" | "investigations" | "recall" | "packs" | "team"
  >("decisions");
  const [filterText, setFilterText] = useState("");
  const [majorFilter, setMajorFilter] = useState<Major | "all">("all");
  const [collectionFilter, setCollectionFilter] = useState<string | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newCollectionName, setNewCollectionName] = useState("");

  const readySnapshots = useMemo(() => {
    const map = new Map<Major, string>();
    for (const entry of catalog?.entries ?? []) {
      if (entry.state === "ready") {
        map.set(entry.scope.major, entry.scope.snapshot);
      }
    }
    return map;
  }, [catalog]);

  const filtered = useMemo(() => {
    const needle = filterText.trim().toLowerCase();
    return decisions.filter((d) => {
      if (majorFilter !== "all" && !d.captures.some((c) => c.major === majorFilter)) return false;
      if (collectionFilter !== "all" && !d.collection_ids.includes(collectionFilter)) return false;
      if (!needle) return true;
      if (d.title.toLowerCase().includes(needle)) return true;
      return d.captures.some((c) =>
        c.evidence.some((e) => e.excerpt.toLowerCase().includes(needle))
      );
    });
  }, [collectionFilter, decisions, filterText, majorFilter]);

  const changedCount = useMemo(
    () => collectChangedDecisions(decisions, catalog).length,
    [catalog, decisions]
  );

  const selectedDecision = decisions.find((d) => d.id === selectedId) ?? null;

  const handleCreateCollection = async () => {
    const trimmed = newCollectionName.trim();
    if (!trimmed) return;
    await deviceStore.createCollection(`col-${Date.now()}`, trimmed);
    setNewCollectionName("");
    await onRefresh();
  };

  if (selectedDecision && subView === "decisions") {
    return (
      <DecisionDetail
        decision={selectedDecision}
        collections={collections}
        readySnapshots={readySnapshots}
        adapter={adapter}
        deviceStore={deviceStore}
        scopeForMajor={scopeForMajor}
        onBack={() => setSelectedId(null)}
        onRefresh={onRefresh}
        onOpenEvidence={onOpenEvidence}
        onOpenHandoff={onOpenHandoff}
      />
    );
  }

  return (
    <section aria-label="Saved offline library" className="space-y-4">
      <div
        className="depth-tab-rail flex gap-1.5 overflow-x-auto rounded-xl border border-[var(--depth-line)] bg-[var(--depth-excerpt-bg)] p-1.5"
        role="tablist"
        aria-label="Library sections"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subView === "decisions"}
          onClick={() => setSubView("decisions")}
          className={`depth-press shrink-0 min-h-12 rounded-lg px-3.5 text-sm font-semibold whitespace-nowrap ${
            subView === "decisions"
              ? "bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)] shadow-sm"
              : "text-[var(--depth-secondary)] hover:bg-[var(--depth-surface-elevated)] hover:text-[var(--depth-ink)]"
          }`}
        >
          Decisions ({decisions.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === "review"}
          onClick={() => setSubView("review")}
          className={`depth-press shrink-0 min-h-12 rounded-lg px-3.5 text-sm font-semibold whitespace-nowrap ${
            subView === "review"
              ? "bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)] shadow-sm"
              : "text-[var(--depth-secondary)] hover:bg-[var(--depth-surface-elevated)] hover:text-[var(--depth-ink)]"
          }`}
        >
          Upgrade Review ({reviewRuns.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === "inbox"}
          onClick={() => setSubView("inbox")}
          className={`depth-press shrink-0 min-h-12 rounded-lg px-3.5 text-sm font-semibold whitespace-nowrap ${
            subView === "inbox"
              ? "bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)] shadow-sm"
              : "text-[var(--depth-secondary)] hover:bg-[var(--depth-surface-elevated)] hover:text-[var(--depth-ink)]"
          }`}
        >
          Change Inbox ({changedCount})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === "investigations"}
          onClick={() => setSubView("investigations")}
          className={`depth-press shrink-0 min-h-12 rounded-lg px-3.5 text-sm font-semibold whitespace-nowrap ${
            subView === "investigations"
              ? "bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)] shadow-sm"
              : "text-[var(--depth-secondary)] hover:bg-[var(--depth-surface-elevated)] hover:text-[var(--depth-ink)]"
          }`}
        >
          Investigations ({investigations.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === "recall"}
          onClick={() => setSubView("recall")}
          className={`depth-press shrink-0 min-h-12 rounded-lg px-3.5 text-sm font-semibold whitespace-nowrap ${
            subView === "recall"
              ? "bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)] shadow-sm"
              : "text-[var(--depth-secondary)] hover:bg-[var(--depth-surface-elevated)] hover:text-[var(--depth-ink)]"
          }`}
        >
          Recall ({recallCards.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === "packs"}
          onClick={() => setSubView("packs")}
          className={`depth-press shrink-0 min-h-12 rounded-lg px-3.5 text-sm font-semibold whitespace-nowrap ${
            subView === "packs"
              ? "bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)] shadow-sm"
              : "text-[var(--depth-secondary)] hover:bg-[var(--depth-surface-elevated)] hover:text-[var(--depth-ink)]"
          }`}
        >
          Offline Packs ({installedPacks.length})
        </button>
        {teamClient && (
          <button
            type="button"
            role="tab"
            aria-selected={subView === "team"}
            onClick={() => setSubView("team")}
            className={`depth-press shrink-0 min-h-12 rounded-lg px-3.5 text-sm font-semibold whitespace-nowrap ${
              subView === "team"
                ? "bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)] shadow-sm"
                : "text-[var(--depth-secondary)] hover:bg-[var(--depth-surface-elevated)] hover:text-[var(--depth-ink)]"
            }`}
          >
            Team
          </button>
        )}
      </div>

      {subView === "review" || subView === "inbox" ? (
        <UpgradeWorkspace
          mode={subView === "inbox" ? "inbox" : "review"}
          decisions={decisions}
          runs={reviewRuns}
          catalog={catalog}
          adapter={adapter}
          deviceStore={deviceStore}
          scopeForMajor={scopeForMajor}
          onRefresh={onRefresh}
          {...(onRefreshCatalog ? { onRefreshCatalog } : {})}
          onOpenHandoff={onOpenHandoff}
          onStageFromInbox={() => setSubView("review")}
        />
      ) : subView === "investigations" ? (
        <InvestigationsView
          investigations={investigations}
          decisions={decisions}
          deviceStore={deviceStore}
          onRefresh={onRefresh}
          onConfirmFollowUp={(major, questionText) => {
            onConfirmFollowUp?.(major, questionText);
          }}
        />
      ) : subView === "recall" ? (
        <RecallView
          cards={recallCards}
          decisions={decisions}
          catalog={catalog}
          deviceStore={deviceStore}
          onRefresh={onRefresh}
        />
      ) : subView === "packs" ? (
        <ChapterPacksView
          installedPacks={installedPacks}
          adapter={adapter}
          deviceStore={deviceStore}
          onRefresh={onRefresh}
        />
      ) : subView === "team" && teamClient ? (
        <TeamCollectionView decisions={decisions} teamClient={teamClient} />
      ) : (
        <>
      <div className="depth-card depth-card-accent space-y-3 p-4">
        <div>
          <label htmlFor="library-filter-input" className="block text-[0.8125rem] font-medium text-[var(--depth-secondary)]">
            Search saved decisions offline
          </label>
          <div className="relative mt-1.5">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[var(--depth-secondary)]" aria-hidden="true" />
            <input
              id="library-filter-input"
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter by title or excerpt..."
              className="min-h-12 w-full rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] pl-9 pr-4 text-[0.9375rem] text-[var(--depth-ink)]"
            />
          </div>
        </div>

        <div
          className="grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-excerpt-bg)] p-1"
          aria-label="Filter by release"
        >
          {(["all", "16", "17"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={majorFilter === m}
              onClick={() => setMajorFilter(m)}
              className={`depth-press min-h-12 rounded-lg px-1.5 text-xs font-semibold whitespace-nowrap ${
                majorFilter === m
                  ? "bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)] shadow-sm"
                  : "text-[var(--depth-secondary)] hover:bg-[var(--depth-surface-elevated)] hover:text-[var(--depth-ink)]"
              }`}
            >
              {m === "all" ? "All releases" : `PostgreSQL ${m}`}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2" aria-label="Filter by collection">
          <button
            type="button"
            aria-pressed={collectionFilter === "all"}
            onClick={() => setCollectionFilter("all")}
            className={`min-h-10 rounded-lg border px-3 text-xs font-medium ${
              collectionFilter === "all"
                ? "border-[var(--depth-action)] text-[var(--depth-action)]"
                : "border-[var(--depth-line)] text-[var(--depth-secondary)]"
            }`}
          >
            All collections
          </button>
          {collections.map((col) => (
            <button
              key={col.id}
              type="button"
              aria-pressed={collectionFilter === col.id}
              onClick={() => setCollectionFilter(col.id)}
              className={`min-h-10 rounded-lg border px-3 text-xs font-medium ${
                collectionFilter === col.id
                  ? "border-[var(--depth-action)] text-[var(--depth-action)]"
                  : "border-[var(--depth-line)] text-[var(--depth-secondary)]"
              }`}
            >
              {col.name}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={newCollectionName}
            onChange={(e) => setNewCollectionName(e.target.value)}
            placeholder="New collection name..."
            maxLength={80}
            aria-label="New collection name"
            className="min-h-12 flex-1 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
          />
          <button
            type="button"
            onClick={() => void handleCreateCollection()}
            className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] px-3.5 text-sm font-medium text-[var(--depth-ink)]"
          >
            <FolderPlus className="h-4 w-4" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-5 text-[0.9375rem] text-[var(--depth-secondary)]">
          {decisions.length === 0
            ? "No saved decisions yet. Search or compare releases, then save proof to keep it offline."
            : "No saved decisions match the current filter."}
        </div>
      ) : (
        <ul className="space-y-3">
          {filtered.map((d) => {
            const hasNewer = d.captures.some((c) => {
              const latest = readySnapshots.get(c.major);
              return latest !== undefined && latest !== c.snapshot;
            });
            return (
              <li
                key={d.id}
                className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-[var(--depth-source)]">
                    PostgreSQL {d.captures.map((c) => c.major).join(" + ")}
                  </span>
                  {hasNewer && (
                    <span
                      data-testid="newer-snapshot-badge"
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--depth-review)]/50 bg-[var(--depth-review)]/15 px-2 py-0.5 text-xs font-semibold text-[var(--depth-review)]"
                    >
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Newer snapshot available</span>
                    </span>
                  )}
                </div>

                <h3 className="mt-1.5 text-lg font-semibold text-[var(--depth-ink)]">{d.title}</h3>
                <p className="mt-1 text-[0.875rem] text-[var(--depth-secondary)]">
                  {d.captures.length} {d.captures.length === 1 ? "capture" : "captures"} · Saved{" "}
                  {d.saved_at}
                  {d.prior_id ? " · Linked revision" : ""}
                </p>

                <button
                  type="button"
                  onClick={() => setSelectedId(d.id)}
                  className="mt-3 inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-action)]"
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  <span>Open saved decision</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
        </>
      )}
    </section>
  );
}

interface DecisionDetailProps {
  decision: SavedDecision;
  collections: CollectionRecord[];
  readySnapshots: Map<Major, string>;
  adapter: SearchAdapter | null;
  deviceStore: DeviceStoreClient;
  scopeForMajor: (major: Major) => Scope;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onOpenEvidence: (hit: Hit, scope: Scope, capturedAt: string, triggerEl: HTMLButtonElement) => void;
  onOpenHandoff: (markdown: string) => void;
}

function DecisionDetail({
  decision,
  collections,
  readySnapshots,
  adapter,
  deviceStore,
  scopeForMajor,
  onBack,
  onRefresh,
  onOpenEvidence,
  onOpenHandoff,
}: DecisionDetailProps) {
  const [noteBody, setNoteBody] = useState(decision.note ?? "");
  const [noteSavedMsg, setNoteSavedMsg] = useState<string | null>(null);
  const [recheckTarget, setRecheckTarget] = useState<Major>("17");
  const [recheckPreviewOpen, setRecheckPreviewOpen] = useState(false);
  const [recheckResult, setRecheckResult] = useState<Results | null>(null);
  const [recheckBusy, setRecheckBusy] = useState(false);

  const handleSaveNote = async () => {
    await deviceStore.updateDecisionNote(decision.id, noteBody, new Date().toISOString().replace(/\.\d+Z$/, "Z"));
    await onRefresh();
    setNoteSavedMsg("Note saved on this device.");
  };

  const handleToggleCollection = async (colId: string) => {
    const isMember = decision.collection_ids.includes(colId);
    await deviceStore.setCollectionMembership(colId, decision.id, !isMember);
    await onRefresh();
  };

  const handleRunRecheck = async () => {
    if (!adapter) return;
    setRecheckBusy(true);
    try {
      const scope = scopeForMajor(recheckTarget);
      const res = await adapter.search({
        scope,
        mode: decision.mode,
        text: decision.question,
        limit: 5,
        trace: false,
      });
      setRecheckResult(res);
    } finally {
      setRecheckBusy(false);
    }
  };

  const handleSaveLinkedRevision = async () => {
    if (!recheckResult || recheckResult.hits.length === 0) return;
    const hit = recheckResult.hits[0]!;
    const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    await deviceStore.saveDecision({
      id: `dec-${Date.now()}`,
      save_key: `key-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      project_id: decision.project_id,
      prior_id: decision.id,
      title: `${decision.title} (PG ${recheckResult.scope.major} recheck)`,
      question: decision.question,
      mode: decision.mode,
      saved_at: now,
      captures: [
        {
          side: 0,
          major: recheckResult.scope.major,
          snapshot: recheckResult.scope.snapshot,
          captured_at: recheckResult.captured_at,
          finding: recheckResult.finding?.label ?? hit.heading,
          predicate: recheckResult.finding?.predicate ?? null,
          verdict: recheckResult.finding?.value ?? "unknown",
          evidence: [
            {
              chunk_id: hit.chunk_id,
              heading: hit.heading,
              source_url: hit.url,
              excerpt: hit.excerpt,
              start_byte: hit.start_byte,
              end_byte: hit.end_byte,
              sha256: hit.chunk_sha256,
            },
          ],
        },
      ],
      collection_ids: decision.collection_ids,
    });
    setRecheckResult(null);
    setRecheckPreviewOpen(false);
    await onRefresh();
  };

  const handleExport = () => {
    const md = buildPublicHandoffMarkdownLocal({
      summary_heading: decision.captures[0]?.finding || "PostgreSQL reference finding",
      captures: decision.captures.map((c) => ({
        major: c.major,
        heading: c.evidence[0]?.heading ?? "Documentation",
        source_url: c.evidence[0]?.source_url ?? `https://www.postgresql.org/docs/${c.major}/index.html`,
        finding: c.finding,
        captured_at: c.captured_at,
      })),
    });
    onOpenHandoff(md);
  };

  const handleDelete = async () => {
    await deviceStore.deleteDecision(decision.id);
    await onRefresh();
    onBack();
  };

  return (
    <section aria-label="Saved decision detail" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="min-h-12 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-medium text-[var(--depth-ink)]"
        >
          Back to library
        </button>

        <button
          type="button"
          onClick={() => void handleDelete()}
          className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-review)]/50 px-3.5 text-sm font-medium text-[var(--depth-review)]"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          <span>Delete</span>
        </button>
      </div>

      <div className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <h2 className="text-[1.375rem] font-semibold text-[var(--depth-ink)]">{decision.title}</h2>
        <p className="mt-1 text-[0.9375rem] text-[var(--depth-secondary)]">{decision.question}</p>
        <p className="mt-1 font-mono text-xs text-[var(--depth-secondary)]">
          Saved offline {decision.saved_at}
          {decision.prior_id ? ` · Revision of ${decision.prior_id}` : ""}
        </p>
      </div>

      {decision.captures.map((cap) => {
        const latestSnap = readySnapshots.get(cap.major);
        const outdated = latestSnap !== undefined && latestSnap !== cap.snapshot;
        const firstEv = cap.evidence[0];
        return (
          <article
            key={`${cap.side}-${cap.major}`}
            className="space-y-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-[var(--depth-source)]">
                PostgreSQL {cap.major} · {cap.snapshot}
              </span>
              <span className="text-xs text-[var(--depth-secondary)]">
                Captured {cap.captured_at}
              </span>
            </div>
            {outdated && (
              <p className="text-xs font-semibold text-[var(--depth-review)]">
                Newer snapshot ({latestSnap}) available. Original excerpt preserved below.
              </p>
            )}
            <p className="font-semibold text-[var(--depth-ink)]">{cap.finding}</p>
            {firstEv && (
              <>
                <p className="border-l-2 border-[var(--depth-source)] pl-3 text-[0.9375rem] text-[var(--depth-ink)]">
                  {firstEv.excerpt}
                </p>
                <button
                  type="button"
                  onClick={(e) =>
                    onOpenEvidence(
                      {
                        chunk_id: firstEv.chunk_id,
                        rank: 1,
                        heading: firstEv.heading,
                        url: firstEv.source_url,
                        excerpt: firstEv.excerpt,
                        start_byte: firstEv.start_byte,
                        end_byte: firstEv.end_byte,
                        chunk_sha256: firstEv.sha256,
                        trace: null,
                      },
                      { product: "postgresql", major: cap.major, snapshot: cap.snapshot },
                      cap.captured_at,
                      e.currentTarget
                    )
                  }
                  className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-action)]"
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  <span>View sources</span>
                </button>
              </>
            )}
          </article>
        );
      })}

      {/* Private Notes (F22) */}
      <div className="space-y-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <label htmlFor="private-note-editor" className="block text-[0.8125rem] font-semibold text-[var(--depth-ink)]">
          Private note (device-only, excluded from exports and rechecks)
        </label>
        <textarea
          id="private-note-editor"
          rows={3}
          maxLength={4000}
          value={noteBody}
          onChange={(e) => {
            setNoteBody(e.target.value);
            setNoteSavedMsg(null);
          }}
          placeholder="Add private project context..."
          className="w-full rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3 text-[0.9375rem] text-[var(--depth-ink)]"
        />
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void handleSaveNote()}
            className="min-h-12 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)]"
          >
            Save note
          </button>
          {noteSavedMsg && <span className="text-xs text-[var(--depth-supported)]">{noteSavedMsg}</span>}
        </div>
      </div>

      {/* Collections membership (F21) */}
      <div className="space-y-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <p className="text-[0.8125rem] font-semibold text-[var(--depth-secondary)]">Collections</p>
        <div className="flex flex-wrap gap-2">
          {collections.map((col) => {
            const checked = decision.collection_ids.includes(col.id);
            return (
              <button
                key={col.id}
                type="button"
                aria-pressed={checked}
                onClick={() => void handleToggleCollection(col.id)}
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
      </div>

      {/* Recheck & Handoff actions (F15, F19) */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setRecheckPreviewOpen((v) => !v)}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-4 text-sm font-semibold text-[var(--depth-ink)]"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span>Recheck against release</span>
        </button>

        <button
          type="button"
          onClick={handleExport}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-4 text-sm font-semibold text-[var(--depth-action)]"
        >
          <Share2 className="h-4 w-4" aria-hidden="true" />
          <span>Export handoff</span>
        </button>
      </div>

      {recheckPreviewOpen && (
        <div className="space-y-3 rounded-xl border border-[var(--depth-source)]/50 bg-[var(--depth-surface)] p-4">
          <p className="text-sm font-semibold text-[var(--depth-ink)]">
            Recheck preview (private note stays on device)
          </p>
          <p className="font-mono text-xs text-[var(--depth-secondary)]">
            Question: {decision.question}
          </p>
          <div className="flex gap-2">
            {(["16", "17"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={recheckTarget === m}
                onClick={() => setRecheckTarget(m)}
                className={`min-h-12 rounded-xl border px-3.5 text-sm font-semibold ${
                  recheckTarget === m
                    ? "border-[var(--depth-action)] text-[var(--depth-action)]"
                    : "border-[var(--depth-line)] text-[var(--depth-ink)]"
                }`}
              >
                Target PostgreSQL {m}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={recheckBusy || !adapter}
            onClick={() => void handleRunRecheck()}
            className="min-h-12 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)] disabled:opacity-50"
          >
            {recheckBusy ? "Checking..." : `Confirm recheck on ${recheckTarget}`}
          </button>

          {recheckResult && (
            <div className="space-y-2 rounded-lg border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3">
              <p className="text-sm font-semibold text-[var(--depth-ink)]">
                PG {recheckResult.scope.major}:{" "}
                {recheckResult.finding?.label ?? recheckResult.hits[0]?.heading ?? "No match"}
              </p>
              {recheckResult.hits[0] && (
                <p className="text-xs text-[var(--depth-secondary)]">
                  {recheckResult.hits[0].excerpt}
                </p>
              )}
              <button
                type="button"
                onClick={() => void handleSaveLinkedRevision()}
                className="min-h-12 rounded-xl border border-[var(--depth-supported)] px-4 text-sm font-semibold text-[var(--depth-supported)]"
              >
                Save as linked revision
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
