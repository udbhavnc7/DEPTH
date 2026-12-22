import {
  AlertCircle,
  Bookmark,
  BookmarkPlus,
  CheckCircle2,
  Clock,
  Code2,
  Database,
  EyeOff,
  FileWarning,
  FlaskConical,
  FolderKanban,
  GitCompareArrows,
  Moon,
  Search,
  Sparkles,
  Sun,
  Terminal,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CatalogSheet } from "./components/CatalogSheet";
import { CommandPalette, type PaletteCommand } from "./components/CommandPalette";
import { DepthMark } from "./components/DepthMark";
import { EditorCompanionModal } from "./components/EditorCompanionModal";
import { ErrorInspector } from "./components/ErrorInspector";
import { ExplanationPanel } from "./components/ExplanationPanel";
import { HandoffPreview } from "./components/HandoffPreview";
import { LayerInspector } from "./components/LayerInspector";
import { LayerStackHero } from "./components/LayerStackHero";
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
  const [offlineReleaseMode, setOfflineReleaseMode] = useState(false);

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
        setOfflineReleaseMode(false);
      } else if (info.fixture_mode_allowed) {
        setTauriAdapter(createFixtureAdapter(30));
        setOfflineReleaseMode(false);
      } else {
        setOfflineReleaseMode(true);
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
  const [paletteOpen, setPaletteOpen] = useState(false);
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

  const activeSnapshotLabel = effectiveMajor
    ? scopeForMajor(effectiveMajor).snapshot
    : "unselected";

  const lastResultsForInspector: Results | null =
    viewState.status === "results" || viewState.status === "insufficient"
      ? viewState.results
      : compareSession?.left.status === "ready"
      ? compareSession.left.results
      : null;

  // Global desktop keyboard layer shortcuts: Ctrl/Cmd+K palette, '/' focuses search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (!isEditing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === "/") {
        e.preventDefault();
        setActiveTab("search");
        requestAnimationFrame(() => {
          document.getElementById("depth-question-input")?.focus();
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setActiveTab]);

  const paletteCommands: PaletteCommand[] = useMemo(
    () => [
      {
        id: "go-search",
        label: "Go to Search workbench",
        group: "Navigate",
        shortcut: "/",
        keywords: ["home", "query"],
        action: () => setActiveTab("search"),
      },
      {
        id: "go-library",
        label: `Open Offline Library (${decisions.length})`,
        group: "Navigate",
        keywords: ["saved", "decisions", "packs", "team"],
        action: () => setActiveTab("library"),
      },
      {
        id: "go-projects",
        label: "Open Projects & Settings",
        group: "Navigate",
        keywords: ["profiles", "manifest", "storage"],
        action: () => setActiveTab("projects"),
      },
      {
        id: "scope-16",
        label: "Switch active release to PostgreSQL 16",
        group: "Scope Layer",
        keywords: ["pg16", "version"],
        action: () => handleSelectMajor("16"),
      },
      {
        id: "scope-17",
        label: "Switch active release to PostgreSQL 17",
        group: "Scope Layer",
        keywords: ["pg17", "version"],
        action: () => handleSelectMajor("17"),
      },
      {
        id: "tool-error",
        label: "Inspect error locally (SQLSTATE)",
        group: "Tools",
        keywords: ["log", "paste", "23505"],
        action: () => setErrorInspectorOpen(true),
      },
      {
        id: "tool-editor",
        label: "Editor companion minimal lookup",
        group: "Tools",
        keywords: ["token", "ide", "preview"],
        action: () => setEditorCompanionOpen(true),
      },
      {
        id: "tool-catalog",
        label: "Inspect catalog snapshots & gates",
        group: "Tools",
        keywords: ["manifest", "sha256", "sqlite", "mysql"],
        action: () => setCatalogSheetOpen(true),
      },
      {
        id: "toggle-private",
        label: privateSession ? "Disable Private Session" : "Enable Private Session",
        group: "Session",
        keywords: ["history", "incognito"],
        action: () => setPrivateSession(!privateSession),
      },
      {
        id: "toggle-theme",
        label: theme === "light" ? "Switch to Dark Mode" : "Switch to Light Mode",
        group: "Session",
        keywords: ["appearance", "contrast"],
        action: () => setTheme(theme === "light" ? "dark" : "light"),
      },
    ],
    [
      decisions.length,
      handleSelectMajor,
      privateSession,
      setActiveTab,
      setPrivateSession,
      setTheme,
      theme,
    ]
  );

  return (
    <div className="depth-canvas-bg flex min-h-dvh flex-col text-[var(--depth-ink)] lg:h-dvh lg:overflow-hidden">
      {/* Top layer breadcrumb bar (compact 48px IDE chrome on desktop) */}
      <header className="depth-safe-top sticky top-0 z-20 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--depth-line)] bg-[var(--depth-chrome)]/95 px-4 py-2 backdrop-blur-md lg:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <DepthMark className="h-6 w-6 shrink-0" />
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[0.95rem] font-bold tracking-[0.07em] text-[var(--depth-ink)]">
              DEPTH
            </span>
            <span className="hidden font-mono text-[0.72rem] text-[var(--depth-muted)] sm:inline">
              /
            </span>
            <span className="hidden truncate font-mono text-[0.72rem] text-[var(--depth-secondary)] sm:inline">
              postgresql / {effectiveMajor ?? "—"} /{" "}
              <span className="text-[var(--depth-source)]">{activeSnapshotLabel}</span>
            </span>
            <span className="text-[0.7rem] font-medium text-[var(--depth-secondary)] sm:hidden">
              Manual proof
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeAdapter?.isFixture && (
            <span
              data-testid="fixture-badge"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--depth-review)]/50 bg-[var(--depth-review)]/12 px-2 py-1 font-mono text-[0.68rem] font-semibold tracking-wider text-[var(--depth-review)]"
            >
              <FlaskConical className="h-3 w-3" aria-hidden="true" />
              <span>FIXTURE</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open command palette"
            className="depth-press hidden min-h-9 items-center gap-2 rounded-lg border border-[var(--depth-line)] bg-[var(--depth-surface)] px-2.5 text-xs font-medium text-[var(--depth-secondary)] hover:border-[var(--depth-action)]/60 hover:text-[var(--depth-ink)] lg:inline-flex"
          >
            <Terminal className="h-3.5 w-3.5 text-[var(--depth-source)]" aria-hidden="true" />
            <span>Commands</span>
            <kbd className="depth-kbd">Ctrl+K</kbd>
          </button>

          <button
            type="button"
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}
            aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
            className="depth-press hidden min-h-9 min-w-9 items-center justify-center rounded-lg border border-[var(--depth-line)] bg-[var(--depth-surface)] text-[var(--depth-secondary)] hover:border-[var(--depth-line-strong)] hover:text-[var(--depth-ink)] lg:inline-flex"
          >
            {theme === "light" ? (
              <Moon className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Sun className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            aria-pressed={privateSession}
            onClick={() => setPrivateSession(!privateSession)}
            className={`depth-press inline-flex min-h-12 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold lg:min-h-9 lg:rounded-lg ${
              privateSession
                ? "border-[var(--depth-source)] bg-[var(--depth-source)]/15 text-[var(--depth-source)]"
                : "border-[var(--depth-line)] bg-[var(--depth-surface)] text-[var(--depth-secondary)] hover:border-[var(--depth-line-strong)] hover:text-[var(--depth-ink)]"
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

      {/* Multi-pane workbench shell: mobile column (<lg) -> 2/3-pane repo IDE (>=lg / >=xl) */}
      <div className="flex flex-1 min-h-0 flex-col lg:flex-row">
        {/* Single semantic nav: fixed frosted bottom bar on <lg, docked left repo rail on >=lg */}
        <nav
          aria-label="Primary navigation"
          className="depth-safe-bottom depth-scroll fixed inset-x-0 bottom-0 z-30 border-t border-[var(--depth-line)] bg-[var(--depth-chrome)]/95 backdrop-blur-md lg:static lg:z-auto lg:flex lg:w-[232px] lg:shrink-0 lg:flex-col lg:justify-between lg:overflow-y-auto lg:border-t-0 lg:border-r lg:bg-[var(--depth-rail)] lg:p-3 lg:backdrop-blur-none"
        >
          <div className="lg:space-y-5">
            <p className="hidden px-2.5 font-mono text-[0.65rem] font-semibold tracking-wider text-[var(--depth-muted)] uppercase lg:block">
              Workspace
            </p>
            <div
              role="tablist"
              aria-label="Main sections"
              className="mx-auto grid max-w-3xl grid-cols-3 lg:mx-0 lg:flex lg:flex-col lg:gap-1"
            >
              {(
                [
                  { id: "search" as const, label: "Search", Icon: Search, keyHint: "/" },
                  {
                    id: "library" as const,
                    label: `Library (${decisions.length})`,
                    Icon: Bookmark,
                    keyHint: "",
                  },
                  { id: "projects" as const, label: "Projects", Icon: FolderKanban, keyHint: "" },
                ] as const
              ).map(({ id, label, Icon, keyHint }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(id)}
                    className={`depth-press relative flex min-h-15 flex-col items-center justify-center gap-1 px-2 text-xs font-semibold lg:min-h-10 lg:flex-row lg:justify-between lg:rounded-lg lg:px-2.5 lg:text-[0.8125rem] ${
                      active
                        ? "text-[var(--depth-action)] lg:bg-[var(--depth-action-fill)]/18 lg:text-[var(--depth-ink)] lg:ring-1 lg:ring-[var(--depth-action)]/40"
                        : "text-[var(--depth-secondary)] hover:text-[var(--depth-ink)] lg:hover:bg-[var(--depth-surface-elevated)]"
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute top-0 h-0.5 w-10 rounded-full bg-[var(--depth-action)] lg:top-1.5 lg:bottom-1.5 lg:left-0 lg:h-auto lg:w-0.5"
                      />
                    )}
                    <span className="flex flex-col items-center gap-1 lg:flex-row lg:gap-2.5">
                      <span
                        className={`flex h-7 w-12 items-center justify-center rounded-full lg:h-auto lg:w-auto lg:rounded-none ${
                          active ? "bg-[var(--depth-action)]/14 lg:bg-transparent" : ""
                        }`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span>{label}</span>
                    </span>
                    {keyHint && (
                      <kbd className="depth-kbd hidden lg:inline-flex">{keyHint}</kbd>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Desktop-only repository quick summary inside left rail (non-duplicate labels) */}
            <div className="hidden space-y-2 border-t border-[var(--depth-line)] pt-4 lg:block">
              <p className="px-2.5 font-mono text-[0.65rem] font-semibold tracking-wider text-[var(--depth-muted)] uppercase">
                Repo Status
              </p>
              <dl className="space-y-1.5 px-2.5 font-mono text-[0.72rem]">
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--depth-muted)]">Active</dt>
                  <dd className="text-[var(--depth-source)] font-semibold">
                    {effectiveMajor ? `PG ${effectiveMajor}` : "none"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--depth-muted)]">Profile</dt>
                  <dd className="truncate text-[var(--depth-secondary)]">
                    {profileName ?? "quick"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--depth-muted)]">Saved</dt>
                  <dd className="text-[var(--depth-ink)]">{decisions.length}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--depth-muted)]">Packs</dt>
                  <dd className="text-[var(--depth-ink)]">{installedPacks.length}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--depth-muted)]">Reviews</dt>
                  <dd className="text-[var(--depth-ink)]">{reviewRuns.length}</dd>
                </div>
              </dl>
            </div>
          </div>

          <div className="hidden space-y-2 border-t border-[var(--depth-line)] pt-3 lg:block">
            <div className="flex items-center justify-between px-2 font-mono text-[0.68rem] text-[var(--depth-muted)]">
              <span>Command palette</span>
              <kbd className="depth-kbd">Ctrl+K</kbd>
            </div>
            <div className="flex items-center justify-between px-2 font-mono text-[0.68rem] text-[var(--depth-muted)]">
              <span>Focus query</span>
              <kbd className="depth-kbd">/</kbd>
            </div>
          </div>
        </nav>

        {/* Center primary workbench pane */}
        <div className="depth-scroll depth-gutters flex-1 pt-4 pb-28 lg:min-h-0 lg:overflow-y-auto lg:px-7 lg:py-6 lg:pb-10">
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 lg:max-w-none">

        {activeTab === "search" && (
          <>
            <div className="flex flex-col gap-3 pt-1 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <p className="hidden font-mono text-[0.7rem] font-semibold tracking-wider text-[var(--depth-muted)] uppercase lg:block">
                  Release-Pinned Verification Workbench
                </p>
                <h1 className="text-[1.875rem] leading-[2.2rem] font-semibold tracking-[-0.025em] text-[var(--depth-ink)]">
                  Search the right release.
                </h1>
              </div>

              <div className="flex flex-wrap gap-1.5 min-[360px]:grid min-[360px]:grid-cols-3 lg:flex lg:shrink-0" aria-label="Quick tools">
                <button
                  type="button"
                  onClick={() => setErrorInspectorOpen(true)}
                  className="depth-press inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-2.5 text-[0.75rem] font-semibold whitespace-nowrap text-[var(--depth-ink)] hover:border-[var(--depth-review)]/60"
                >
                  <FileWarning className="h-3.5 w-3.5 shrink-0 text-[var(--depth-review)]" aria-hidden="true" />
                  <span>Inspect error</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditorCompanionOpen(true)}
                  className="depth-press inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-2.5 text-[0.75rem] font-semibold whitespace-nowrap text-[var(--depth-ink)] hover:border-[var(--depth-source)]/60"
                >
                  <Code2 className="h-3.5 w-3.5 shrink-0 text-[var(--depth-source)]" aria-hidden="true" />
                  <span>Editor lookup</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCatalogSheetOpen(true)}
                  className="depth-press inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] px-2.5 text-[0.75rem] font-medium whitespace-nowrap text-[var(--depth-secondary)] hover:border-[var(--depth-line-strong)] hover:text-[var(--depth-ink)]"
                >
                  <Database className="h-3.5 w-3.5 shrink-0 text-[var(--depth-source)]" aria-hidden="true" />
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
              <div
                role="status"
                className="depth-save-pop inline-flex items-center gap-2 self-start rounded-full border border-[var(--depth-supported)]/45 bg-[var(--depth-supported)]/12 px-4 py-2 text-[0.8125rem] font-semibold text-[var(--depth-supported)]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{saveBanner}</span>
              </div>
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
                      <LayerStackHero
                        effectiveMajor={effectiveMajor}
                        snapshotId={effectiveMajor ? activeSnapshotLabel : null}
                        decisionCount={decisions.length}
                        installedPacksCount={installedPacks.length}
                        isFixture={Boolean(activeAdapter?.isFixture)}
                      />

                      <div className="depth-card px-4 py-3">
                        <p className="text-[0.875rem] leading-[1.35rem] text-[var(--depth-secondary)]">
                          {offlineReleaseMode
                            ? "Offline release mode: no HTTPS DEPTH_API_ORIGIN configured. Saved decisions and installed chapter packs stay readable offline."
                            : effectiveMajor
                            ? `Ready to search PostgreSQL ${effectiveMajor}. Exact manual passages load before any optional summary.`
                            : "Pick PostgreSQL 16 or 17 above to begin. No account required."}
                        </p>
                      </div>

                      {!privateSession && decisions.length > 0 && decisions[0] && (
                        <button
                          type="button"
                          onClick={() => setActiveTab("library")}
                          className="depth-card depth-press flex w-full items-center justify-between gap-3 p-4 text-left hover:border-[var(--depth-action)]/60"
                        >
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5 text-[0.75rem] font-semibold uppercase tracking-wide text-[var(--depth-source)]">
                              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Latest saved decision</span>
                            </p>
                            <p className="mt-1 truncate text-[0.9375rem] font-semibold text-[var(--depth-ink)]">
                              {decisions[0].title}
                            </p>
                            <p className="mt-0.5 font-mono text-[0.75rem] text-[var(--depth-secondary)]">
                              PostgreSQL {decisions[0].captures.map((c) => c.major).join(" + ")} ·{" "}
                              {decisions[0].saved_at.slice(0, 10)}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-lg border border-[var(--depth-line)] px-3 py-1.5 text-xs font-semibold text-[var(--depth-action)]">
                            Open
                          </span>
                        </button>
                      )}

                      {historyEnabled && !privateSession && recents.length > 0 && (
                        <section
                          aria-label="Recent searches"
                          className="depth-card p-4"
                        >
                          <p className="flex items-center gap-1.5 text-[0.75rem] font-semibold uppercase tracking-wide text-[var(--depth-secondary)]">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Recent searches</span>
                          </p>
                          <ul className="mt-2.5 space-y-2">
                            {recents.slice(0, 5).map((r) => (
                              <li key={r.id}>
                                <button
                                  type="button"
                                  onClick={() => handleReopenRecent(r)}
                                  className="depth-press flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-excerpt-bg)] px-3.5 text-left text-sm text-[var(--depth-ink)] hover:border-[var(--depth-action)]/60"
                                >
                                  <span className="truncate font-medium">{r.query}</span>
                                  <span className="shrink-0 rounded-md border border-[var(--depth-source)]/35 bg-[var(--depth-source)]/10 px-2 py-0.5 font-mono text-[0.7rem] font-semibold text-[var(--depth-source)]">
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
                      className="depth-card space-y-3 p-4"
                    >
                      <p className="text-[0.875rem] font-medium text-[var(--depth-secondary)]">
                        Searching PostgreSQL {viewState.major} manual...
                      </p>
                      <div className="depth-skeleton h-4 w-28 rounded-md" />
                      <div className="depth-skeleton h-6 w-3/4 rounded-md" />
                      <div className="depth-skeleton h-16 w-full rounded-lg" />
                    </div>
                  )}

                  {viewState.status === "results" && (
                    <div className="space-y-3">
                      <div className="depth-card flex flex-col gap-2.5 p-3 text-[0.8125rem] text-[var(--depth-secondary)] lg:flex-row lg:items-center lg:justify-between">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-[var(--depth-source)]" aria-hidden="true" />
                            <span className="truncate font-mono text-[0.75rem] font-semibold text-[var(--depth-ink)]">
                              PostgreSQL {viewState.results.scope.major} ·{" "}
                              {viewState.results.scope.snapshot}
                            </span>
                          </div>
                          {viewState.overrideMajor && (
                            <span className="rounded-md border border-[var(--depth-review)]/40 bg-[var(--depth-review)]/10 px-2 py-0.5 text-[0.75rem] font-medium text-[var(--depth-review)]">
                              One-time override · profile remains {activeMajor}
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          {activeAdapter?.ask && (
                            <button
                              type="button"
                              onClick={() => void handleExplain()}
                              disabled={explainLoading}
                              className="depth-press inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-[var(--depth-action)]/50 bg-[var(--depth-action)]/10 px-3 text-xs font-semibold whitespace-nowrap text-[var(--depth-action)] hover:bg-[var(--depth-action)]/18 disabled:opacity-50 lg:min-h-9 lg:rounded-lg"
                            >
                              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Explain</span>
                            </button>
                          )}
                          {otherMajor && (
                            <button
                              type="button"
                              onClick={() => handleStartCompare(viewState.question)}
                              className="depth-press inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface-elevated)] px-3 text-xs font-semibold whitespace-nowrap text-[var(--depth-action)] hover:border-[var(--depth-action)]/60 lg:min-h-9 lg:flex-none lg:rounded-lg"
                            >
                              <GitCompareArrows className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
                            className="depth-press inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-[var(--depth-action-fill)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--depth-action-ink)] hover:bg-[var(--depth-action-fill-hover)] lg:min-h-9 lg:rounded-lg"
                          >
                            <BookmarkPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
                        <div className="space-y-1">
                          <p className="text-[0.9375rem] text-[var(--depth-ink)]">
                            {viewState.message}
                          </p>
                          {installedPacks.length > 0 && (
                            <p className="text-xs text-[var(--depth-secondary)]">
                              {installedPacks.length} offline chapter {installedPacks.length === 1 ? "pack is" : "packs are"} installed in Library.
                            </p>
                          )}
                        </div>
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
        </div>

        <LayerInspector
          effectiveMajor={effectiveMajor}
          catalog={catalog}
          lastResults={lastResultsForInspector}
          isBusy={viewState.status === "loading"}
          isFixture={Boolean(activeAdapter?.isFixture)}
          privateSession={privateSession}
          decisionCount={decisions.length}
          reviewRunCount={reviewRuns.length}
          installedPacksCount={installedPacks.length}
          storageUsage={storageUsage}
          onOpenCatalog={() => setCatalogSheetOpen(true)}
        />
      </div>

      {/* Desktop bottom IDE status bar */}
      <footer className="hidden h-7 shrink-0 items-center justify-between border-t border-[var(--depth-line)] bg-[var(--depth-chrome)] px-4 font-mono text-[0.68rem] text-[var(--depth-muted)] lg:flex">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-[var(--depth-secondary)]">
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                viewState.status === "loading" || activeAdapter?.isFixture || offlineReleaseMode
                  ? "bg-[var(--depth-review)]"
                  : "bg-[var(--depth-supported)]"
              }`}
            />
            <span>
              {viewState.status === "loading"
                ? "SEARCHING"
                : offlineReleaseMode
                ? "OFFLINE"
                : activeAdapter?.isFixture
                ? "FIXTURE"
                : "READY"}
            </span>
          </span>
          <span>{activeSnapshotLabel}</span>
          <span>rrf-v1 (k=60)</span>
          <span>zero-exec</span>
          <span>local-only</span>
        </div>
        <div className="flex items-center gap-4">
          <span>Ctrl+K commands</span>
          <span>/ search</span>
          <span>esc dismiss</span>
        </div>
      </footer>

      {paletteOpen && (
        <CommandPalette
          commands={paletteCommands}
          onClose={() => setPaletteOpen(false)}
        />
      )}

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
