import {
  AlertCircle,
  Bookmark,
  BookmarkPlus,
  Code2,
  Database,
  EyeOff,
  FileWarning,
  FlaskConical,
  FolderKanban,
  GitCompareArrows,
  Search,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CatalogSheet } from "./components/CatalogSheet";
import { EditorCompanionModal } from "./components/EditorCompanionModal";
import { ErrorInspector } from "./components/ErrorInspector";
import { ExplanationPanel } from "./components/ExplanationPanel";
import { HandoffPreview } from "./components/HandoffPreview";
import { LibraryView } from "./components/LibraryView";
import { PassageSheet } from "./components/PassageSheet";
import { ProjectsView } from "./components/ProjectsView";
import { ResultRow } from "./components/ResultRow";
import { SaveDecisionModal } from "./components/SaveDecisionModal";
import { ScopeConflictSheet } from "./components/ScopeConflictSheet";
import { ScopePill } from "./components/ScopePill";
import { ScopeSheet } from "./components/ScopeSheet";
import { SearchComposer } from "./components/SearchComposer";
import { VersionPair, type CompareSideState } from "./components/VersionPair";
import {
  createApiAdapter,
  createTauriApiAdapter,
  getTauriRuntimeInfo,
  isTauriRuntime,
  resolveScopeFromCatalog,
} from "./lib/apiAdapter";
import {
  buildPublicHandoffMarkdownLocal,
  createDefaultDeviceStore,
  type CollectionRecord,
  type DeviceStoreClient,
  type InstalledChapterPackSummary,
  type InvestigationRecord,
  type ProjectRecord,
  type RecallCardRecord,
  type RecentRecord,
  type ReviewRunRecord,
  type SaveDecisionInput,
  type SavedDecision,
  type StorageUsage,
} from "./lib/deviceStore";
import {
  createFixtureAdapter,
  defaultScopeForMajor,
  type SearchAdapter,
} from "./lib/fixtureAdapter";
import type { Answer, Catalog, Hit, Major, Query, QueryMode, Results, Scope } from "./lib/protocol";
import {
  detectScopeConflict,
  makeQuestionFingerprint,
  type ConflictCheck,
} from "./lib/scopeConflict";
import {
  createMemoryTeamSpaceClient,
  listCatalogApprovalGates,
  type CatalogApprovalGate,
  type ProjectProductProfile,
  type TeamSpaceClient,
} from "./lib/r3Governance";
import { useAppStore } from "./state/useAppStore";

type SearchViewState =
  | { status: "idle" }
  | { status: "loading"; generation: number; major: Major }
  | {
      status: "results";
      generation: number;
      question: string;
      results: Results;
      overrideMajor: Major | null;
    }
  | {
      status: "insufficient";
      generation: number;
      question: string;
      results: Results;
      overrideMajor: Major | null;
    }
  | { status: "unavailable"; generation: number; message: string };

interface ActiveEvidence {
  hit: Hit;
  scope: Scope;
  capturedAt: string;
  triggerEl: HTMLButtonElement;
  scrollY: number;
}

interface CompareSession {
  question: string;
  generation: number;
  left: CompareSideState;
  right: CompareSideState;
}

interface SaveDraft {
  defaultTitle: string;
  question: string;
  mode: "text" | "sqlstate";
  sides: Results[];
}

interface AppProps {
  adapter?: SearchAdapter;
  deviceStore?: DeviceStoreClient;
  teamClient?: TeamSpaceClient;
}

