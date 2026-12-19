import { invoke } from "@tauri-apps/api/core";
import {
  type Answer,
  type ApiError,
  type Catalog,
  type ChapterPackSummary,
  type Major,
  type Query,
  type Results,
  type Scope,
  type SignedChapterPack,
  validateAnswer,
  validateApiError,
  validateCatalog,
  validateChapterPackSummaries,
  validateQuery,
  validateResults,
  validateSignedChapterPack,
} from "./protocol";
import type { SearchAdapter } from "./fixtureAdapter";

export class ApiRequestError extends Error {
  readonly status: number;
  readonly apiError?: ApiError;

  constructor(message: string, status: number, apiError?: ApiError) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    if (apiError !== undefined) {
      this.apiError = apiError;
    }
  }
}

export interface RuntimeInfo {
  app_version: string;
  build_channel: string;
  fixture_mode_allowed: boolean;
  api_origin_configured: boolean;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getTauriRuntimeInfo(): Promise<RuntimeInfo | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<RuntimeInfo>("runtime_info");
  } catch {
    return null;
  }
}

function parseTauriInvokeError(err: unknown): never {
  const rawMsg = err instanceof Error ? err.message : String(err);
  const match = /^DEPTH_API_ERROR:(\d+):([\s\S]+)$/.exec(rawMsg);
  if (match) {
    const status = Number(match[1]);
    try {
      const apiErr = validateApiError(JSON.parse(match[2]!));
      throw new ApiRequestError(apiErr.message, status, apiErr);
    } catch (inner) {
      if (inner instanceof ApiRequestError) throw inner;
    }
  }
  throw err instanceof Error ? err : new Error(rawMsg);
}

async function invokeWithAbort<T>(
  cmd: string,
  args?: Record<string, unknown>,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }
  try {
    const result = await invoke<T>(cmd, args);
    if (signal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }
    return result;
  } catch (err) {
    if (signal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }
    return parseTauriInvokeError(err);
  }
}

export function createTauriApiAdapter(): SearchAdapter {
  return {
    isFixture: false,

    async getCatalog(signal?: AbortSignal): Promise<Catalog> {
      const raw = await invokeWithAbort<unknown>("fetch_corpora", undefined, signal);
      return validateCatalog(raw);
    },

    async search(query: Query, signal?: AbortSignal): Promise<Results> {
      const validQuery = validateQuery(query);
      const raw = await invokeWithAbort<unknown>("search_passages", { query: validQuery }, signal);
      const validated = validateResults(raw);
      if (
        validated.scope.major !== validQuery.scope.major ||
        validated.scope.snapshot !== validQuery.scope.snapshot
      ) {
        throw new Error("Scope mismatch in server response.");
      }
      return validated;
    },

    async ask(query: Query, signal?: AbortSignal): Promise<Answer> {
      const validQuery = validateQuery(query);
      const raw = await invokeWithAbort<unknown>("ask_explanation", { query: validQuery }, signal);
      const validated = validateAnswer(raw);
      if (
        validated.results.scope.major !== validQuery.scope.major ||
        validated.results.scope.snapshot !== validQuery.scope.snapshot
      ) {
        throw new Error("Scope mismatch in explanation response.");
      }
      return validated;
    },

    async fetchChapterPacks(signal?: AbortSignal): Promise<ChapterPackSummary[]> {
      const raw = await invokeWithAbort<unknown>(
        "fetch_available_chapter_packs",
        undefined,
        signal
      );
      return validateChapterPackSummaries(raw);
    },

    async downloadChapterPack(
      snapshot: string,
      sectionId: string,
      signal?: AbortSignal
    ): Promise<SignedChapterPack> {
      const raw = await invokeWithAbort<unknown>(
        "download_chapter_pack_for_staging",
        { snapshot, sectionId },
        signal
      );
      return validateSignedChapterPack(raw);
    },
  };
}

