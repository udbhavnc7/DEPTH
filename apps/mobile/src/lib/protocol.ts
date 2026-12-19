/**
 * Shared TypeScript contracts matching `contracts/openapi.yaml` and `crates/protocol`.
 * Business invariants are checked here for UI feedback and enforced independently in Rust.
 */

export type Product = "postgresql";
export type Major = "16" | "17";
export type SnapshotState = "ready" | "stale" | "retired";
export type QueryMode = "text" | "sqlstate";
export type RetrievalMethod = "lexical" | "dense" | "rrf" | "direct";
export type ResultOutcome = "matches" | "insufficient" | "conflict" | "clarify";
export type ResultWarning = "lexical_only" | "dense_only" | "stale" | "empty_index";
export type FindingValue = "supported" | "unsupported" | "defined";
export type AnswerStatus = "grounded" | "abstained" | "unavailable";
export type ErrorCode =
  | "invalid_input"
  | "scope_required"
  | "scope_conflict"
  | "unknown_release"
  | "snapshot_retired"
  | "rate_limited"
  | "unavailable"
  | "forbidden"
  | "unauthorized"
  | "internal"
  | "too_large";

export interface Scope {
  product: Product;
  major: Major;
  snapshot: string;
}

export interface CatalogEntry {
  scope: Scope;
  captured_at: string;
  state: SnapshotState;
  coverage: string;
  manifest_sha256: string;
}

export interface Catalog {
  entries: CatalogEntry[];
}

export interface Query {
  scope: Scope;
  mode: QueryMode;
  text: string;
  limit: number;
  trace: boolean;
}

export interface Trace {
  lexical_rank: number | null;
  dense_rank: number | null;
  k: number;
  lexical_part: number;
  dense_part: number;
  rule: string;
}

export interface Hit {
  chunk_id: string;
  rank: number;
  heading: string;
  url: string;
  excerpt: string;
  start_byte: number;
  end_byte: number;
  chunk_sha256: string;
  trace: Trace | null;
}

export interface Timing {
  lexical_ms: number | null;
  dense_ms: number | null;
  fusion_ms: number;
  retrieval_ms: number;
  generation_ms: number | null;
}

export interface Finding {
  predicate: string;
  value: FindingValue;
  label: string;
  evidence: string[];
}

export interface Results {
  request_id: string;
  scope: Scope;
  captured_at: string;
  method: RetrievalMethod;
  outcome: ResultOutcome;
  warning: ResultWarning | null;
  hits: Hit[];
  finding: Finding | null;
  timing: Timing;
}

export interface Claim {
  text: string;
  evidence: string[];
}

export interface Answer {
  results: Results;
  status: AnswerStatus;
  claims: Claim[];
}

export interface ApiError {
  request_id: string;
  code: ErrorCode;
  message: string;
  retryable: boolean;
}

export interface PackChunk {
  chunk_id: string;
  heading: string;
  url: string;
  body: string;
  sha256: string;
}

export interface ChapterPackSummary {
  id: string;
  product: Product;
  major: Major;
  snapshot: string;
  section_id: string;
  title: string;
  source_url: string;
  captured_at: string;
  size_bytes: number;
  content_sha256: string;
}

export interface SignedChapterPack extends ChapterPackSummary {
  signature_hex: string;
  chunks: PackChunk[];
}

