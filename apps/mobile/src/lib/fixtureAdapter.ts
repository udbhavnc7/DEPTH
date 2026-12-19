import abstainJson from "../../../../contracts/examples/abstain.json";
import answer16Json from "../../../../contracts/examples/answer16.json";
import answer17Json from "../../../../contracts/examples/answer17.json";
import catalogJson from "../../../../contracts/examples/catalog.json";
import results16Json from "../../../../contracts/examples/results16.json";
import results17Json from "../../../../contracts/examples/results17.json";
import {
  type Answer,
  type Catalog,
  type ChapterPackSummary,
  type Major,
  type Query,
  type Results,
  type Scope,
  type SignedChapterPack,
  validateAnswer,
  validateCatalog,
  validateQuery,
  validateResults,
} from "./protocol";

export interface SearchAdapter {
  readonly isFixture: boolean;
  getCatalog(signal?: AbortSignal): Promise<Catalog>;
  search(query: Query, signal?: AbortSignal): Promise<Results>;
  ask?(query: Query, signal?: AbortSignal): Promise<Answer>;
  fetchChapterPacks?(signal?: AbortSignal): Promise<ChapterPackSummary[]>;
  downloadChapterPack?(
    snapshot: string,
    sectionId: string,
    signal?: AbortSignal
  ): Promise<SignedChapterPack>;
}

const FIXTURE_CATALOG: Catalog = validateCatalog(catalogJson);

const SQLSTATE_FIXTURES: Record<
  string,
  { condition: string; excerpt: string; len: number; sha: string }
> = {
  "23505": {
    condition: "unique_violation",
    excerpt:
      "Error Code: 23505 · Condition Name: unique_violation (Class 23 — Integrity Constraint Violation)",
    len: 99,
    sha: "095d3ed21a4d4c0a1485c9c6b7816080ad21a30a1d955348f8cf566041c6a4f6",
  },
  "23503": {
    condition: "foreign_key_violation",
    excerpt:
      "Error Code: 23503 · Condition Name: foreign_key_violation (Class 23 — Integrity Constraint Violation)",
    len: 104,
    sha: "aafea0d66ebf2532bda4c16e3e1d6d5e3f469942720da5022695f405ca0c0468",
  },
};

