import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./apiAdapter";
import {
  isValidPgDocUrl,
  validateSignedChapterPack,
  type Catalog,
  type Major,
  type Results,
  type SignedChapterPack,
} from "./protocol";
import {
  defaultCatalogGates,
  isCatalogGateApproved,
  type ProjectProductProfile,
} from "./r3Governance";

export const MAX_ERROR_PASTE_BYTES = 8 * 1024;
export const MAX_RECENT_ITEMS = 30;
export const MAX_LIBRARY_BYTES = 50 * 1024 * 1024;
export const MAX_REVIEW_BATCH = 10;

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

export type ReviewMachineLabel = "pending" | "matching" | "contradictory" | "missing" | "failed";
export type ReviewHumanStatus = "open" | "reviewed";
export type ReviewRunStatus = "preview" | "running" | "paused" | "completed" | "cancelled";

export interface ReviewRowInput {
  decision_id: string;
  question: string;
  mode: "text" | "sqlstate";
  prior_major: Major;
  prior_snapshot: string;
  prior_finding: string;
  prior_verdict: "supported" | "unsupported" | "defined" | "unknown";
}

export interface CreateReviewRunInput {
  id: string;
  target_major: Major;
  target_snapshot: string;
  created_at: string;
  rows: ReviewRowInput[];
}

export interface ReviewRowRecord extends ReviewRowInput {
  run_id: string;
  ord: number;
  machine_label: ReviewMachineLabel;
  human_status: ReviewHumanStatus;
  new_snapshot: string | null;
  new_finding: string | null;
  new_verdict: "supported" | "unsupported" | "defined" | "unknown" | null;
  new_source_url: string | null;
  error_message: string | null;
  updated_at: string;
}

export interface ReviewRunRecord {
  id: string;
  target_major: Major;
  target_snapshot: string;
  status: ReviewRunStatus;
  created_at: string;
  updated_at: string;
  rows: ReviewRowRecord[];
}

export interface ReviewRowResultUpdate {
  run_id: string;
  decision_id: string;
  machine_label: ReviewMachineLabel;
  new_snapshot: string | null;
  new_finding: string | null;
  new_verdict: "supported" | "unsupported" | "defined" | "unknown" | null;
  new_source_url: string | null;
  error_message: string | null;
  updated_at: string;
}

export interface ChangedDecisionItem {
  decision: SavedDecision;
  major: Major;
  priorSnapshot: string;
  reason: "newer_snapshot" | "retired_snapshot";
  currentSnapshot: string;
}

export interface InvestigationItemRecord {
  investigation_id: string;
  decision_id: string;
  ord: number;
  added_at: string;
  title: string;
  question: string;
  mode: "text" | "sqlstate";
  primary_major: Major;
  primary_snapshot: string;
  primary_finding: string;
  primary_source_url: string;
}

export interface InvestigationRecord {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  items: InvestigationItemRecord[];
}

export interface CreateRecallCardInput {
  id: string;
  decision_id: string;
  prompt: string;
  answer_summary: string;
  major: Major;
  snapshot: string;
  source_url: string;
  due_at: string | null;
  created_at: string;
}

export interface RecallCardRecord extends CreateRecallCardInput {
  last_reviewed_at: string | null;
}

export interface InstalledChapterPackSummary {
  id: string;
  major: Major;
  section_id: string;
  snapshot: string;
  title: string;
  source_url: string;
  size_bytes: number;
  content_sha256: string;
  installed_at: string;
  chunk_count: number;
}

