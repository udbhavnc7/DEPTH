import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./apiAdapter";
import { isValidPgDocUrl, type Major } from "./protocol";

export const MAX_ERROR_PASTE_BYTES = 8 * 1024;
export const MAX_RECENT_ITEMS = 30;
export const MAX_LIBRARY_BYTES = 50 * 1024 * 1024;

export interface ProjectRecord {
  id: string;
  name: string;
  major: Major;
  changed_at: string;
}

export interface EvidenceInput {
  chunk_id: string;
  heading: string;
  source_url: string;
  excerpt: string;
  start_byte: number;
  end_byte: number;
  sha256: string;
}

export interface CaptureInput {
  side: 0 | 1;
  major: Major;
  snapshot: string;
  captured_at: string;
  finding: string;
  predicate: string | null;
  verdict: "supported" | "unsupported" | "defined" | "unknown";
  evidence: EvidenceInput[];
}

export interface SaveDecisionInput {
  id: string;
  save_key: string;
  project_id: string | null;
  prior_id: string | null;
  title: string;
  question: string;
  mode: "text" | "sqlstate";
  saved_at: string;
  captures: CaptureInput[];
  collection_ids: string[];
}

export interface SavedDecision extends SaveDecisionInput {
  note: string | null;
}

export interface CollectionRecord {
  id: string;
  name: string;
}

export interface RecentRecord {
  id: string;
  query: string;
  major: Major;
  snapshot: string;
  searched_at: string;
}

export interface StorageUsage {
  used_bytes: number;
  limit_bytes: number;
  decision_count: number;
  recent_count: number;
}

export interface SqlstateExtraction {
  truncated: boolean;
  candidates: string[];
}

export interface PublicHandoffCapture {
  major: Major;
  heading: string;
  source_url: string;
  finding: string;
  captured_at: string;
}

export interface PublicHandoffInput {
  summary_heading: string;
  captures: PublicHandoffCapture[];
}

export function extractSqlstateCandidatesLocal(rawPaste: string): SqlstateExtraction {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(rawPaste);
  const truncated = bytes.length > MAX_ERROR_PASTE_BYTES;
  const slice = truncated ? new TextDecoder().decode(bytes.slice(0, MAX_ERROR_PASTE_BYTES)) : rawPaste;

  const seen = new Set<string>();
  const candidates: string[] = [];
  const tokens = slice.split(/[^A-Za-z0-9]+/).filter(Boolean);

  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i]?.toLowerCase() === "sqlstate") {
      const next = tokens[i + 1]?.toUpperCase() ?? "";
      if (/^[0-9A-Z]{5}$/.test(next) && !seen.has(next)) {
        seen.add(next);
        candidates.push(next);
      }
    }
  }

  for (const tok of tokens) {
    const upper = tok.toUpperCase();
    if (/^[0-9A-Z]{5}$/.test(upper) && /\d/.test(upper) && !seen.has(upper)) {
      seen.add(upper);
      candidates.push(upper);
    }
  }

  return { truncated, candidates };
}

/**
 * Builds public-only Markdown handoff excluding private notes, project labels, and raw logs (F19).
 */
export function buildPublicHandoffMarkdownLocal(input: PublicHandoffInput): string {
  if (input.captures.length === 0) {
    throw new Error("Handoff requires at least one public capture.");
  }
  const lines: string[] = [`# Review note · ${input.summary_heading.trim()}`, ""];
  for (const cap of input.captures) {
    if (!isValidPgDocUrl(cap.source_url, cap.major)) {
      throw new Error("Blocked disallowed source link in handoff.");
    }
    lines.push(
      `- **PostgreSQL ${cap.major}** · ${cap.finding} ([${cap.heading}](${cap.source_url}))`
    );
  }
  const first = input.captures[0]!;
  lines.push("");
  lines.push(`Evidence captured ${first.captured_at}. Public documentation excerpt only.`);
  return lines.join("\n");
}

export interface DeviceStoreClient {
  listProjects(): Promise<ProjectRecord[]>;
  upsertProject(project: ProjectRecord): Promise<void>;
  deleteProject(projectId: string): Promise<void>;
  saveDecision(input: SaveDecisionInput): Promise<SavedDecision>;
  searchSavedDecisions(filters: {
    textFilter?: string;
    majorFilter?: Major;
    collectionId?: string;
    projectId?: string;
  }): Promise<SavedDecision[]>;
  updateDecisionNote(decisionId: string, body: string, updatedAt: string): Promise<void>;
  deleteDecision(decisionId: string): Promise<void>;
  listCollections(): Promise<CollectionRecord[]>;
  createCollection(id: string, name: string): Promise<void>;
  setCollectionMembership(collectionId: string, decisionId: string, member: boolean): Promise<void>;
  recordRecentSearch(recent: RecentRecord, historyEnabled: boolean, privateMode: boolean): Promise<void>;
  listRecentSearches(): Promise<RecentRecord[]>;
  clearRecentSearches(): Promise<void>;
  storageUsage(): Promise<StorageUsage>;
  eraseLocalLibrary(): Promise<void>;
  inspectErrorPaste(rawPaste: string): Promise<SqlstateExtraction>;
  previewPublicHandoff(input: PublicHandoffInput): Promise<string>;
}