export function App({ adapter, deviceStore: injectedStore, teamClient: injectedTeamClient }: AppProps) {
  const [tauriAdapter, setTauriAdapter] = useState<SearchAdapter | null>(null);

  const syncAdapter = useMemo<SearchAdapter | null>(() => {
    if (adapter) return adapter;
    const configuredOrigin = import.meta.env.VITE_DEPTH_API_ORIGIN as string | undefined;
    if (configuredOrigin && configuredOrigin.trim().length > 0 && !isTauriRuntime()) {
      return createApiAdapter(configuredOrigin);
    }
    if (!isTauriRuntime() && (import.meta.env.DEV || import.meta.env.MODE === "test")) {
      return createFixtureAdapter(30);
    }
    return null;
  }, [adapter]);

  useEffect(() => {
    if (syncAdapter || !isTauriRuntime()) return;
    let active = true;
    void getTauriRuntimeInfo().then((info) => {
      if (!active || !info) return;
      if (info.api_origin_configured) {
        setTauriAdapter(createTauriApiAdapter());
      } else if (info.fixture_mode_allowed) {
        setTauriAdapter(createFixtureAdapter(30));
      }
    });
    return () => {
      active = false;
    };
  }, [syncAdapter]);

  const activeAdapter = syncAdapter ?? tauriAdapter;

  const storeClient = useMemo(
    () => injectedStore ?? createDefaultDeviceStore(),
    [injectedStore]
  );
  const teamClient = useMemo(
    () => injectedTeamClient ?? createMemoryTeamSpaceClient(),
    [injectedTeamClient]
  );

  const theme = useAppStore((s) => s.theme);
  const activeTab = useAppStore((s) => s.activeTab);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const profileName = useAppStore((s) => s.profileName);
  const activeMajor = useAppStore((s) => s.activeMajor);
  const temporaryOverride = useAppStore((s) => s.temporaryOverride);
  const historyEnabled = useAppStore((s) => s.historyEnabled);
  const privateSession = useAppStore((s) => s.privateSession);

  const setTheme = useAppStore((s) => s.setTheme);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const setActiveScope = useAppStore((s) => s.setActiveScope);
  const setTemporaryOverride = useAppStore((s) => s.setTemporaryOverride);
  const setHistoryEnabled = useAppStore((s) => s.setHistoryEnabled);
  const setPrivateSession = useAppStore((s) => s.setPrivateSession);

  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [question, setQuestion] = useState("");
  const [viewState, setViewState] = useState<SearchViewState>({ status: "idle" });
  const [explainAnswer, setExplainAnswer] = useState<Answer | null>(null);
  const [explainLoading, setExplainLoading] = useState(false);
  const [compareSession, setCompareSession] = useState<CompareSession | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const [scopeSheetOpen, setScopeSheetOpen] = useState(false);
  const [catalogSheetOpen, setCatalogSheetOpen] = useState(false);
  const [errorInspectorOpen, setErrorInspectorOpen] = useState(false);
  const [editorCompanionOpen, setEditorCompanionOpen] = useState(false);
  const [pendingConflict, setPendingConflict] = useState<Exclude<
    ConflictCheck,
    { kind: "none" }
  > | null>(null);
  const [pendingRecentUpgrade, setPendingRecentUpgrade] = useState<{
    recent: RecentRecord;
    newerSnapshot: string;
  } | null>(null);
  const [activeEvidence, setActiveEvidence] = useState<ActiveEvidence | null>(null);
  const [saveDraft, setSaveDraft] = useState<SaveDraft | null>(null);
  const [handoffMarkdown, setHandoffMarkdown] = useState<string | null>(null);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);

  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [productProfiles, setProductProfiles] = useState<ProjectProductProfile[]>([]);
  const [catalogGates, setCatalogGates] = useState<CatalogApprovalGate[]>([]);
  const [decisions, setDecisions] = useState<SavedDecision[]>([]);
  const [collections, setCollections] = useState<CollectionRecord[]>([]);
  const [reviewRuns, setReviewRuns] = useState<ReviewRunRecord[]>([]);
  const [investigations, setInvestigations] = useState<InvestigationRecord[]>([]);
  const [recallCards, setRecallCards] = useState<RecallCardRecord[]>([]);
  const [installedPacks, setInstalledPacks] = useState<InstalledChapterPackSummary[]>([]);
  const [recents, setRecents] = useState<RecentRecord[]>([]);
  const [storageUsage, setStorageUsage] = useState<StorageUsage | null>(null);

  const inflightAbortRef = useRef<AbortController | null>(null);
  const explainAbortRef = useRef<AbortController | null>(null);
  const compareLeftAbortRef = useRef<AbortController | null>(null);
  const compareRightAbortRef = useRef<AbortController | null>(null);
  const compareGenRef = useRef<number>(0);

  const refreshLocalData = useCallback(async () => {
    const [
      projList,
      profList,
      gatesList,
      decList,
      colList,
      recList,
      runList,
      invList,
      cardList,
      packList,
      usage,
    ] = await Promise.all([
      storeClient.listProjects(),
      storeClient.listProjectProductProfiles(),
      listCatalogApprovalGates(),
      storeClient.searchSavedDecisions({}),
      storeClient.listCollections(),
      storeClient.listRecentSearches(),
      storeClient.listReviewRuns(),
      storeClient.listInvestigations(),
      storeClient.listRecallCards(),
      storeClient.listInstalledChapterPacks(),
      storeClient.storageUsage(),
    ]);
    setProjects(projList);
    setProductProfiles(profList);
    setCatalogGates(gatesList);
    setDecisions(decList);
    setCollections(colList);
    setRecents(recList);
    setReviewRuns(runList);
    setInvestigations(invList);
    setRecallCards(cardList);
    setInstalledPacks(packList);
    setStorageUsage(usage);
  }, [storeClient]);

  useEffect(() => {
    void refreshLocalData();
  }, [refreshLocalData]);

  useEffect(() => {
    const resolved =
      theme === "system"
        ? window.matchMedia?.("(prefers-color-scheme: light)").matches
          ? "light"
          : "dark"
        : theme;
    document.documentElement.setAttribute("data-theme", resolved);
  }, [theme]);

  useEffect(() => {
    if (!activeAdapter) return;
    const controller = new AbortController();
    activeAdapter
      .getCatalog(controller.signal)
      .then((c) => setCatalog(c))
      .catch(() => {});
    return () => controller.abort();
  }, [activeAdapter]);

  useEffect(() => {
    return () => {
      inflightAbortRef.current?.abort();
      explainAbortRef.current?.abort();
      compareLeftAbortRef.current?.abort();
      compareRightAbortRef.current?.abort();
    };
  }, []);

  const refreshCatalog = useCallback(async () => {
    if (!activeAdapter) return;
    try {
      const nextCatalog = await activeAdapter.getCatalog();
      setCatalog(nextCatalog);
    } catch {
      // Offline / transient metadata failure keeps local inbox usable
    }
  }, [activeAdapter]);

  const effectiveMajor = temporaryOverride ?? activeMajor;

  const scopeForMajor = useCallback(
    (major: Major): Scope => {
      if (catalog) {
        return resolveScopeFromCatalog(catalog, major);
      }
      if (activeAdapter?.isFixture) {
        return defaultScopeForMajor(major);
      }
      return resolveScopeFromCatalog(null, major);
    },
    [activeAdapter, catalog]
  );

  const cancelAllInflight = useCallback(() => {
    inflightAbortRef.current?.abort();
    inflightAbortRef.current = null;
    explainAbortRef.current?.abort();
    explainAbortRef.current = null;
    compareLeftAbortRef.current?.abort();
    compareLeftAbortRef.current = null;
    compareRightAbortRef.current?.abort();
    compareRightAbortRef.current = null;
    compareGenRef.current += 1;
    setCompareSession(null);
    setExplainAnswer(null);
    setExplainLoading(false);
    setActiveEvidence(null);
    setPendingConflict(null);
    setViewState({ status: "idle" });
    setAnnouncement("");
  }, []);

  const handleSelectMajor = useCallback(
    (major: Major) => {
      cancelAllInflight();
      setActiveScope(major);
    },
    [cancelAllInflight, setActiveScope]
  );

  const handleSelectScopeFromSheet = useCallback(
    (major: Major, nextProfileName: string | null) => {
      cancelAllInflight();
      setActiveScope(major, nextProfileName);
    },
    [cancelAllInflight, setActiveScope]
  );

  const executeSearch = useCallback(
    async (
      targetMajor: Major,
      overrideMajor: Major | null,
      trimmedText: string,
      options?: { mode?: QueryMode; trace?: boolean; scope?: Scope }
    ) => {
      if (!activeAdapter) {
        setViewState({
          status: "unavailable",
          generation: useAppStore.getState().scopeGeneration,
          message: "No verified search endpoint configured for release mode.",
        });
        return;
      }

      inflightAbortRef.current?.abort();
      explainAbortRef.current?.abort();
      const controller = new AbortController();
      inflightAbortRef.current = controller;

      const storeState = useAppStore.getState();
      const requestGeneration = storeState.scopeGeneration;
      const scope = options?.scope ?? scopeForMajor(targetMajor);
      const fingerprint = makeQuestionFingerprint(trimmedText);

      const queryPayload: Query = {
        scope,
        mode: options?.mode ?? "text",
        text: trimmedText,
        limit: 5,
        trace: options?.trace ?? true,
      };

      setCompareSession(null);
      setExplainAnswer(null);
      setExplainLoading(false);
      setSaveBanner(null);
      setViewState({
        status: "loading",
        generation: requestGeneration,
        major: targetMajor,
      });

      try {
        const res = await activeAdapter.search(queryPayload, controller.signal);

        const current = useAppStore.getState();
        const currentEffective = current.temporaryOverride ?? current.activeMajor;
        if (
          controller.signal.aborted ||
          current.scopeGeneration !== requestGeneration ||
          currentEffective !== targetMajor ||
          res.scope.major !== targetMajor ||
          res.scope.snapshot !== scope.snapshot ||
          makeQuestionFingerprint(trimmedText) !== fingerprint
        ) {
          return;
        }

        if (current.historyEnabled && !current.privateSession) {
          await storeClient.recordRecentSearch(
            {
              id: `rec-${Date.now()}`,
              query: trimmedText,
              major: targetMajor,
              snapshot: scope.snapshot,
              searched_at: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
            },
            current.historyEnabled,
            current.privateSession
          );
          await refreshLocalData();
        }

        if (res.hits.length === 0 || res.outcome === "insufficient") {
          setViewState({
            status: "insufficient",
            generation: requestGeneration,
            question: trimmedText,
            results: res,
            overrideMajor,
          });
          setAnnouncement(`PostgreSQL ${targetMajor}: No verified passage found.`);
          return;
        }

        setViewState({
          status: "results",
          generation: requestGeneration,
          question: trimmedText,
          results: res,
          overrideMajor,
        });
        setAnnouncement(
          `PostgreSQL ${targetMajor}: ${res.hits.length} ${
            res.hits.length === 1 ? "passage" : "passages"
          } found.`
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        const current = useAppStore.getState();
        if (current.scopeGeneration !== requestGeneration) {
          return;
        }
        setViewState({
          status: "unavailable",
          generation: requestGeneration,
          message: "Search service unavailable. Saved evidence remains readable offline.",
        });
        setAnnouncement("Search service unavailable.");
      }
    },
    [activeAdapter, refreshLocalData, scopeForMajor, storeClient]
  );

  const handleExplain = useCallback(async () => {
    if (viewState.status !== "results" || !activeAdapter?.ask) return;
    explainAbortRef.current?.abort();
    const controller = new AbortController();
    explainAbortRef.current = controller;
    const reqGen = viewState.generation;
    const scope = viewState.results.scope;

    setExplainLoading(true);
    try {
      const ans = await activeAdapter.ask(
        {
          scope,
          mode: "text",
          text: viewState.question,
          limit: 5,
          trace: true,
        },
        controller.signal
      );
      if (
        controller.signal.aborted ||
        useAppStore.getState().scopeGeneration !== reqGen ||
        ans.results.scope.snapshot !== scope.snapshot
      ) {
        return;
      }
      setExplainAnswer(ans);
    } catch {
      if (!controller.signal.aborted && useAppStore.getState().scopeGeneration === reqGen) {
        setExplainAnswer({
          results: viewState.results,
          status: "unavailable",
          claims: [],
        });
      }
    } finally {
      if (!controller.signal.aborted) {
        setExplainLoading(false);
      }
    }
  }, [activeAdapter, viewState]);

  const runCompareSide = useCallback(
    async (sideMajor: Major, compareQuestion: string, compareGen: number) => {
      if (!activeAdapter) return;
      const abortRef = sideMajor === "16" ? compareLeftAbortRef : compareRightAbortRef;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const scope = scopeForMajor(sideMajor);
      const queryPayload: Query = {
        scope,
        mode: "text",
        text: compareQuestion,
        limit: 5,
        trace: true,
      };

      setCompareSession((prev) => {
        if (!prev || prev.generation !== compareGen) return prev;
        return sideMajor === "16"
          ? { ...prev, left: { status: "loading", major: "16" } }
          : { ...prev, right: { status: "loading", major: "17" } };
      });

      try {
        const res = await activeAdapter.search(queryPayload, controller.signal);
        if (
          controller.signal.aborted ||
          compareGenRef.current !== compareGen ||
          res.scope.major !== sideMajor ||
          res.scope.snapshot !== scope.snapshot
        ) {
          return;
        }
        const nextSide: CompareSideState = { status: "ready", major: sideMajor, results: res };
        setCompareSession((prev) => {
          if (!prev || prev.generation !== compareGen) return prev;
          return sideMajor === "16" ? { ...prev, left: nextSide } : { ...prev, right: nextSide };
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (compareGenRef.current !== compareGen) {
          return;
        }
        const nextSide: CompareSideState = {
          status: "error",
          major: sideMajor,
          message: err instanceof Error ? err.message : "Request timed out or failed.",
        };
        setCompareSession((prev) => {
          if (!prev || prev.generation !== compareGen) return prev;
          return sideMajor === "16" ? { ...prev, left: nextSide } : { ...prev, right: nextSide };
        });
      }
    },
    [activeAdapter, scopeForMajor]
  );

  const handleStartCompare = useCallback(
    (compareQuestion: string) => {
      if (!activeAdapter) return;
      const nextGen = compareGenRef.current + 1;
      compareGenRef.current = nextGen;

      setCompareSession({
        question: compareQuestion,
        generation: nextGen,
        left: { status: "loading", major: "16" },
        right: { status: "loading", major: "17" },
      });

      void runCompareSide("16", compareQuestion, nextGen);
      void runCompareSide("17", compareQuestion, nextGen);
    },
    [activeAdapter, runCompareSide]
  );

  const handleSubmitSearch = useCallback(() => {
    const trimmed = question.trim();
    if (!trimmed) {
      setAnnouncement("Enter a question or PostgreSQL identifier first.");
      return;
    }

    const conflict = detectScopeConflict(trimmed, effectiveMajor);
    if (conflict.kind !== "none") {
      setPendingConflict(conflict);
      return;
    }

    if (effectiveMajor) {
      void executeSearch(effectiveMajor, temporaryOverride, trimmed);
    }
  }, [effectiveMajor, executeSearch, question, temporaryOverride]);

  const handleReopenRecent = useCallback(
    (recent: RecentRecord) => {
      setQuestion(recent.query);
      const currentScope = scopeForMajor(recent.major);
      if (currentScope.snapshot !== recent.snapshot) {
        setPendingRecentUpgrade({ recent, newerSnapshot: currentScope.snapshot });
        return;
      }
      setActiveScope(recent.major, profileName, activeProjectId);
      void executeSearch(recent.major, null, recent.query);
    },
    [activeProjectId, executeSearch, profileName, scopeForMajor, setActiveScope]
  );

  const handleCancelSearch = useCallback(() => {
    inflightAbortRef.current?.abort();
    inflightAbortRef.current = null;
    setViewState({ status: "idle" });
    setAnnouncement("Search cancelled.");
  }, []);

  const handleOpenSource = useCallback(
    (hit: Hit, scope: Scope, capturedAt: string, triggerEl: HTMLButtonElement) => {
      setActiveEvidence({
        hit,
        scope,
        capturedAt,
        triggerEl,
        scrollY: window.scrollY,
      });
    },
    []
  );

  const handleCloseEvidence = useCallback(() => {
    const current = activeEvidence;
    setActiveEvidence(null);
    if (current) {
      requestAnimationFrame(() => {
        window.scrollTo(0, current.scrollY);
        current.triggerEl.focus();
      });
    }
  }, [activeEvidence]);

  const handleConfirmSave = async (title: string, collectionIds: string[]) => {
    if (!saveDraft) return;
    const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    const input: SaveDecisionInput = {
      id: `dec-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      save_key: `key-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      project_id: activeProjectId,
      prior_id: null,
      title,
      question: saveDraft.question,
      mode: saveDraft.mode,
      saved_at: now,
      captures: saveDraft.sides.map((res, idx) => {
        const hit = res.hits[0]!;
        return {
          side: (idx === 0 ? 0 : 1) as 0 | 1,
          major: res.scope.major,
          snapshot: res.scope.snapshot,
          captured_at: res.captured_at,
          finding: res.finding?.label ?? hit.heading,
          predicate: res.finding?.predicate ?? null,
          verdict: res.finding?.value ?? "unknown",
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
        };
      }),
      collection_ids: collectionIds,
    };
    await storeClient.saveDecision(input);
    await refreshLocalData();
    setSaveBanner("Saved offline to Library.");
  };

  const openPublicHandoffFromResults = (summaryHeading: string, sides: Results[]) => {
    const md = buildPublicHandoffMarkdownLocal({
      summary_heading: summaryHeading,
      captures: sides.map((r) => ({
        major: r.scope.major,
        heading: r.hits[0]?.heading ?? "Documentation",
        source_url:
          r.hits[0]?.url ?? `https://www.postgresql.org/docs/${r.scope.major}/index.html`,
        finding: r.finding?.label ?? r.hits[0]?.heading ?? "Documented behavior",
        captured_at: r.captured_at,
      })),
    });
    setHandoffMarkdown(md);
  };

  const otherMajor: Major | null =
    effectiveMajor === "16" ? "17" : effectiveMajor === "17" ? "16" : null;

  return (
    <div className="depth-canvas-bg min-h-dvh text-[var(--depth-ink)]">
      <div className="depth-gutters depth-safe-top mx-auto flex min-h-dvh max-w-3xl flex-col gap-5 pb-28">
        <header className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <div className="flex items-center gap-2.5">
            <span className="text-xl font-bold tracking-tight text-[var(--depth-ink)]">
              DEPTH
            </span>
            <span className="text-[0.8125rem] text-[var(--depth-secondary)]">
              PostgreSQL manual proof
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeAdapter?.isFixture && (
              <span
                data-testid="fixture-badge"
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--depth-review)]/50 bg-[var(--depth-review)]/15 px-2.5 py-1 font-mono text-[0.75rem] font-semibold text-[var(--depth-review)]"
              >
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                <span>FIXTURE</span>
              </span>
            )}

            <button
              type="button"
              aria-pressed={privateSession}
              onClick={() => setPrivateSession(!privateSession)}
              className={`inline-flex min-h-12 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
                privateSession
                  ? "border-[var(--depth-source)] bg-[var(--depth-source)]/15 text-[var(--depth-source)]"
                  : "border-[var(--depth-line)] text-[var(--depth-secondary)]"
              }`}
            >
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{privateSession ? "Private on" : "Private"}</span>
            </button>
          </div>
        </header>

        <div role="status" aria-live="polite" className="sr-only">
          {announcement}
        </div>

        {activeTab === "search" && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-[1.875rem] leading-[2.25rem] font-semibold tracking-tight text-[var(--depth-ink)]">
                Search the right release.
              </h1>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setErrorInspectorOpen(true)}
                  className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-3.5 text-sm font-semibold text-[var(--depth-ink)]"
                >
                  <FileWarning className="h-4 w-4 text-[var(--depth-review)]" aria-hidden="true" />
                  <span>Inspect error</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditorCompanionOpen(true)}
                  className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-3.5 text-sm font-semibold text-[var(--depth-ink)]"
                >
                  <Code2 className="h-4 w-4 text-[var(--depth-source)]" aria-hidden="true" />
                  <span>Editor lookup</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCatalogSheetOpen(true)}
                  className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-3.5 text-sm font-medium text-[var(--depth-secondary)]"
                >
                  <Database className="h-4 w-4 text-[var(--depth-source)]" aria-hidden="true" />
                  <span>Catalog</span>
                </button>
              </div>
            </div>

            <ScopePill
              profileName={profileName}
              activeMajor={activeMajor}
              temporaryOverride={temporaryOverride}
              onSelectMajor={handleSelectMajor}
              onOpenScopeSheet={() => setScopeSheetOpen(true)}
            />

            {!compareSession && (
              <SearchComposer
                query={question}
                onQueryChange={setQuestion}
                onSubmit={handleSubmitSearch}
                onCancel={handleCancelSearch}
                busy={viewState.status === "loading"}
                effectiveMajor={effectiveMajor}
              />
            )}

            {saveBanner && (
              <p className="rounded-xl border border-[var(--depth-supported)]/40 bg-[var(--depth-supported)]/10 px-4 py-2 text-sm text-[var(--depth-supported)]">
                {saveBanner}
              </p>
            )}

            <main aria-label="Search workspace" className="flex-1 space-y-3">
              {compareSession ? (
                <VersionPair
                  question={compareSession.question}
                  activeMajor={activeMajor}
                  profileName={profileName}
                  left={compareSession.left}
                  right={compareSession.right}
                  onRetrySide={(sideMajor) =>
                    void runCompareSide(sideMajor, compareSession.question, compareSession.generation)
                  }
                  onOpenHit={(hit, res, btn) =>
                    handleOpenSource(hit, res.scope, res.captured_at, btn)
                  }
                  onSaveBoth={(l, r) =>
                    setSaveDraft({
                      defaultTitle: `${compareSession.question.slice(0, 80)}`,
                      question: compareSession.question,
                      mode: "text",
                      sides: [l, r],
                    })
                  }
                  onExportBoth={(l, r) =>
                    openPublicHandoffFromResults(
                      l.finding?.label ?? compareSession.question,
                      [l, r]
                    )
                  }
                  onBack={() => {
                    compareLeftAbortRef.current?.abort();
                    compareRightAbortRef.current?.abort();
                    compareGenRef.current += 1;
                    setCompareSession(null);
                  }}
                />
              ) : (
                <>
                  {viewState.status === "idle" && (
                    <div className="space-y-3">
                      <div className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4 text-[0.9375rem] text-[var(--depth-secondary)]">
                        <p>
                          {effectiveMajor
                            ? `Ready to search PostgreSQL ${effectiveMajor}. Exact passages load before any optional summary.`
                            : "Pick PostgreSQL 16 or 17 above to begin. No account required."}
                        </p>
                      </div>

                      {historyEnabled && !privateSession && recents.length > 0 && (
                        <section
                          aria-label="Recent searches"
                          className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4"
                        >
                          <p className="text-[0.8125rem] font-semibold text-[var(--depth-secondary)]">
                            Recent searches
                          </p>
                          <ul className="mt-2 space-y-1.5">
                            {recents.slice(0, 5).map((r) => (
                              <li key={r.id}>
                                <button
                                  type="button"
                                  onClick={() => handleReopenRecent(r)}
                                  className="flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-[var(--depth-line)] px-3.5 text-left text-sm text-[var(--depth-ink)]"
                                >
                                  <span className="truncate">{r.query}</span>
                                  <span className="font-mono text-xs text-[var(--depth-source)]">
                                    PG {r.major} · {r.snapshot}
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        </section>
                      )}
                    </div>
                  )}

                  {viewState.status === "loading" && (
                    <div
                      aria-busy="true"
                      className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4 text-[0.9375rem] text-[var(--depth-secondary)]"
                    >
                      Searching PostgreSQL {viewState.major} manual...
                    </div>
                  )}

                  {viewState.status === "results" && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[0.8125rem] text-[var(--depth-secondary)]">
                        <span>
                          PostgreSQL {viewState.results.scope.major} ·{" "}
                          {viewState.results.scope.snapshot}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {viewState.overrideMajor && (
                            <span className="text-[var(--depth-review)]">
                              One-time override · profile remains {activeMajor}
                            </span>
                          )}
                          {activeAdapter?.ask && (
                            <button
                              type="button"
                              onClick={() => void handleExplain()}
                              disabled={explainLoading}
                              className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-action)]/50 bg-[var(--depth-surface)] px-3.5 text-sm font-semibold text-[var(--depth-action)] disabled:opacity-50"
                            >
                              <Sparkles className="h-4 w-4" aria-hidden="true" />
                              <span>Explain</span>
                            </button>
                          )}
                          {otherMajor && (
                            <button
                              type="button"
                              onClick={() => handleStartCompare(viewState.question)}
                              className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-3.5 text-sm font-semibold text-[var(--depth-action)]"
                            >
                              <GitCompareArrows className="h-4 w-4" aria-hidden="true" />
                              <span>Compare with {otherMajor}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setSaveDraft({
                                defaultTitle:
                                  viewState.results.finding?.label ??
                                  viewState.results.hits[0]?.heading ??
                                  viewState.question,
                                question: viewState.question,
                                mode: "text",
                                sides: [viewState.results],
                              })
                            }
                            className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-3.5 text-sm font-semibold text-[var(--depth-ink)]"
                          >
                            <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                            <span>Save</span>
                          </button>
                        </div>
                      </div>

                      {viewState.results.warning === "lexical_only" && (
                        <p className="rounded-xl border border-[var(--depth-review)]/40 bg-[var(--depth-review)]/10 px-3.5 py-2 text-xs text-[var(--depth-review)]">
                          Showing keyword matches. Meaning-based search is unavailable.
                        </p>
                      )}

                      <ExplanationPanel
                        answer={explainAnswer}
                        loading={explainLoading}
                        onOpenCitation={(hit, btn) =>
                          handleOpenSource(
                            hit,
                            viewState.results.scope,
                            viewState.results.captured_at,
                            btn
                          )
                        }
                      />

                      {viewState.results.hits.map((hit) => (
                        <ResultRow
                          key={hit.chunk_id}
                          hit={hit}
                          major={viewState.results.scope.major}
                          finding={viewState.results.finding}
                          method={viewState.results.method}
                          timing={viewState.results.timing}
                          onOpenSource={(h, btn) =>
                            handleOpenSource(
                              h,
                              viewState.results.scope,
                              viewState.results.captured_at,
                              btn
                            )
                          }
                        />
                      ))}
                    </div>
                  )}

                  {viewState.status === "insufficient" && (
                    <div className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
                      <div>
                        <p className="font-semibold text-[var(--depth-ink)]">
                          I could not verify this in the selected PostgreSQL{" "}
                          {viewState.results.scope.major} manual.
                        </p>
                        <p className="mt-1 text-[0.9375rem] text-[var(--depth-secondary)]">
                          Try an exact SQL command, configuration setting, or SQLSTATE code.
                        </p>
                      </div>
                      {otherMajor && (
                        <button
                          type="button"
                          onClick={() => handleStartCompare(viewState.question)}
                          className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-action)]"
                        >
                          <GitCompareArrows className="h-4 w-4" aria-hidden="true" />
                          <span>Compare with {otherMajor}</span>
                        </button>
                      )}
                    </div>
                  )}

                  {viewState.status === "unavailable" && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--depth-review)]/50 bg-[var(--depth-surface)] p-4">
                      <div className="flex items-start gap-3">
                        <AlertCircle
                          className="mt-0.5 h-5 w-5 shrink-0 text-[var(--depth-review)]"
                          aria-hidden="true"
                        />
                        <p className="text-[0.9375rem] text-[var(--depth-ink)]">
                          {viewState.message}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab("library")}
                        className="min-h-12 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-action)]"
                      >
                        Open Library
                      </button>
                    </div>
                  )}
                </>
              )}
            </main>
          </>
        )}

        {activeTab === "library" && (
          <>
            <h1 className="text-[1.875rem] leading-[2.25rem] font-semibold tracking-tight text-[var(--depth-ink)]">
              Saved decisions
            </h1>
            <LibraryView
              decisions={decisions}
              collections={collections}
              reviewRuns={reviewRuns}
              investigations={investigations}
              recallCards={recallCards}
              installedPacks={installedPacks}
              teamClient={teamClient}
              catalog={catalog}
              adapter={activeAdapter}
              deviceStore={storeClient}
              scopeForMajor={scopeForMajor}
              onRefresh={refreshLocalData}
              onRefreshCatalog={refreshCatalog}
              onOpenEvidence={handleOpenSource}
              onOpenHandoff={(md) => setHandoffMarkdown(md)}
              onConfirmFollowUp={(targetMajor, confirmedQuestion) => {
                cancelAllInflight();
                setActiveScope(targetMajor, profileName, activeProjectId);
                setQuestion(confirmedQuestion);
                setActiveTab("search");
                void executeSearch(targetMajor, null, confirmedQuestion);
              }}
            />
          </>
        )}

        {activeTab === "projects" && (
          <>
            <h1 className="text-[1.875rem] leading-[2.25rem] font-semibold tracking-tight text-[var(--depth-ink)]">
              Projects &amp; storage
            </h1>
            <ProjectsView
              projects={projects}
              activeProjectId={activeProjectId}
              activeMajor={activeMajor}
              productProfiles={productProfiles}
              catalogGates={catalogGates}
              historyEnabled={historyEnabled}
              privateSession={privateSession}
              theme={theme}
              usage={storageUsage}
              deviceStore={storeClient}
              onSelectProject={(proj) => {
                cancelAllInflight();
                setActiveScope(proj.major, proj.name, proj.id);
                setActiveTab("search");
              }}
              onToggleHistory={setHistoryEnabled}
              onTogglePrivate={setPrivateSession}
              onSelectTheme={setTheme}
              onOpenCatalog={() => setCatalogSheetOpen(true)}
              onRefresh={refreshLocalData}
            />
          </>
        )}
      </div>

      {/* Three permanent tabs (design/UI_UX.md) */}
      <nav
        aria-label="Primary navigation"
        className="depth-safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-[var(--depth-line)] bg-[var(--depth-surface)]/95 backdrop-blur-sm"
      >
        <div role="tablist" aria-label="Main sections" className="mx-auto grid max-w-3xl grid-cols-3">
          {(
            [
              { id: "search" as const, label: "Search", Icon: Search },
              {
                id: "library" as const,
                label: `Library (${decisions.length})`,
                Icon: Bookmark,
              },
              { id: "projects" as const, label: "Projects", Icon: FolderKanban },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(id)}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 px-2 text-xs font-semibold ${
                  active ? "text-[var(--depth-action)]" : "text-[var(--depth-secondary)]"
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {scopeSheetOpen && (
        <ScopeSheet
          activeMajor={activeMajor}
          profileName={profileName}
          theme={theme}
          onSelectScope={handleSelectScopeFromSheet}
          onSelectTheme={setTheme}
          onClose={() => setScopeSheetOpen(false)}
        />
      )}

      {catalogSheetOpen && (
        <CatalogSheet
          catalog={catalog}
          catalogGates={catalogGates}
          onSelectSnapshot={(scope) => {
            cancelAllInflight();
            setActiveScope(scope.major);
          }}
          onSelectApprovedProduct={(product) => {
            const targetId = activeProjectId ?? projects[0]?.id;
            const gate = catalogGates.find((g) => g.product === product);
            const defaultVer = gate?.allowed_versions[0];
            if (targetId && defaultVer) {
              const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
              void storeClient
                .setProjectProductProfile(targetId, product, defaultVer, now)
                .then(() => refreshLocalData());
            }
          }}
          onClose={() => setCatalogSheetOpen(false)}
        />
      )}

      {editorCompanionOpen && (
        <EditorCompanionModal
          activeMajor={effectiveMajor}
          scopeForMajor={scopeForMajor}
          onConfirmLookup={(confirmedQuery) => {
            cancelAllInflight();
            setActiveScope(confirmedQuery.scope.major, profileName, activeProjectId);
            setQuestion(confirmedQuery.text);
            void executeSearch(confirmedQuery.scope.major, null, confirmedQuery.text, {
              mode: confirmedQuery.mode,
              trace: confirmedQuery.trace,
              scope: confirmedQuery.scope,
            });
          }}
          onClose={() => setEditorCompanionOpen(false)}
        />
      )}

      {errorInspectorOpen && (
        <ErrorInspector
          activeMajor={effectiveMajor}
          scopeForMajor={scopeForMajor}
          adapter={activeAdapter}
          deviceStore={storeClient}
          onSaveFinding={(code, res) => {
            setErrorInspectorOpen(false);
            setSaveDraft({
              defaultTitle: res.finding?.label ?? `SQLSTATE ${code}`,
              question: code,
              mode: "sqlstate",
              sides: [res],
            });
          }}
          onExportHandoff={(summaryHeading, res) => {
            openPublicHandoffFromResults(summaryHeading, [res]);
          }}
          onClose={() => setErrorInspectorOpen(false)}
        />
      )}

      {pendingConflict && (
        <ScopeConflictSheet
          conflict={pendingConflict}
          profileName={profileName}
          onContinueActive={() => {
            const trimmed = question.trim();
            const current = useAppStore.getState();
            const target = current.temporaryOverride ?? current.activeMajor;
            setPendingConflict(null);
            if (target && trimmed) {
              void executeSearch(target, current.temporaryOverride, trimmed);
            }
          }}
          onUseOnce={(major) => {
            const trimmed = question.trim();
            setTemporaryOverride(major);
            setPendingConflict(null);
            if (trimmed) {
              void executeSearch(major, major, trimmed);
            }
          }}
          onPickMissing={(major) => {
            const trimmed = question.trim();
            setActiveScope(major);
            setPendingConflict(null);
            if (trimmed) {
              void executeSearch(major, null, trimmed);
            }
          }}
          onCancel={() => setPendingConflict(null)}
        />
      )}

      {pendingRecentUpgrade && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingRecentUpgrade(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="recent-upgrade-title"
            className="depth-sheet-enter depth-sheet-shadow depth-safe-bottom w-full max-w-md space-y-4 rounded-t-[20px] border border-[var(--depth-line)] bg-[var(--depth-surface)] p-5 sm:rounded-[20px]"
          >
            <h2 id="recent-upgrade-title" className="text-[1.375rem] font-semibold text-[var(--depth-ink)]">
              Catalog updated since this search
            </h2>
            <p className="text-[0.9375rem] text-[var(--depth-secondary)]">
              Previously searched PostgreSQL {pendingRecentUpgrade.recent.major} (
              {pendingRecentUpgrade.recent.snapshot}). Run against current snapshot{" "}
              {pendingRecentUpgrade.newerSnapshot}?
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  const rec = pendingRecentUpgrade.recent;
                  setPendingRecentUpgrade(null);
                  setActiveScope(rec.major, profileName, activeProjectId);
                  void executeSearch(rec.major, null, rec.query);
                }}
                className="min-h-12 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)]"
              >
                Search {pendingRecentUpgrade.newerSnapshot}
              </button>
              <button
                type="button"
                onClick={() => setPendingRecentUpgrade(null)}
                className="min-h-12 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-medium text-[var(--depth-secondary)]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {saveDraft && (
        <SaveDecisionModal
          defaultTitle={saveDraft.defaultTitle}
          collections={collections}
          onSave={handleConfirmSave}
          onClose={() => setSaveDraft(null)}
        />
      )}

      {handoffMarkdown && (
        <HandoffPreview
          markdown={handoffMarkdown}
          onClose={() => setHandoffMarkdown(null)}
        />
      )}

      {activeEvidence && (
        <PassageSheet
          hit={activeEvidence.hit}
          scope={activeEvidence.scope}
          capturedAt={activeEvidence.capturedAt}
          isFixture={Boolean(activeAdapter?.isFixture)}
          onClose={handleCloseEvidence}
        />
      )}
    </div>
  );
}

export default App;