export interface LocalPackSearchHit {
  pack_id: string;
  major: Major;
  snapshot: string;
  section_title: string;
  chunk_id: string;
  heading: string;
  source_url: string;
  excerpt: string;
  sha256: string;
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

export function classifyReviewResult(
  priorVerdict: "supported" | "unsupported" | "defined" | "unknown",
  res: Results
): {
  machineLabel: ReviewMachineLabel;
  newFinding: string | null;
  newVerdict: "supported" | "unsupported" | "defined" | "unknown";
  newSourceUrl: string | null;
} {
  if (res.outcome !== "matches" || res.hits.length === 0) {
    return {
      machineLabel: "missing",
      newFinding: null,
      newVerdict: "unknown",
      newSourceUrl: null,
    };
  }
  const topHit = res.hits[0]!;
  const newVerdict = res.finding?.value ?? "unknown";
  const newFinding = res.finding
    ? `${res.finding.label}: ${res.finding.value}`
    : `${topHit.heading} (PostgreSQL ${res.scope.major})`;

  let machineLabel: ReviewMachineLabel = "matching";
  if (priorVerdict !== "unknown" && newVerdict !== "unknown") {
    machineLabel = priorVerdict === newVerdict ? "matching" : "contradictory";
  } else if (priorVerdict !== newVerdict) {
    machineLabel = "contradictory";
  }

  return {
    machineLabel,
    newFinding,
    newVerdict,
    newSourceUrl: topHit.url,
  };
}

export function collectChangedDecisions(
  decisions: SavedDecision[],
  catalog: Catalog | null
): ChangedDecisionItem[] {
  if (!catalog) return [];
  const entriesBySnapshot = new Map(catalog.entries.map((e) => [e.scope.snapshot, e]));
  const latestReadyByMajor = new Map<Major, string>();
  for (const entry of catalog.entries) {
    if (entry.state === "ready" && !latestReadyByMajor.has(entry.scope.major)) {
      latestReadyByMajor.set(entry.scope.major, entry.scope.snapshot);
    }
  }

  const out: ChangedDecisionItem[] = [];
  for (const decision of decisions) {
    for (const cap of decision.captures) {
      const capEntry = entriesBySnapshot.get(cap.snapshot);
      if (capEntry?.state === "retired") {
        const replacement = latestReadyByMajor.get(cap.major) ?? cap.snapshot;
        out.push({
          decision,
          major: cap.major,
          priorSnapshot: cap.snapshot,
          reason: "retired_snapshot",
          currentSnapshot: replacement,
        });
        break;
      }
      const ready = latestReadyByMajor.get(cap.major);
      if (ready && ready !== cap.snapshot) {
        out.push({
          decision,
          major: cap.major,
          priorSnapshot: cap.snapshot,
          reason: "newer_snapshot",
          currentSnapshot: ready,
        });
        break;
      }
    }
  }
  return out;
}

const CHECKLIST_PRIORITY: Record<ReviewMachineLabel, number> = {
  failed: 0,
  contradictory: 1,
  missing: 2,
  pending: 3,
  matching: 4,
};

export function buildPublicUpgradeChecklistLocal(run: ReviewRunRecord): string {
  const ordered = [...run.rows].sort((a, b) => {
    const openDiff = Number(a.human_status !== "open") - Number(b.human_status !== "open");
    if (openDiff !== 0) return openDiff;
    const prioDiff = CHECKLIST_PRIORITY[a.machine_label] - CHECKLIST_PRIORITY[b.machine_label];
    if (prioDiff !== 0) return prioDiff;
    return a.ord - b.ord;
  });

  const needReview = ordered.filter(
    (r) => r.machine_label === "contradictory" || r.machine_label === "missing"
  ).length;
  const failed = ordered.filter((r) => r.machine_label === "failed").length;

  const lines = [
    `## Upgrade checklist: PostgreSQL ${run.target_major} (${run.target_snapshot})`,
    "",
    `Status: ${needReview} need review · ${failed} lookup failed`,
  ];

  for (const row of ordered) {
    if (row.new_source_url && !isValidPgDocUrl(row.new_source_url)) {
      throw new Error("Blocked disallowed checklist source URL.");
    }
    const evidenceLine = row.error_message
      ? `Lookup error: ${row.error_message}`
      : row.new_finding && row.new_source_url
      ? `${row.new_finding} — ${row.new_source_url}`
      : `Prior PostgreSQL ${row.prior_major} (${row.prior_snapshot}): ${row.prior_finding}`;
    lines.push(
      "",
      `- [${row.human_status} · ${row.machine_label}] **${row.question}** (${row.prior_major} -> ${run.target_major})`,
      `  ${evidenceLine}`
    );
  }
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
  createReviewRun(input: CreateReviewRunInput): Promise<ReviewRunRecord>;
  listReviewRuns(): Promise<ReviewRunRecord[]>;
  updateReviewRowResult(update: ReviewRowResultUpdate): Promise<void>;
  setReviewRowHumanStatus(
    runId: string,
    decisionId: string,
    humanStatus: ReviewHumanStatus,
    updatedAt: string
  ): Promise<void>;
  setReviewRunStatus(runId: string, status: ReviewRunStatus, updatedAt: string): Promise<void>;
  previewUpgradeChecklist(run: ReviewRunRecord): Promise<string>;
  createInvestigation(id: string, title: string, createdAt: string): Promise<InvestigationRecord>;
  listInvestigations(): Promise<InvestigationRecord[]>;
  attachDecisionToInvestigation(
    investigationId: string,
    decisionId: string,
    addedAt: string
  ): Promise<void>;
  reorderInvestigationItems(
    investigationId: string,
    orderedDecisionIds: string[],
    updatedAt: string
  ): Promise<void>;
  deleteInvestigation(investigationId: string): Promise<void>;
  createRecallCard(input: CreateRecallCardInput): Promise<RecallCardRecord>;
  listRecallCards(): Promise<RecallCardRecord[]>;
  markRecallCardReviewed(cardId: string, reviewedAt: string): Promise<void>;
  deleteRecallCard(cardId: string): Promise<void>;
  stageChapterPack(pack: SignedChapterPack, stagedAt: string): Promise<string>;
  commitStagedChapterPack(
    stageId: string,
    installedAt: string
  ): Promise<InstalledChapterPackSummary>;
  abortStagedChapterPack(stageId: string): Promise<void>;
  installChapterPack(
    pack: SignedChapterPack,
    installedAt: string
  ): Promise<InstalledChapterPackSummary>;
  listInstalledChapterPacks(): Promise<InstalledChapterPackSummary[]>;
  removeChapterPack(packId: string): Promise<void>;
  searchChapterPacksLocal(
    majorFilter: Major | null,
    query: string,
    limit?: number
  ): Promise<LocalPackSearchHit[]>;
  setProjectProductProfile(
    projectId: string,
    product: string,
    selectedVersion: string,
    updatedAt: string
  ): Promise<ProjectProductProfile>;
  listProjectProductProfiles(): Promise<ProjectProductProfile[]>;
}

async function sha256HexBrowser(input: Uint8Array): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function verifyPackInMemory(pack: SignedChapterPack): Promise<void> {
  validateSignedChapterPack(pack);
  const encoder = new TextEncoder();
  let totalBytes = 0;
  for (const ch of pack.chunks) {
    const bytes = encoder.encode(ch.body);
    totalBytes += bytes.byteLength;
    const hex = await sha256HexBrowser(bytes);
    if (hex && hex !== ch.sha256) {
      throw new Error(`Tampered chapter chunk '${ch.chunk_id}': SHA-256 mismatch.`);
    }
  }
  if (pack.size_bytes < totalBytes) {
    throw new Error("Tampered chapter pack size_bytes.");
  }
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
  let reviewRuns: ReviewRunRecord[] = [];
  let investigations: InvestigationRecord[] = [];
  let recallCards: RecallCardRecord[] = [];
  let installedPacks: Array<{ summary: InstalledChapterPackSummary; pack: SignedChapterPack }> = [];
  const stagedPacks = new Map<string, SignedChapterPack>();
  let productProfiles: ProjectProductProfile[] = [];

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
      reviewRuns = [];
      investigations = [];
      recallCards = [];
      installedPacks = [];
      stagedPacks.clear();
      productProfiles = [];
    },
    async inspectErrorPaste(rawPaste) {
      return extractSqlstateCandidatesLocal(rawPaste);
    },
    async previewPublicHandoff(input) {
      return buildPublicHandoffMarkdownLocal(input);
    },
    async createReviewRun(input) {
      if (input.rows.length === 0 || input.rows.length > MAX_REVIEW_BATCH) {
        throw new Error(`Review batch must contain 1..=${MAX_REVIEW_BATCH} items.`);
      }
      const created: ReviewRunRecord = {
        id: input.id,
        target_major: input.target_major,
        target_snapshot: input.target_snapshot,
        status: "running",
        created_at: input.created_at,
        updated_at: input.created_at,
        rows: input.rows.map((row, ord) => ({
          ...row,
          run_id: input.id,
          ord,
          machine_label: "pending",
          human_status: "open",
          new_snapshot: null,
          new_finding: null,
          new_verdict: null,
          new_source_url: null,
          error_message: null,
          updated_at: input.created_at,
        })),
      };
      reviewRuns = [created, ...reviewRuns];
      return structuredClone(created);
    },
    async listReviewRuns() {
      return structuredClone(reviewRuns);
    },
    async updateReviewRowResult(update) {
      reviewRuns = reviewRuns.map((run) =>
        run.id !== update.run_id
          ? run
          : {
              ...run,
              updated_at: update.updated_at,
              rows: run.rows.map((row) =>
                row.decision_id !== update.decision_id
                  ? row
                  : {
                      ...row,
                      machine_label: update.machine_label,
                      new_snapshot: update.new_snapshot,
                      new_finding: update.new_finding,
                      new_verdict: update.new_verdict,
                      new_source_url: update.new_source_url,
                      error_message: update.error_message,
                      updated_at: update.updated_at,
                    }
              ),
            }
      );
    },
    async setReviewRowHumanStatus(runId, decisionId, humanStatus, updatedAt) {
      reviewRuns = reviewRuns.map((run) =>
        run.id !== runId
          ? run
          : {
              ...run,
              rows: run.rows.map((row) =>
                row.decision_id !== decisionId
                  ? row
                  : { ...row, human_status: humanStatus, updated_at: updatedAt }
              ),
            }
      );
    },
    async setReviewRunStatus(runId, status, updatedAt) {
      reviewRuns = reviewRuns.map((run) =>
        run.id !== runId ? run : { ...run, status, updated_at: updatedAt }
      );
    },
    async previewUpgradeChecklist(run) {
      return buildPublicUpgradeChecklistLocal(run);
    },
    async createInvestigation(id, title, createdAt) {
      const clean = title.trim();
      if (!clean) throw new Error("Investigation title required.");
      const inv: InvestigationRecord = {
        id,
        title: clean,
        created_at: createdAt,
        updated_at: createdAt,
        items: [],
      };
      investigations = [inv, ...investigations];
      return structuredClone(inv);
    },
    async listInvestigations() {
      return structuredClone(investigations);
    },
    async attachDecisionToInvestigation(investigationId, decisionId, addedAt) {
      const dec = decisions.find((d) => d.id === decisionId);
      if (!dec) throw new Error("Decision not found.");
      const firstCap = dec.captures[0]!;
      const firstEv = firstCap.evidence[0]!;
      investigations = investigations.map((inv) => {
        if (inv.id !== investigationId) return inv;
        if (inv.items.some((i) => i.decision_id === decisionId)) return inv;
        const item: InvestigationItemRecord = {
          investigation_id: investigationId,
          decision_id: decisionId,
          ord: inv.items.length,
          added_at: addedAt,
          title: dec.title,
          question: dec.question,
          mode: dec.mode,
          primary_major: firstCap.major,
          primary_snapshot: firstCap.snapshot,
          primary_finding: firstCap.finding,
          primary_source_url: firstEv.source_url,
        };
        return {
          ...inv,
          updated_at: addedAt,
          items: [...inv.items, item],
        };
      });
    },
    async reorderInvestigationItems(investigationId, orderedDecisionIds, updatedAt) {
      investigations = investigations.map((inv) => {
        if (inv.id !== investigationId) return inv;
        if (inv.items.length !== orderedDecisionIds.length) {
          throw new Error("Reorder list length mismatch.");
        }
        const byId = new Map(inv.items.map((it) => [it.decision_id, it]));
        const reordered = orderedDecisionIds.map((id, ord) => {
          const item = byId.get(id);
          if (!item) throw new Error(`Unknown decision '${id}' in reorder list.`);
          return { ...item, ord };
        });
        return { ...inv, updated_at: updatedAt, items: reordered };
      });
    },
    async deleteInvestigation(investigationId) {
      investigations = investigations.filter((inv) => inv.id !== investigationId);
    },
    async createRecallCard(input) {
      const card: RecallCardRecord = { ...structuredClone(input), last_reviewed_at: null };
      recallCards = [card, ...recallCards];
      return structuredClone(card);
    },
    async listRecallCards() {
      return structuredClone(recallCards);
    },
    async markRecallCardReviewed(cardId, reviewedAt) {
      recallCards = recallCards.map((c) =>
        c.id === cardId ? { ...c, last_reviewed_at: reviewedAt } : c
      );
    },
    async deleteRecallCard(cardId) {
      recallCards = recallCards.filter((c) => c.id !== cardId);
    },
    async stageChapterPack(pack) {
      await verifyPackInMemory(pack);
      const stageId = `stage-${pack.id}-${pack.content_sha256.slice(0, 8)}`;
      stagedPacks.set(stageId, structuredClone(pack));
      return stageId;
    },
    async commitStagedChapterPack(stageId, installedAt) {
      const pack = stagedPacks.get(stageId);
      if (!pack) throw new Error("Staged chapter pack not found.");
      await verifyPackInMemory(pack);
      const summary: InstalledChapterPackSummary = {
        id: pack.id,
        major: pack.major,
        section_id: pack.section_id,
        snapshot: pack.snapshot,
        title: pack.title,
        source_url: pack.source_url,
        size_bytes: pack.size_bytes,
        content_sha256: pack.content_sha256,
        installed_at: installedAt,
        chunk_count: pack.chunks.length,
      };
      installedPacks = [
        { summary, pack: structuredClone(pack) },
        ...installedPacks.filter(
          (entry) =>
            !(entry.summary.major === pack.major && entry.summary.section_id === pack.section_id)
        ),
      ];
      stagedPacks.delete(stageId);
      return structuredClone(summary);
    },
    async abortStagedChapterPack(stageId) {
      stagedPacks.delete(stageId);
    },
    async installChapterPack(pack, installedAt) {
      const stageId = await this.stageChapterPack(pack, installedAt);
      return this.commitStagedChapterPack(stageId, installedAt);
    },
    async listInstalledChapterPacks() {
      return installedPacks.map((entry) => structuredClone(entry.summary));
    },
    async removeChapterPack(packId) {
      installedPacks = installedPacks.filter((entry) => entry.summary.id !== packId);
    },
    async searchChapterPacksLocal(majorFilter, query, limit = 10) {
      const terms = query
        .split(/\s+/)
        .map((t) => t.replace(/^[^A-Za-z0-9_-]+|[^A-Za-z0-9_-]+$/g, "").toLowerCase())
        .filter(Boolean);
      if (terms.length === 0 || limit <= 0) return [];
      const phrase = query.trim().toLowerCase();
      const scored: Array<{ score: number; hit: LocalPackSearchHit }> = [];
      for (const entry of installedPacks) {
        if (majorFilter && entry.summary.major !== majorFilter) continue;
        for (const chunk of entry.pack.chunks) {
          const hay = `${chunk.heading}\n${chunk.body}`.toLowerCase();
          let matched = 0;
          for (const t of terms) {
            if (hay.includes(t)) matched += 1;
          }
          if (matched > 0) {
            const score = matched * 10 + (hay.includes(phrase) ? 10 : 0);
            scored.push({
              score,
              hit: {
                pack_id: entry.summary.id,
                major: entry.summary.major,
                snapshot: entry.summary.snapshot,
                section_title: entry.summary.title,
                chunk_id: chunk.chunk_id,
                heading: chunk.heading,
                source_url: chunk.url,
                excerpt: chunk.body,
                sha256: chunk.sha256,
              },
            });
          }
        }
      }
      scored.sort(
        (a, b) => b.score - a.score || a.hit.chunk_id.localeCompare(b.hit.chunk_id)
      );
      return scored.slice(0, limit).map((s) => s.hit);
    },
    async setProjectProductProfile(projectId, product, selectedVersion, updatedAt) {
      const gates = defaultCatalogGates();
      const cleanProduct = product.trim().toLowerCase();
      const gate = gates.find((g) => g.product.toLowerCase() === cleanProduct);
      if (!gate) {
        throw new Error(`Unknown product catalog: ${product}`);
      }
      if (!isCatalogGateApproved(gate)) {
        throw new Error(`Catalog '${gate.display_name}' is unavailable until independent gates pass.`);
      }
      if (!gate.allowed_versions.includes(selectedVersion)) {
        throw new Error(`Version '${selectedVersion}' is not allowed for product '${cleanProduct}'.`);
      }
      if (!projects.some((p) => p.id === projectId)) {
        throw new Error("Project not found.");
      }
      const next: ProjectProductProfile = {
        project_id: projectId,
        product: cleanProduct,
        allowed_versions: [...gate.allowed_versions],
        selected_version: selectedVersion,
        updated_at: updatedAt,
      };
      productProfiles = [
        next,
        ...productProfiles.filter((p) => p.project_id !== projectId),
      ];
      return structuredClone(next);
    },
    async listProjectProductProfiles() {
      return structuredClone(productProfiles);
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
    createReviewRun: (input) => invoke("create_review_run", { input }),
    listReviewRuns: () => invoke("list_review_runs"),
    updateReviewRowResult: (update) => invoke("update_review_row_result", { update }),
    setReviewRowHumanStatus: (runId, decisionId, humanStatus, updatedAt) =>
      invoke("set_review_row_human_status", { runId, decisionId, humanStatus, updatedAt }),
    setReviewRunStatus: (runId, status, updatedAt) =>
      invoke("set_review_run_status", { runId, status, updatedAt }),
    previewUpgradeChecklist: (run) => invoke("preview_upgrade_checklist", { run }),
    createInvestigation: (id, title, createdAt) =>
      invoke("create_investigation", { id, title, createdAt }),
    listInvestigations: () => invoke("list_investigations"),
    attachDecisionToInvestigation: (investigationId, decisionId, addedAt) =>
      invoke("attach_decision_to_investigation", { investigationId, decisionId, addedAt }),
    reorderInvestigationItems: (investigationId, orderedDecisionIds, updatedAt) =>
      invoke("reorder_investigation_items", { investigationId, orderedDecisionIds, updatedAt }),
    deleteInvestigation: (investigationId) =>
      invoke("delete_investigation", { investigationId }),
    createRecallCard: (input) => invoke("create_recall_card", { input }),
    listRecallCards: () => invoke("list_recall_cards"),
    markRecallCardReviewed: (cardId, reviewedAt) =>
      invoke("mark_recall_card_reviewed", { cardId, reviewedAt }),
    deleteRecallCard: (cardId) => invoke("delete_recall_card", { cardId }),
    stageChapterPack: (pack, stagedAt) => invoke("stage_chapter_pack", { pack, stagedAt }),
    commitStagedChapterPack: (stageId, installedAt) =>
      invoke("commit_staged_chapter_pack", { stageId, installedAt }),
    abortStagedChapterPack: (stageId) => invoke("abort_staged_chapter_pack", { stageId }),
    installChapterPack: (pack, installedAt) =>
      invoke("install_chapter_pack", { pack, installedAt }),
    listInstalledChapterPacks: () => invoke("list_installed_chapter_packs"),
    removeChapterPack: (packId) => invoke("remove_chapter_pack", { packId }),
    searchChapterPacksLocal: (majorFilter, query, limit = 10) =>
      invoke("search_chapter_packs_local", { majorFilter, query, limit }),
    setProjectProductProfile: (projectId, product, selectedVersion, updatedAt) =>
      invoke("set_project_product_profile", {
        projectId,
        product,
        selectedVersion,
        updatedAt,
      }),
    listProjectProductProfiles: () => invoke("list_project_product_profiles"),
  };
}

export function createDefaultDeviceStore(): DeviceStoreClient {
  return isTauriRuntime() ? createTauriDeviceStore() : createMemoryDeviceStore();
}
