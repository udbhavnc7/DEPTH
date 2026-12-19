import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./apiAdapter";
import { isValidPgDocUrl, type Major, type Query, type Scope } from "./protocol";

export const MAX_MANIFEST_BYTES = 32 * 1024;
export const MAX_EDITOR_TOKEN_BYTES = 128;

export interface CatalogApprovalGate {
  catalog_id: string;
  product: string;
  display_name: string;
  license_name: string;
  license_reviewed: boolean;
  parser_verified: boolean;
  benchmark_passed: boolean;
  allowed_versions: string[];
}

export interface ProjectProductProfile {
  project_id: string;
  product: string;
  allowed_versions: string[];
  selected_version: string;
  updated_at: string;
}

export interface ManifestSuggestion {
  product: string;
  version: string;
  confidence: "exact" | "ambiguous";
  reason: string;
}

export interface ManifestHintResult {
  filename: string;
  truncated: boolean;
  ambiguous: boolean;
  requires_confirmation: boolean;
  suggestions: ManifestSuggestion[];
  unsupported_mentions: string[];
}

export interface EditorCompanionPreview {
  payload: Query;
  stripped_fields: string[];
}

export function isCatalogGateApproved(gate: CatalogApprovalGate): boolean {
  return gate.license_reviewed && gate.parser_verified && gate.benchmark_passed;
}

export function missingCatalogGates(gate: CatalogApprovalGate): string[] {
  const missing: string[] = [];
  if (!gate.license_reviewed) missing.push("License review");
  if (!gate.parser_verified) missing.push("Parser tests");
  if (!gate.benchmark_passed) missing.push("Judged benchmark");
  return missing;
}

export function defaultCatalogGates(): CatalogApprovalGate[] {
  return [
    {
      catalog_id: "postgresql-official",
      product: "postgresql",
      display_name: "PostgreSQL Official Docs",
      license_name: "PostgreSQL License",
      license_reviewed: true,
      parser_verified: true,
      benchmark_passed: true,
      allowed_versions: ["16", "17"],
    },
    {
      catalog_id: "sqlite-core-r3",
      product: "sqlite",
      display_name: "SQLite Language & PRAGMA Reference",
      license_name: "Public Domain",
      license_reviewed: true,
      parser_verified: true,
      benchmark_passed: true,
      allowed_versions: ["3.46", "3.47"],
    },
    {
      catalog_id: "mysql-external-pending",
      product: "mysql",
      display_name: "MySQL 8.x External Draft",
      license_name: "GPL-2.0 (pending redist review)",
      license_reviewed: false,
      parser_verified: false,
      benchmark_passed: false,
      allowed_versions: ["8.0", "8.4"],
    },
  ];
}

export async function listCatalogApprovalGates(): Promise<CatalogApprovalGate[]> {
  if (isTauriRuntime()) {
    return invoke<CatalogApprovalGate[]>("list_catalog_approval_gates");
  }
  return defaultCatalogGates();
}

function containsVersionToken(haystack: string, token: string): boolean {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
  return re.test(haystack);
}

/**
 * Parses manifest version signals strictly on-device (`F42`).
 * File contents and raw lines never appear in outputs or network requests.
 */
export function parseManifestHintsLocal(filename: string, rawContent: string): ManifestHintResult {
  const safeName = (filename.split(/[/\\]/).pop() || "manifest").slice(0, 64);
  const enc = new TextEncoder();
  const bytes = enc.encode(rawContent);
  const truncated = bytes.length > MAX_MANIFEST_BYTES;
  const slice = truncated
    ? new TextDecoder().decode(bytes.slice(0, MAX_MANIFEST_BYTES))
    : rawContent;

  const lower = slice.toLowerCase();
  const pgVersions = new Set<string>();
  const sqliteVersions = new Set<string>();
  const unsupported = new Set<string>();
  const hasRangeConstraint = [">=", "<=", "~=", "^", "||", " or "].some((m) => lower.includes(m));

  for (const line of lower.split(/\r?\n/).slice(0, 400)) {
    const mentionsPg =
      line.includes("postgres") || line.includes("pg_version") || line.includes("postgresql");
    if (mentionsPg) {
      if (containsVersionToken(line, "16")) pgVersions.add("16");
      if (containsVersionToken(line, "17")) pgVersions.add("17");
      for (const legacy of ["13", "14", "15", "18"]) {
        if (containsVersionToken(line, legacy)) {
          unsupported.add(`postgresql ${legacy}`);
        }
      }
    }
    if (line.includes("sqlite")) {
      if (containsVersionToken(line, "3.46")) sqliteVersions.add("3.46");
      if (containsVersionToken(line, "3.47")) sqliteVersions.add("3.47");
    }
  }

  const totalFound = pgVersions.size + sqliteVersions.size;
  const ambiguous =
    hasRangeConstraint || totalFound > 1 || (totalFound === 0 && unsupported.size > 0);
  const suggestions: ManifestSuggestion[] = [];

  for (const ver of Array.from(pgVersions).sort()) {
    suggestions.push({
      product: "postgresql",
      version: ver,
      confidence: ambiguous ? "ambiguous" : "exact",
      reason: hasRangeConstraint
        ? "Range constraint matched PostgreSQL release"
        : "Detected PostgreSQL version signal locally",
    });
  }
  for (const ver of Array.from(sqliteVersions).sort()) {
    suggestions.push({
      product: "sqlite",
      version: ver,
      confidence: ambiguous ? "ambiguous" : "exact",
      reason: "Detected SQLite version signal locally",
    });
  }

  return {
    filename: safeName,
    truncated,
    ambiguous,
    requires_confirmation: true,
    suggestions,
    unsupported_mentions: Array.from(unsupported).sort(),
  };
}