function buildFixtureResults(query: Query): Results {
  if (query.mode === "sqlstate") {
    const entry = SQLSTATE_FIXTURES[query.text];
    if (!entry) {
      const empty = structuredClone(abstainJson.results) as Results;
      empty.scope = { ...query.scope };
      empty.method = "direct";
      empty.request_id = `fixture-sql-${query.scope.major}`;
      return validateResults(empty);
    }
    const chunkId = `c${query.scope.major}-err-${query.text}`;
    return validateResults({
      request_id: `fixture-sql-${query.scope.major}`,
      scope: { ...query.scope },
      captured_at: "2026-12-18T00:00:00Z",
      method: "direct",
      outcome: "matches",
      warning: null,
      hits: [
        {
          chunk_id: chunkId,
          rank: 1,
          heading: `Appendix A · SQLSTATE ${query.text}`,
          url: `https://www.postgresql.org/docs/${query.scope.major}/errcodes-appendix.html`,
          excerpt: entry.excerpt,
          start_byte: 0,
          end_byte: entry.len,
          chunk_sha256: entry.sha,
          trace: null,
        },
      ],
      finding: {
        predicate: `sqlstate.${query.text}`,
        value: "defined",
        label: `${query.text} · ${entry.condition}`,
        evidence: [chunkId],
      },
      timing: {
        lexical_ms: 1,
        dense_ms: null,
        fusion_ms: 0,
        retrieval_ms: 1,
        generation_ms: null,
      },
    });
  }

  const lower = query.text.toLowerCase();
  const isMergeReturning =
    lower.includes("merge") && (lower.includes("returning") || lower.includes("return"));

  if (isMergeReturning) {
    const raw = query.scope.major === "16" ? results16Json : results17Json;
    const validated = validateResults(structuredClone(raw));
    if (!query.trace) {
      return {
        ...validated,
        hits: validated.hits.map((h) => ({ ...h, trace: null })),
      };
    }
    return validated;
  }

  if (
    lower.includes("max_connections") ||
    (lower.includes("simultaneous") && lower.includes("connect")) ||
    (lower.includes("clients") && lower.includes("connect"))
  ) {
    const chunkId = `c${query.scope.major}-max-conn`;
    return validateResults({
      request_id: `fixture-conn-${query.scope.major}`,
      scope: { ...query.scope },
      captured_at: "2026-12-18T00:00:00Z",
      method: "rrf",
      outcome: lower.includes("my server") ? "clarify" : "matches",
      warning: null,
      hits: [
        {
          chunk_id: chunkId,
          rank: 1,
          heading: "max_connections",
          url: `https://www.postgresql.org/docs/${query.scope.major}/runtime-config-connection.html#GUC-MAX-CONNECTIONS`,
          excerpt:
            "max_connections (integer): Determines the maximum number of concurrent connections to the database server. The default is typically 100 connections.",
          start_byte: 0,
          end_byte: 148,
          chunk_sha256: "78574bd482f9bcab177c8317d4e37b06ab9cc2c1a2758e89eb30b546ec321c58",
          trace: query.trace
            ? {
                lexical_rank: lower.includes("max_connections") ? 1 : null,
                dense_rank: 1,
                k: 60,
                lexical_part: lower.includes("max_connections") ? 1 / 61 : 0,
                dense_part: 1 / 61,
                rule: "rrf-v1",
              }
            : null,
        },
      ],
      finding: null,
      timing: {
        lexical_ms: 2,
        dense_ms: 8,
        fusion_ms: 1,
        retrieval_ms: 10,
        generation_ms: null,
      },
    });
  }

  const base = structuredClone(abstainJson.results) as Results;
  base.scope = { ...query.scope };
  base.request_id = `fixture-${query.scope.major}`;
  return validateResults(base);
}

export function createFixtureAdapter(delayMs = 25): SearchAdapter {
  return {
    isFixture: true,
    async getCatalog(signal?: AbortSignal): Promise<Catalog> {
      await waitWithAbort(delayMs, signal);
      return FIXTURE_CATALOG;
    },
    async search(query: Query, signal?: AbortSignal): Promise<Results> {
      const valid = validateQuery(query);
      await waitWithAbort(delayMs, signal);
      return buildFixtureResults(valid);
    },
    async ask(query: Query, signal?: AbortSignal): Promise<Answer> {
      const valid = validateQuery(query);
      await waitWithAbort(delayMs, signal);
      const lower = valid.text.toLowerCase();
      if (lower.includes("my server") || lower.includes("actual")) {
        const res = buildFixtureResults(valid);
        return validateAnswer({
          results: res,
          status: "abstained",
          claims: [],
        });
      }
      if (lower.includes("merge") && (lower.includes("returning") || lower.includes("return"))) {
        const raw = valid.scope.major === "16" ? answer16Json : answer17Json;
        return validateAnswer(structuredClone(raw));
      }
      const res = buildFixtureResults(valid);
      if (res.hits.length === 0) {
        return validateAnswer({
          results: res,
          status: "abstained",
          claims: [],
        });
      }
      const first = res.hits[0]!;
      return validateAnswer({
        results: res,
        status: "grounded",
        claims: [
          {
            text: `PostgreSQL ${valid.scope.major} documents ${first.heading} in the selected manual.`,
            evidence: [first.chunk_id],
          },
        ],
      });
    },
  };
}

export function defaultScopeForMajor(major: Major): Scope {
  const entry = FIXTURE_CATALOG.entries.find(
    (e) => e.scope.major === major && e.state === "ready"
  );
  return entry
    ? entry.scope
    : { product: "postgresql", major, snapshot: `pg${major}-fixture` };
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    if (signal?.aborted) {
      return Promise.reject(new DOMException("Aborted", "AbortError"));
    }
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