const IDENTIFIER_RE = /^[A-Za-z0-9_.-]{1,100}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const SQLSTATE_RE = /^[0-9A-Z]{5}$/;
const PG_URL_RE =
  /^https:\/\/www\.postgresql\.org\/docs\/(16|17)\/[a-z0-9_-]+\.html(#[a-zA-Z0-9_.:-]+)?$/;

function assert(cond: boolean, reason: string): asserts cond {
  if (!cond) {
    throw new Error(reason);
  }
}

function assertExactKeys(obj: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const keys = Object.keys(obj);
  for (const key of keys) {
    assert(allowed.includes(key), `${label}: unexpected property '${key}'`);
  }
  for (const key of allowed) {
    assert(Object.prototype.hasOwnProperty.call(obj, key), `${label}: missing property '${key}'`);
  }
}

export function isValidPgDocUrl(url: string, expectedMajor?: Major): boolean {
  const match = PG_URL_RE.exec(url);
  if (!match) return false;
  if (expectedMajor && match[1] !== expectedMajor) return false;
  return true;
}

export function validateScope(raw: unknown): Scope {
  assert(typeof raw === "object" && raw !== null && !Array.isArray(raw), "scope must be an object");
  const obj = raw as Record<string, unknown>;
  assertExactKeys(obj, ["product", "major", "snapshot"], "Scope");
  assert(obj.product === "postgresql", "Scope: unsupported product");
  assert(obj.major === "16" || obj.major === "17", "Scope: unsupported major");
  assert(
    typeof obj.snapshot === "string" &&
      IDENTIFIER_RE.test(obj.snapshot) &&
      obj.snapshot.startsWith(`pg${obj.major}-`),
    "Scope: invalid snapshot"
  );
  return obj as unknown as Scope;
}

export function validateCatalog(raw: unknown): Catalog {
  assert(typeof raw === "object" && raw !== null && !Array.isArray(raw), "Catalog must be an object");
  const obj = raw as Record<string, unknown>;
  assertExactKeys(obj, ["entries"], "Catalog");
  assert(Array.isArray(obj.entries) && obj.entries.length <= 32, "Catalog: entries out of bounds");
  for (const entry of obj.entries) {
    assert(typeof entry === "object" && entry !== null && !Array.isArray(entry), "CatalogEntry must be an object");
    const e = entry as Record<string, unknown>;
    assertExactKeys(e, ["scope", "captured_at", "state", "coverage", "manifest_sha256"], "CatalogEntry");
    validateScope(e.scope);
    assert(typeof e.captured_at === "string" && !Number.isNaN(Date.parse(e.captured_at)), "CatalogEntry: invalid timestamp");
    assert(e.state === "ready" || e.state === "stale" || e.state === "retired", "CatalogEntry: invalid state");
    assert(typeof e.coverage === "string" && e.coverage.length >= 1 && e.coverage.length <= 256, "CatalogEntry: invalid coverage");
    assert(typeof e.manifest_sha256 === "string" && SHA256_RE.test(e.manifest_sha256), "CatalogEntry: invalid sha256");
  }
  return obj as unknown as Catalog;
}

export function validateQuery(raw: unknown): Query {
  assert(typeof raw === "object" && raw !== null && !Array.isArray(raw), "Query must be an object");
  const obj = raw as Record<string, unknown>;
  assertExactKeys(obj, ["scope", "mode", "text", "limit", "trace"], "Query");
  validateScope(obj.scope);
  assert(obj.mode === "text" || obj.mode === "sqlstate", "Query: invalid mode");
  assert(
    typeof obj.text === "string" &&
      obj.text.length >= 1 &&
      obj.text.length <= 512 &&
      obj.text.trim().length > 0,
    "Query: invalid text"
  );
  if (obj.mode === "sqlstate") {
    assert(SQLSTATE_RE.test(obj.text), "Query: sqlstate must be 5 uppercase ASCII chars");
  }
  assert(
    typeof obj.limit === "number" &&
      Number.isInteger(obj.limit) &&
      obj.limit >= 1 &&
      obj.limit <= 10,
    "Query: invalid limit"
  );
  assert(typeof obj.trace === "boolean", "Query: invalid trace flag");
  return obj as unknown as Query;
}

function validateTrace(raw: unknown): Trace {
  assert(typeof raw === "object" && raw !== null && !Array.isArray(raw), "Trace must be an object");
  const obj = raw as Record<string, unknown>;
  assertExactKeys(obj, ["lexical_rank", "dense_rank", "k", "lexical_part", "dense_part", "rule"], "Trace");
  assert(typeof obj.k === "number" && Number.isInteger(obj.k) && obj.k >= 1, "Trace: invalid k");
  assert(typeof obj.rule === "string" && IDENTIFIER_RE.test(obj.rule), "Trace: invalid rule");
  const checkRank = (rank: unknown, part: unknown, name: string) => {
    assert(
      rank === null || (typeof rank === "number" && Number.isInteger(rank) && rank >= 1),
      `Trace: invalid ${name}_rank`
    );
    assert(typeof part === "number" && Number.isFinite(part) && part >= 0, `Trace: invalid ${name}_part`);
    const expected = rank === null ? 0 : 1 / ((obj.k as number) + (rank as number));
    assert(Math.abs(expected - part) < 1e-12, `Trace: ${name}_part mismatch`);
  };
  checkRank(obj.lexical_rank, obj.lexical_part, "lexical");
  checkRank(obj.dense_rank, obj.dense_part, "dense");
  return obj as unknown as Trace;
}

export function validateResults(raw: unknown): Results {
  assert(typeof raw === "object" && raw !== null && !Array.isArray(raw), "Results must be an object");
  const obj = raw as Record<string, unknown>;
  assertExactKeys(
    obj,
    ["request_id", "scope", "captured_at", "method", "outcome", "warning", "hits", "finding", "timing"],
    "Results"
  );
  assert(typeof obj.request_id === "string" && IDENTIFIER_RE.test(obj.request_id), "Results: invalid request_id");
  const scope = validateScope(obj.scope);
  assert(typeof obj.captured_at === "string" && !Number.isNaN(Date.parse(obj.captured_at)), "Results: invalid captured_at");
  assert(
    obj.method === "lexical" || obj.method === "dense" || obj.method === "rrf" || obj.method === "direct",
    "Results: invalid method"
  );
  assert(
    obj.outcome === "matches" || obj.outcome === "insufficient" || obj.outcome === "conflict" || obj.outcome === "clarify",
    "Results: invalid outcome"
  );
  assert(
    obj.warning === null ||
      obj.warning === "lexical_only" ||
      obj.warning === "dense_only" ||
      obj.warning === "stale" ||
      obj.warning === "empty_index",
    "Results: invalid warning"
  );
  assert(Array.isArray(obj.hits) && obj.hits.length <= 10, "Results: invalid hits array");

  const ids = new Set<string>();
  obj.hits.forEach((rawHit, idx) => {
    assert(typeof rawHit === "object" && rawHit !== null && !Array.isArray(rawHit), "Hit must be an object");
    const h = rawHit as Record<string, unknown>;
    assertExactKeys(
      h,
      ["chunk_id", "rank", "heading", "url", "excerpt", "start_byte", "end_byte", "chunk_sha256", "trace"],
      "Hit"
    );
    assert(typeof h.chunk_id === "string" && IDENTIFIER_RE.test(h.chunk_id) && !ids.has(h.chunk_id), "Hit: duplicate or invalid chunk_id");
    ids.add(h.chunk_id);
    assert(h.rank === idx + 1, "Hit: non-sequential rank");
    assert(typeof h.heading === "string" && h.heading.length >= 1 && h.heading.length <= 512, "Hit: invalid heading");
    assert(typeof h.url === "string" && isValidPgDocUrl(h.url, scope.major), "Hit: wrong-version or disallowed URL");
    assert(typeof h.excerpt === "string" && h.excerpt.length >= 1 && h.excerpt.length <= 4096, "Hit: invalid excerpt");
    assert(typeof h.start_byte === "number" && Number.isInteger(h.start_byte) && h.start_byte >= 0, "Hit: invalid start_byte");
    assert(typeof h.end_byte === "number" && Number.isInteger(h.end_byte) && h.end_byte > h.start_byte, "Hit: invalid end_byte");
    assert(typeof h.chunk_sha256 === "string" && SHA256_RE.test(h.chunk_sha256), "Hit: invalid chunk_sha256");
    if (h.trace !== null) {
      assert(obj.method !== "direct", "Hit: direct mode trace must be null");
      validateTrace(h.trace);
    }
  });

  if (obj.finding !== null) {
    assert(typeof obj.finding === "object" && !Array.isArray(obj.finding), "Finding must be an object");
    const f = obj.finding as Record<string, unknown>;
    assertExactKeys(f, ["predicate", "value", "label", "evidence"], "Finding");
    assert(typeof f.predicate === "string" && IDENTIFIER_RE.test(f.predicate), "Finding: invalid predicate");
    assert(f.value === "supported" || f.value === "unsupported" || f.value === "defined", "Finding: invalid value");
    assert(typeof f.label === "string" && f.label.length >= 1 && f.label.length <= 256, "Finding: invalid label");
    assert(Array.isArray(f.evidence) && f.evidence.length >= 1 && f.evidence.length <= 5, "Finding: invalid evidence");
    for (const id of f.evidence) {
      assert(typeof id === "string" && ids.has(id), "Finding: unknown evidence chunk_id");
    }
  }

  assert(typeof obj.timing === "object" && obj.timing !== null && !Array.isArray(obj.timing), "Timing must be an object");
  const t = obj.timing as Record<string, unknown>;
  assertExactKeys(t, ["lexical_ms", "dense_ms", "fusion_ms", "retrieval_ms", "generation_ms"], "Timing");
  return obj as unknown as Results;
}

export function validateAnswer(raw: unknown): Answer {
  assert(typeof raw === "object" && raw !== null && !Array.isArray(raw), "Answer must be an object");
  const obj = raw as Record<string, unknown>;
  assertExactKeys(obj, ["results", "status", "claims"], "Answer");
  const results = validateResults(obj.results);
  assert(obj.status === "grounded" || obj.status === "abstained" || obj.status === "unavailable", "Answer: invalid status");
  assert(Array.isArray(obj.claims) && obj.claims.length <= 6, "Answer: invalid claims");
  if (obj.status === "grounded") {
    assert(obj.claims.length >= 1, "Answer: grounded status requires claims");
  } else {
    assert(obj.claims.length === 0, "Answer: non-grounded status must have empty claims");
  }
  const visible = new Set(results.hits.map((h) => h.chunk_id));
  for (const rawClaim of obj.claims) {
    assert(typeof rawClaim === "object" && rawClaim !== null && !Array.isArray(rawClaim), "Claim must be an object");
    const c = rawClaim as Record<string, unknown>;
    assertExactKeys(c, ["text", "evidence"], "Claim");
    assert(typeof c.text === "string" && c.text.length >= 1 && c.text.length <= 600, "Claim: invalid text");
    assert(Array.isArray(c.evidence) && c.evidence.length >= 1 && c.evidence.length <= 5, "Claim: invalid evidence");
    const seen = new Set<string>();
    for (const id of c.evidence) {
      assert(typeof id === "string" && visible.has(id) && !seen.has(id), "Claim: invalid or duplicate evidence reference");
      seen.add(id);
    }
  }
  return obj as unknown as Answer;
}

export function validateApiError(raw: unknown): ApiError {
  assert(typeof raw === "object" && raw !== null && !Array.isArray(raw), "ApiError must be an object");
  const obj = raw as Record<string, unknown>;
  assertExactKeys(obj, ["request_id", "code", "message", "retryable"], "ApiError");
  assert(typeof obj.request_id === "string" && IDENTIFIER_RE.test(obj.request_id), "ApiError: invalid request_id");
  assert(typeof obj.message === "string" && obj.message.length >= 1 && obj.message.length <= 256, "ApiError: invalid message");
  assert(typeof obj.retryable === "boolean", "ApiError: invalid retryable");
  return obj as unknown as ApiError;
}

function validatePackSummaryFields(obj: Record<string, unknown>, label: string): void {
  assert(typeof obj.id === "string" && IDENTIFIER_RE.test(obj.id), `${label}: invalid id`);
  assert(obj.product === "postgresql", `${label}: unsupported product`);
  assert(obj.major === "16" || obj.major === "17", `${label}: invalid major`);
  assert(
    typeof obj.snapshot === "string" && IDENTIFIER_RE.test(obj.snapshot),
    `${label}: invalid snapshot`
  );
  assert(
    typeof obj.section_id === "string" && IDENTIFIER_RE.test(obj.section_id),
    `${label}: invalid section_id`
  );
  assert(typeof obj.title === "string" && obj.title.trim().length > 0, `${label}: invalid title`);
  assert(
    typeof obj.source_url === "string" && isValidPgDocUrl(obj.source_url, obj.major),
    `${label}: invalid source_url`
  );
  assert(
    typeof obj.captured_at === "string" && !Number.isNaN(Date.parse(obj.captured_at)),
    `${label}: invalid captured_at`
  );
  assert(typeof obj.size_bytes === "number" && obj.size_bytes > 0, `${label}: invalid size_bytes`);
  assert(
    typeof obj.content_sha256 === "string" && SHA256_RE.test(obj.content_sha256),
    `${label}: invalid content_sha256`
  );
}

export function validateChapterPackSummaries(raw: unknown): ChapterPackSummary[] {
  assert(Array.isArray(raw), "ChapterPackSummary[] must be an array");
  for (const item of raw) {
    assert(typeof item === "object" && item !== null && !Array.isArray(item), "ChapterPackSummary must be object");
    const obj = item as Record<string, unknown>;
    assertExactKeys(
      obj,
      ["id", "product", "major", "snapshot", "section_id", "title", "source_url", "captured_at", "size_bytes", "content_sha256"],
      "ChapterPackSummary"
    );
    validatePackSummaryFields(obj, "ChapterPackSummary");
  }
  return raw as ChapterPackSummary[];
}

export function validateSignedChapterPack(raw: unknown): SignedChapterPack {
  assert(typeof raw === "object" && raw !== null && !Array.isArray(raw), "SignedChapterPack must be object");
  const obj = raw as Record<string, unknown>;
  assertExactKeys(
    obj,
    [
      "id",
      "product",
      "major",
      "snapshot",
      "section_id",
      "title",
      "source_url",
      "captured_at",
      "size_bytes",
      "content_sha256",
      "signature_hex",
      "chunks",
    ],
    "SignedChapterPack"
  );
  validatePackSummaryFields(obj, "SignedChapterPack");
  const major = obj.major as Major;
  assert(
    typeof obj.signature_hex === "string" && /^[0-9a-f]{128}$/.test(obj.signature_hex),
    "SignedChapterPack: invalid signature_hex"
  );
  assert(Array.isArray(obj.chunks) && obj.chunks.length > 0, "SignedChapterPack: empty chunks");
  for (const c of obj.chunks) {
    assert(typeof c === "object" && c !== null && !Array.isArray(c), "PackChunk must be object");
    const ch = c as Record<string, unknown>;
    assertExactKeys(ch, ["chunk_id", "heading", "url", "body", "sha256"], "PackChunk");
    assert(typeof ch.chunk_id === "string" && IDENTIFIER_RE.test(ch.chunk_id), "PackChunk: invalid chunk_id");
    assert(typeof ch.heading === "string" && ch.heading.trim().length > 0, "PackChunk: invalid heading");
    assert(typeof ch.url === "string" && isValidPgDocUrl(ch.url, major), "PackChunk: invalid url");
    assert(typeof ch.body === "string" && ch.body.length > 0, "PackChunk: empty body");
    assert(typeof ch.sha256 === "string" && SHA256_RE.test(ch.sha256), "PackChunk: invalid sha256");
  }
  return obj as unknown as SignedChapterPack;
}