export async function parseManifestHints(
  filename: string,
  rawContent: string
): Promise<ManifestHintResult> {
  if (isTauriRuntime()) {
    return invoke<ManifestHintResult>("parse_manifest_hints_local", {
      filename,
      rawContent,
    });
  }
  return parseManifestHintsLocal(filename, rawContent);
}

/**
 * Builds strict minimal editor companion preview (`F41`).
 * Only selected token text + active explicit Scope are emitted;
 * file paths, surrounding buffer lines, and private notes are stripped.
 */
export function buildEditorCompanionPreviewLocal(params: {
  selectedToken: string;
  scope: Scope;
  filePath?: string;
  surroundingCode?: string;
  privateNotes?: string;
}): EditorCompanionPreview {
  const trimmed = params.selectedToken.trim();
  if (!trimmed) {
    throw new Error("Select a single identifier, command, or SQLSTATE token first.");
  }
  if (/[\r\n]/.test(trimmed)) {
    throw new Error("Editor lookup sends one selected token only, not multiline source blocks.");
  }
  if (new TextEncoder().encode(trimmed).length > MAX_EDITOR_TOKEN_BYTES) {
    throw new Error("Selected token exceeds 128 byte limit.");
  }
  const cleanToken = trimmed.replace(/\s+/g, " ");
  const isSqlstate = /^[0-9A-Za-z]{5}$/.test(cleanToken) && /\d/.test(cleanToken);

  const stripped: string[] = [];
  if (params.filePath?.trim()) stripped.push("file_path");
  if (params.surroundingCode?.trim()) stripped.push("surrounding_buffer");
  if (params.privateNotes?.trim()) stripped.push("private_notes");

  return {
    payload: {
      scope: {
        product: "postgresql",
        major: params.scope.major,
        snapshot: params.scope.snapshot,
      },
      mode: isSqlstate ? "sqlstate" : "text",
      text: cleanToken,
      limit: 5,
      trace: false,
    },
    stripped_fields: stripped,
  };
}

export async function previewEditorCompanion(params: {
  selectedToken: string;
  scope: Scope;
  filePath?: string;
  surroundingCode?: string;
  privateNotes?: string;
}): Promise<EditorCompanionPreview> {
  if (isTauriRuntime()) {
    return invoke<EditorCompanionPreview>("preview_editor_companion", {
      selectedToken: params.selectedToken,
      major: params.scope.major,
      snapshot: params.scope.snapshot,
      hadFilePath: Boolean(params.filePath?.trim()),
      hadSurroundingCode: Boolean(params.surroundingCode?.trim()),
      hadPrivateNotes: Boolean(params.privateNotes?.trim()),
    });
  }
  return buildEditorCompanionPreviewLocal(params);
}

// ---------- Isolated R3 Team Collection Client (F40) ----------

export type TeamRole = "owner" | "editor" | "viewer";

export interface TeamMemberRecord {
  space_id: string;
  member_id: string;
  tenant_id: string;
  role: TeamRole;
  status: "active" | "revoked";
  added_at: string;
  revoked_at: string | null;
}

export interface TeamFindingRecord {
  record_id: string;
  space_id: string;
  tenant_id: string;
  author_member_id: string;
  title: string;
  major: Major;
  snapshot: string;
  finding_label: string;
  excerpt: string;
  source_url: string;
  captured_at: string;
  published_at: string;
}

export interface TeamAuditRecord {
  seq: number;
  space_id: string;
  actor_id: string;
  action: string;
  target_id: string;
  outcome: "allowed" | "denied";
  occurred_at: string;
}