export function isAllowedApiOrigin(origin: string, isDev: boolean): boolean {
  try {
    const parsed = new URL(origin);
    if (
      parsed.username ||
      parsed.password ||
      parsed.pathname !== "/" ||
      parsed.search ||
      parsed.hash
    ) {
      return false;
    }
    if (parsed.protocol === "https:") {
      return true;
    }
    if (
      isDev &&
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function createApiAdapter(origin: string): SearchAdapter {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const isDev = Boolean(import.meta.env?.DEV || import.meta.env?.MODE === "test");
  if (!isAllowedApiOrigin(cleanOrigin, isDev)) {
    throw new Error("Disallowed DEPTH API origin configuration.");
  }

  const parseError = async (resp: Response): Promise<never> => {
    let apiErr: ApiError | undefined;
    try {
      const json: unknown = await resp.json();
      apiErr = validateApiError(json);
    } catch {
      apiErr = undefined;
    }
    throw new ApiRequestError(
      apiErr?.message ?? `Service returned HTTP ${resp.status}`,
      resp.status,
      apiErr
    );
  };

  return {
    isFixture: false,

    async getCatalog(signal?: AbortSignal): Promise<Catalog> {
      if (isTauriRuntime()) {
        try {
          const raw = await invoke<unknown>("fetch_corpora");
          return validateCatalog(raw);
        } catch {
          // Fall back to direct fetch only if Tauri command not configured with DEPTH_API_ORIGIN
        }
      }
      const res = await fetch(`${cleanOrigin}/v1/corpora`, {
        method: "GET",
        headers: { Accept: "application/json" },
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) return parseError(res);
      const raw: unknown = await res.json();
      return validateCatalog(raw);
    },

    async search(query: Query, signal?: AbortSignal): Promise<Results> {
      const validQuery = validateQuery(query);
      if (isTauriRuntime()) {
        try {
          const raw = await invoke<unknown>("search_passages", { query: validQuery });
          return validateResults(raw);
        } catch {
          // Fall back only when native env did not set DEPTH_API_ORIGIN
        }
      }
      const res = await fetch(`${cleanOrigin}/v1/search`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(validQuery),
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) return parseError(res);
      const raw: unknown = await res.json();
      const validated = validateResults(raw);
      if (
        validated.scope.major !== validQuery.scope.major ||
        validated.scope.snapshot !== validQuery.scope.snapshot
      ) {
        throw new Error("Scope mismatch in server response.");
      }
      return validated;
    },

    async ask(query: Query, signal?: AbortSignal): Promise<Answer> {
      const validQuery = validateQuery(query);
      if (isTauriRuntime()) {
        try {
          const raw = await invoke<unknown>("ask_explanation", { query: validQuery });
          return validateAnswer(raw);
        } catch {
          // Fall back when native env did not set DEPTH_API_ORIGIN
        }
      }
      const res = await fetch(`${cleanOrigin}/v1/ask`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(validQuery),
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) return parseError(res);
      const raw: unknown = await res.json();
      const validated = validateAnswer(raw);
      if (
        validated.results.scope.major !== validQuery.scope.major ||
        validated.results.scope.snapshot !== validQuery.scope.snapshot
      ) {
        throw new Error("Scope mismatch in explanation response.");
      }
      return validated;
    },

    async fetchChapterPacks(signal?: AbortSignal): Promise<ChapterPackSummary[]> {
      if (isTauriRuntime()) {
        try {
          const raw = await invoke<unknown>("fetch_available_chapter_packs");
          return validateChapterPackSummaries(raw);
        } catch {
          // Fall back when native env did not set DEPTH_API_ORIGIN
        }
      }
      const res = await fetch(`${cleanOrigin}/v1/packs`, {
        method: "GET",
        headers: { Accept: "application/json" },
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) return parseError(res);
      const raw: unknown = await res.json();
      return validateChapterPackSummaries(raw);
    },

    async downloadChapterPack(
      snapshot: string,
      sectionId: string,
      signal?: AbortSignal
    ): Promise<SignedChapterPack> {
      if (isTauriRuntime()) {
        try {
          const raw = await invoke<unknown>("download_chapter_pack_for_staging", {
            snapshot,
            sectionId,
          });
          return validateSignedChapterPack(raw);
        } catch {
          // Fall back when native env did not set DEPTH_API_ORIGIN
        }
      }
      const res = await fetch(
        `${cleanOrigin}/v1/packs/${encodeURIComponent(snapshot)}/${encodeURIComponent(sectionId)}`,
        {
          method: "GET",
          headers: { Accept: "application/json" },
          ...(signal ? { signal } : {}),
        }
      );
      if (!res.ok) return parseError(res);
      const raw: unknown = await res.json();
      return validateSignedChapterPack(raw);
    },
  };
}

export function resolveScopeFromCatalog(catalog: Catalog | null, major: Major): Scope {
  const ready = catalog?.entries.find((e) => e.scope.major === major && e.state === "ready");
  if (ready) return ready.scope;
  const stale = catalog?.entries.find((e) => e.scope.major === major && e.state === "stale");
  if (stale) return stale.scope;
  return { product: "postgresql", major, snapshot: `pg${major}-seed` };
}