export function createMemoryDeviceStore(): DeviceStoreClient {
  let projects: ProjectRecord[] = [
    {
      id: "proj-prod",
      name: "Production",
      major: "16",
      changed_at: "2026-12-18T00:00:00Z",
    },
    {
      id: "proj-staging",
      name: "Staging",
      major: "17",
      changed_at: "2026-12-18T00:00:00Z",
    },
  ];
  let decisions: SavedDecision[] = [];
  let collections: CollectionRecord[] = [
    { id: "col-upgrade", name: "Upgrade 17" },
    { id: "col-incidents", name: "Incidents" },
  ];
  let recents: RecentRecord[] = [];

  return {
    async listProjects() {
      return [...projects];
    },
    async upsertProject(project) {
      const idx = projects.findIndex((p) => p.id === project.id);
      if (idx >= 0) projects[idx] = { ...project };
      else projects = [project, ...projects];
    },
    async deleteProject(projectId) {
      projects = projects.filter((p) => p.id !== projectId);
      decisions = decisions.map((d) => (d.project_id === projectId ? { ...d, project_id: null } : d));
    },
    async saveDecision(input) {
      const existing = decisions.find((d) => d.save_key === input.save_key);
      if (existing) return existing;
      if (input.captures.length === 0 || input.captures.length > 2) {
        throw new Error("Decision requires 1 or 2 captures.");
      }
      for (const cap of input.captures) {
        if ((cap.major !== "16" && cap.major !== "17") || cap.evidence.length === 0) {
          throw new Error("Invalid capture in save transaction; rolled back.");
        }
        for (const ev of cap.evidence) {
          if (!isValidPgDocUrl(ev.source_url, cap.major)) {
            throw new Error("Invalid evidence URL; rolled back.");
          }
        }
      }
      const created: SavedDecision = { ...structuredClone(input), note: null };
      decisions = [created, ...decisions];
      return created;
    },
    async searchSavedDecisions({ textFilter, majorFilter, collectionId, projectId }) {
      const needle = textFilter?.trim().toLowerCase() ?? "";
      return decisions.filter((d) => {
        if (majorFilter && !d.captures.some((c) => c.major === majorFilter)) return false;
        if (collectionId && !d.collection_ids.includes(collectionId)) return false;
        if (projectId && d.project_id !== projectId) return false;
        if (!needle) return true;
        if (d.title.toLowerCase().includes(needle)) return true;
        return d.captures.some((c) =>
          c.evidence.some((e) => e.excerpt.toLowerCase().includes(needle))
        );
      });
    },
    async updateDecisionNote(decisionId, body) {
      decisions = decisions.map((d) => (d.id === decisionId ? { ...d, note: body } : d));
    },
    async deleteDecision(decisionId) {
      decisions = decisions.filter((d) => d.id !== decisionId);
    },
    async listCollections() {
      return [...collections];
    },
    async createCollection(id, name) {
      if (!collections.some((c) => c.id === id)) {
        collections = [...collections, { id, name }];
      }
    },
    async setCollectionMembership(collectionId, decisionId, member) {
      decisions = decisions.map((d) => {
        if (d.id !== decisionId) return d;
        const next = member
          ? Array.from(new Set([...d.collection_ids, collectionId]))
          : d.collection_ids.filter((c) => c !== collectionId);
        return { ...d, collection_ids: next };
      });
    },
    async recordRecentSearch(recent, historyEnabled, privateMode) {
      if (!historyEnabled || privateMode) return;
      recents = [recent, ...recents.filter((r) => r.query !== recent.query)].slice(0, MAX_RECENT_ITEMS);
    },
    async listRecentSearches() {
      return [...recents];
    },
    async clearRecentSearches() {
      recents = [];
    },
    async storageUsage() {
      const approxBytes = new TextEncoder().encode(JSON.stringify({ projects, decisions, collections, recents })).length;
      return {
        used_bytes: approxBytes,
        limit_bytes: MAX_LIBRARY_BYTES,
        decision_count: decisions.length,
        recent_count: recents.length,
      };
    },
    async eraseLocalLibrary() {
      projects = [];
      decisions = [];
      collections = [];
      recents = [];
    },
    async inspectErrorPaste(rawPaste) {
      return extractSqlstateCandidatesLocal(rawPaste);
    },
    async previewPublicHandoff(input) {
      return buildPublicHandoffMarkdownLocal(input);
    },
  };
}

export function createTauriDeviceStore(): DeviceStoreClient {
  return {
    listProjects: () => invoke("list_projects"),
    upsertProject: (project) => invoke("upsert_project", { project }),
    deleteProject: (projectId) => invoke("delete_project", { projectId }),
    saveDecision: (input) => invoke("save_decision", { input }),
    searchSavedDecisions: (filters) =>
      invoke("search_saved_decisions", {
        textFilter: filters.textFilter ?? null,
        majorFilter: filters.majorFilter ?? null,
        collectionId: filters.collectionId ?? null,
        projectId: filters.projectId ?? null,
      }),
    updateDecisionNote: (decisionId, body, updatedAt) =>
      invoke("update_decision_note", { decisionId, body, updatedAt }),
    deleteDecision: (decisionId) => invoke("delete_decision", { decisionId }),
    listCollections: () => invoke("list_collections"),
    createCollection: (id, name) => invoke("create_collection", { id, name }),
    setCollectionMembership: (collectionId, decisionId, member) =>
      invoke("set_collection_membership", { collectionId, decisionId, member }),
    recordRecentSearch: (recent, historyEnabled, privateMode) =>
      invoke("record_recent_search", { recent, historyEnabled, privateMode }),
    listRecentSearches: () => invoke("list_recent_searches"),
    clearRecentSearches: () => invoke("clear_recent_searches"),
    storageUsage: () => invoke("storage_usage"),
    eraseLocalLibrary: () => invoke("erase_local_library"),
    inspectErrorPaste: (rawPaste) => invoke("inspect_error_paste", { rawPaste }),
    previewPublicHandoff: (input) => invoke("preview_public_handoff", { input }),
  };
}

export function createDefaultDeviceStore(): DeviceStoreClient {
  return isTauriRuntime() ? createTauriDeviceStore() : createMemoryDeviceStore();
}