export class TeamAccessDeniedError extends Error {
  readonly status = 403;
  constructor(message: string) {
    super(message);
    this.name = "TeamAccessDeniedError";
  }
}

export interface TeamSpaceClient {
  getDefaultSpace(): { space_id: string; tenant_id: string; name: string };
  listMembers(tenantId: string, actorId: string, spaceId: string): Promise<TeamMemberRecord[]>;
  addMember(
    tenantId: string,
    actorId: string,
    spaceId: string,
    memberId: string,
    role: TeamRole
  ): Promise<TeamMemberRecord>;
  removeMember(
    tenantId: string,
    actorId: string,
    spaceId: string,
    memberId: string
  ): Promise<void>;
  recordConsent(
    tenantId: string,
    actorId: string,
    spaceId: string,
    policyVersion: string
  ): Promise<void>;
  publishPublicFinding(
    tenantId: string,
    actorId: string,
    input: {
      record_id: string;
      space_id: string;
      title: string;
      major: Major;
      snapshot: string;
      finding_label: string;
      excerpt: string;
      source_url: string;
      captured_at: string;
    }
  ): Promise<TeamFindingRecord>;
  getFinding(
    tenantId: string,
    callerId: string,
    spaceId: string,
    recordId: string
  ): Promise<TeamFindingRecord>;
  listFindings(tenantId: string, callerId: string, spaceId: string): Promise<TeamFindingRecord[]>;
  deleteFinding(
    tenantId: string,
    callerId: string,
    spaceId: string,
    recordId: string
  ): Promise<void>;
  listAudit(tenantId: string, callerId: string, spaceId: string): Promise<TeamAuditRecord[]>;
}

/**
 * Separate in-memory team client matching the isolated `/team/v1` service rules (`10_TEAMS_PRD.md`).
 */
export function createMemoryTeamSpaceClient(): TeamSpaceClient {
  const defaultSpace = {
    space_id: "space-team-pg",
    tenant_id: "tenant-default",
    name: "Release Upgrade Review Space",
  };
  const spaces = new Map<string, { tenant_id: string; name: string }>();
  spaces.set(defaultSpace.space_id, {
    tenant_id: defaultSpace.tenant_id,
    name: defaultSpace.name,
  });

  const members = new Map<string, TeamMemberRecord>();
  members.set(`${defaultSpace.space_id}:lead-owner`, {
    space_id: defaultSpace.space_id,
    member_id: "lead-owner",
    tenant_id: defaultSpace.tenant_id,
    role: "owner",
    status: "active",
    added_at: "2026-12-19T00:00:00Z",
    revoked_at: null,
  });
  members.set(`${defaultSpace.space_id}:teammate-viewer`, {
    space_id: defaultSpace.space_id,
    member_id: "teammate-viewer",
    tenant_id: defaultSpace.tenant_id,
    role: "viewer",
    status: "active",
    added_at: "2026-12-19T00:00:00Z",
    revoked_at: null,
  });

  const consents = new Set<string>([`${defaultSpace.space_id}:lead-owner`]);
  const findings = new Map<string, TeamFindingRecord>();
  const audit: TeamAuditRecord[] = [];
  let seq = 1;

  function logAudit(
    space_id: string,
    actor_id: string,
    action: string,
    target_id: string,
    outcome: "allowed" | "denied"
  ) {
    audit.unshift({
      seq: seq++,
      space_id,
      actor_id,
      action,
      target_id,
      outcome,
      occurred_at: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    });
  }

  function requireActiveRole(
    tenantId: string,
    spaceId: string,
    callerId: string,
    roles: TeamRole[],
    action: string,
    targetId: string
  ): TeamMemberRecord {
    const space = spaces.get(spaceId);
    if (!space || space.tenant_id !== tenantId) {
      logAudit(spaceId, callerId, action, targetId, "denied");
      throw new TeamAccessDeniedError("Access denied (403): cross-tenant or unknown team space.");
    }
    const rec = members.get(`${spaceId}:${callerId}`);
    if (!rec || rec.status !== "active" || rec.tenant_id !== tenantId) {
      logAudit(spaceId, callerId, action, targetId, "denied");
      throw new TeamAccessDeniedError(
        "Access denied (403): member removed, revoked, or unauthorized."
      );
    }
    if (!roles.includes(rec.role)) {
      logAudit(spaceId, callerId, action, targetId, "denied");
      throw new TeamAccessDeniedError(`Access denied (403): ${rec.role} cannot perform ${action}.`);
    }
    return rec;
  }

  return {
    getDefaultSpace() {
      return defaultSpace;
    },
    async listMembers(tenantId, actorId, spaceId) {
      requireActiveRole(
        tenantId,
        spaceId,
        actorId,
        ["owner", "editor", "viewer"],
        "member_list",
        spaceId
      );
      return Array.from(members.values()).filter(
        (m) => m.space_id === spaceId && m.tenant_id === tenantId
      );
    },
    async addMember(tenantId, actorId, spaceId, memberId, role) {
      const cleanId = memberId.trim();
      if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{1,63}$/.test(cleanId)) {
        throw new Error("Member ID must be alphanumeric/slug (2-64 chars).");
      }
      requireActiveRole(tenantId, spaceId, actorId, ["owner"], "member_add", cleanId);
      const rec: TeamMemberRecord = {
        space_id: spaceId,
        member_id: cleanId,
        tenant_id: tenantId,
        role,
        status: "active",
        added_at: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
        revoked_at: null,
      };
      members.set(`${spaceId}:${cleanId}`, rec);
      logAudit(spaceId, actorId, "member_add", cleanId, "allowed");
      return rec;
    },
    async removeMember(tenantId, actorId, spaceId, memberId) {
      requireActiveRole(tenantId, spaceId, actorId, ["owner"], "member_revoke", memberId);
      if (actorId === memberId) {
        throw new Error("Owner cannot revoke their own membership.");
      }
      const existing = members.get(`${spaceId}:${memberId}`);
      if (!existing || existing.tenant_id !== tenantId) {
        throw new Error("Member not found in space.");
      }
      members.set(`${spaceId}:${memberId}`, {
        ...existing,
        status: "revoked",
        revoked_at: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
      });
      logAudit(spaceId, actorId, "member_revoke", memberId, "allowed");
    },
    async recordConsent(tenantId, actorId, spaceId, policyVersion) {
      requireActiveRole(
        tenantId,
        spaceId,
        actorId,
        ["owner", "editor", "viewer"],
        "consent_record",
        actorId
      );
      if (!policyVersion.trim()) throw new Error("Consent policy version required.");
      consents.add(`${spaceId}:${actorId}`);
      logAudit(spaceId, actorId, "consent_record", actorId, "allowed");
    },
    async publishPublicFinding(tenantId, actorId, input) {
      requireActiveRole(
        tenantId,
        input.space_id,
        actorId,
        ["owner", "editor"],
        "finding_publish",
        input.record_id
      );
      if (!consents.has(`${input.space_id}:${actorId}`)) {
        logAudit(input.space_id, actorId, "finding_publish", input.record_id, "denied");
        throw new TeamAccessDeniedError(
          "Consent required before publishing public findings to the team space."
        );
      }
      if (!isValidPgDocUrl(input.source_url, input.major)) {
        throw new Error("Only official PostgreSQL documentation links matching release can be shared.");
      }
      const rec: TeamFindingRecord = {
        ...input,
        tenant_id: tenantId,
        author_member_id: actorId,
        title: input.title.trim().slice(0, 120),
        published_at: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
      };
      findings.set(rec.record_id, rec);
      logAudit(input.space_id, actorId, "finding_publish", rec.record_id, "allowed");
      return rec;
    },
    async getFinding(tenantId, callerId, spaceId, recordId) {
      requireActiveRole(
        tenantId,
        spaceId,
        callerId,
        ["owner", "editor", "viewer"],
        "finding_read",
        recordId
      );
      const found = findings.get(recordId);
      if (!found || found.space_id !== spaceId || found.tenant_id !== tenantId) {
        throw new Error("Team finding record not found.");
      }
      logAudit(spaceId, callerId, "finding_read", recordId, "allowed");
      return found;
    },
    async listFindings(tenantId, callerId, spaceId) {
      requireActiveRole(
        tenantId,
        spaceId,
        callerId,
        ["owner", "editor", "viewer"],
        "finding_list",
        spaceId
      );
      return Array.from(findings.values()).filter(
        (f) => f.space_id === spaceId && f.tenant_id === tenantId
      );
    },
    async deleteFinding(tenantId, callerId, spaceId, recordId) {
      requireActiveRole(
        tenantId,
        spaceId,
        callerId,
        ["owner", "editor"],
        "finding_delete",
        recordId
      );
      const found = findings.get(recordId);
      if (!found || found.space_id !== spaceId || found.tenant_id !== tenantId) {
        throw new Error("Team finding record not found.");
      }
      findings.delete(recordId);
      logAudit(spaceId, callerId, "finding_delete", recordId, "allowed");
    },
    async listAudit(tenantId, callerId, spaceId) {
      requireActiveRole(tenantId, spaceId, callerId, ["owner"], "audit_list", spaceId);
      return audit.filter((a) => a.space_id === spaceId);
    },
  };
}
