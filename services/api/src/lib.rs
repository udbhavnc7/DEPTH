//! Public Axum HTTP router and private operator router for DEPTH.

pub mod team;
pub use team::{build_team_router, TeamState};

use axum::{
    body::Bytes,
    extract::{Path as AxumPath, State},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use depth_answer::{
    explain_results, DisabledProvider, ExplanationProvider, OllamaProvider,
    GENERATION_DEADLINE_SECS,
};
use depth_index::{clean_section_title, CatalogRegistry, SnapshotIndex};
use depth_lua_host::LuaPolicyEngine;
use depth_protocol::{
    pack::{
        build_signed_chapter_pack_with_seed, ChapterPackSummary, PackChunk, SignedChapterPack,
        DEV_PACK_SEED,
    },
    sha256_hex, ErrorCode, ErrorResponse, Evaluation, Job, JobState, Query, QueryMode, RequestId,
    Sha256Hex, SnapshotId, SnapshotState,
};
use depth_retrieval::{execute_hybrid_search, DenseEncoder};
use serde::Serialize;
use std::sync::{
    atomic::{AtomicU64, AtomicUsize, Ordering},
    Arc, RwLock,
};
use std::time::Duration;
use tokio::sync::Semaphore;

pub const MAX_QUERY_BODY_BYTES: usize = 4096;
pub const SEARCH_TIMEOUT_SECS: u64 = 2;

#[derive(Debug, Clone)]
pub struct ApiConfig {
    pub workers: usize,
    pub queue_limit: usize,
    pub operator_token: Option<String>,
    pub allow_dev_cors: bool,
    pub generation_mode: String,
    pub ollama_origin: Option<String>,
    pub generator_rev: Option<String>,
}

impl Default for ApiConfig {
    fn default() -> Self {
        Self {
            workers: 2,
            queue_limit: 8,
            operator_token: None,
            allow_dev_cors: false,
            generation_mode: "disabled".to_string(),
            ollama_origin: None,
            generator_rev: None,
        }
    }
}

impl ApiConfig {
    pub fn from_env() -> Self {
        let workers = std::env::var("DEPTH_WORKERS")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .filter(|&n| n > 0 && n <= 32)
            .unwrap_or(2);
        let queue_limit = std::env::var("DEPTH_QUEUE_LIMIT")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .filter(|&n| n > 0 && n <= 256)
            .unwrap_or(8);
        let operator_token = std::env::var("DEPTH_OPERATOR_TOKEN")
            .ok()
            .filter(|s| !s.trim().is_empty());
        let allow_dev_cors = std::env::var("DEPTH_BUILD_CHANNEL")
            .map(|c| c == "development")
            .unwrap_or(false);
        let generation_mode = std::env::var("DEPTH_GENERATION")
            .unwrap_or_else(|_| "disabled".to_string());
        let ollama_origin = std::env::var("DEPTH_OLLAMA_ORIGIN")
            .ok()
            .filter(|s| !s.trim().is_empty());
        let generator_rev = std::env::var("DEPTH_GENERATOR_REV")
            .ok()
            .filter(|s| !s.trim().is_empty());
        Self {
            workers,
            queue_limit,
            operator_token,
            allow_dev_cors,
            generation_mode,
            ollama_origin,
            generator_rev,
        }
    }

    pub fn build_provider(&self) -> Arc<dyn ExplanationProvider> {
        if self.generation_mode == "ollama" {
            if let (Some(origin), Some(rev)) = (&self.ollama_origin, &self.generator_rev) {
                if let Ok(p) = OllamaProvider::new(origin, rev) {
                    return Arc::new(p);
                }
            }
        }
        Arc::new(DisabledProvider)
    }
}

pub struct AppState {
    pub registry: RwLock<CatalogRegistry>,
    pub worker_semaphore: Arc<Semaphore>,
    pub generation_semaphore: Arc<Semaphore>,
    pub queued: AtomicUsize,
    pub queue_limit: usize,
    pub req_seq: AtomicU64,
    pub operator_token: Option<String>,
    pub provider: Arc<dyn ExplanationProvider>,
    pub encoder: Option<Arc<dyn DenseEncoder>>,
    pub allow_dev_cors: bool,
}

impl AppState {
    pub fn new(registry: CatalogRegistry, config: &ApiConfig) -> Arc<Self> {
        Self::with_components(registry, config, config.build_provider(), None)
    }

    pub fn with_provider(
        registry: CatalogRegistry,
        config: &ApiConfig,
        provider: Arc<dyn ExplanationProvider>,
    ) -> Arc<Self> {
        Self::with_components(registry, config, provider, None)
    }

    pub fn with_components(
        registry: CatalogRegistry,
        config: &ApiConfig,
        provider: Arc<dyn ExplanationProvider>,
        encoder: Option<Arc<dyn DenseEncoder>>,
    ) -> Arc<Self> {
        Arc::new(Self {
            registry: RwLock::new(registry),
            worker_semaphore: Arc::new(Semaphore::new(config.workers)),
            generation_semaphore: Arc::new(Semaphore::new(config.workers)),
            queued: AtomicUsize::new(0),
            queue_limit: config.queue_limit,
            req_seq: AtomicU64::new(1),
            operator_token: config.operator_token.clone(),
            provider,
            encoder,
            allow_dev_cors: config.allow_dev_cors,
        })
    }

    pub fn next_request_id(&self) -> RequestId {
        let seq = self.req_seq.fetch_add(1, Ordering::Relaxed);
        let pid = std::process::id();
        RequestId::parse(format!("req-{pid}-{seq}")).expect("generated request_id is valid")
    }
}

fn apply_dev_cors(resp: &mut Response, state: &AppState) {
    if state.allow_dev_cors {
        resp.headers_mut().insert(
            header::ACCESS_CONTROL_ALLOW_ORIGIN,
            HeaderValue::from_static("http://localhost:1420"),
        );
        resp.headers_mut().insert(
            header::ACCESS_CONTROL_ALLOW_METHODS,
            HeaderValue::from_static("GET, POST, OPTIONS"),
        );
        resp.headers_mut().insert(
            header::ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static("Content-Type, Accept"),
        );
    }
}

fn error_response(
    state: &AppState,
    status: StatusCode,
    request_id: RequestId,
    code: ErrorCode,
    message: &str,
    retryable: bool,
    retry_after_secs: Option<u64>,
) -> Response {
    let payload = ErrorResponse {
        request_id,
        code,
        message: message.to_string(),
        retryable,
    };
    let mut resp = (status, Json(payload)).into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store"),
    );
    if let Some(secs) = retry_after_secs {
        if let Ok(val) = HeaderValue::from_str(&secs.to_string()) {
            resp.headers_mut().insert(header::RETRY_AFTER, val);
        }
    }
    apply_dev_cors(&mut resp, state);
    resp
}

pub fn build_public_router(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/healthz", get(healthz))
        .route("/v1/corpora", get(get_corpora).options(options_preflight))
        .route("/v1/packs", get(get_packs).options(options_preflight))
        .route(
            "/v1/packs/{snapshot}/{section_id}",
            get(get_pack_by_section).options(options_preflight),
        )
        .route("/v1/search", post(post_search).options(options_preflight))
        .route("/v1/ask", post(post_ask).options(options_preflight))
        .with_state(state)
}

pub fn build_operator_router(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/v1/eval", post(post_eval))
        .with_state(state)
}

async fn options_preflight(State(state): State<Arc<AppState>>) -> Response {
    let mut resp = StatusCode::NO_CONTENT.into_response();
    apply_dev_cors(&mut resp, &state);
    resp
}

#[derive(Serialize)]
struct HealthPayload {
    ready: bool,
    snapshots: usize,
}

async fn healthz(State(state): State<Arc<AppState>>) -> Response {
    let count = state
        .registry
        .read()
        .map(|r| r.catalog().entries.len())
        .unwrap_or(0);
    let payload = HealthPayload {
        ready: count > 0,
        snapshots: count,
    };
    (StatusCode::OK, Json(payload)).into_response()
}

async fn get_corpora(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    let req_id = state.next_request_id();
    let catalog = match state.registry.read() {
        Ok(guard) => guard.catalog(),
        Err(_) => {
            return error_response(
                &state,
                StatusCode::INTERNAL_SERVER_ERROR,
                req_id,
                ErrorCode::Internal,
                "Catalog lock unavailable.",
                true,
                None,
            );
        }
    };

    let json_bytes = match serde_json::to_vec(&catalog) {
        Ok(b) => b,
        Err(_) => {
            return error_response(
                &state,
                StatusCode::INTERNAL_SERVER_ERROR,
                req_id,
                ErrorCode::Internal,
                "Failed to serialize catalog.",
                false,
                None,
            );
        }
    };

    let etag = format!("\"{}\"", sha256_hex(&json_bytes));
    if let Some(inm) = headers.get(header::IF_NONE_MATCH).and_then(|v| v.to_str().ok()) {
        if inm == etag {
            let mut resp = StatusCode::NOT_MODIFIED.into_response();
            if let Ok(val) = HeaderValue::from_str(&etag) {
                resp.headers_mut().insert(header::ETAG, val);
            }
            apply_dev_cors(&mut resp, &state);
            return resp;
        }
    }

    let mut resp = (StatusCode::OK, [(header::CONTENT_TYPE, "application/json")], json_bytes).into_response();
    if let Ok(val) = HeaderValue::from_str(&etag) {
        resp.headers_mut().insert(header::ETAG, val);
    }
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=60"),
    );
    apply_dev_cors(&mut resp, &state);
    resp
}

fn build_pack_for_section(idx: &SnapshotIndex, section_id: &str) -> Option<SignedChapterPack> {
    let sec = idx.sections.get(section_id)?;
    let chunks: Vec<PackChunk> = idx
        .chunks
        .iter()
        .filter(|c| c.section_id == section_id)
        .filter_map(|c| {
            let sha = Sha256Hex::parse(sha256_hex(c.body.as_bytes())).ok()?;
            Some(PackChunk {
                chunk_id: c.chunk_id.clone(),
                heading: c.heading.clone(),
                url: c.url.clone(),
                body: c.body.clone(),
                sha256: sha,
            })
        })
        .collect();
    if chunks.is_empty() {
        return None;
    }
    let clean = clean_section_title(&sec.heading);
    let title = format!("PostgreSQL {} · {}", idx.scope.major.as_str(), clean);
    let safe_sec_id = section_id.replace(|c: char| !c.is_ascii_alphanumeric() && c != '-', "-");
    let pack_id = format!("{}-{}", idx.scope.snapshot.as_str(), safe_sec_id);
    build_signed_chapter_pack_with_seed(
        pack_id,
        idx.scope.major,
        idx.scope.snapshot.clone(),
        section_id.to_string(),
        title,
        sec.url.clone(),
        idx.captured_at.clone(),
        chunks,
        DEV_PACK_SEED,
    )
    .ok()
}

async fn get_packs(State(state): State<Arc<AppState>>) -> Response {
    let req_id = state.next_request_id();
    let summaries: Vec<ChapterPackSummary> = match state.registry.read() {
        Ok(reg) => {
            let mut items = Vec::new();
            for entry in &reg.catalog().entries {
                if entry.state == SnapshotState::Retired {
                    continue;
                }
                if let Some(idx) = reg.get(&entry.scope.snapshot) {
                    let mut sec_ids: Vec<&String> = idx.sections.keys().collect();
                    sec_ids.sort();
                    for sid in sec_ids {
                        if let Some(pack) = build_pack_for_section(&idx, sid) {
                            items.push(pack.summary());
                        }
                    }
                }
            }
            items
        }
        Err(_) => {
            return error_response(
                &state,
                StatusCode::INTERNAL_SERVER_ERROR,
                req_id,
                ErrorCode::Internal,
                "Catalog lock unavailable.",
                true,
                None,
            );
        }
    };
    let mut resp = (StatusCode::OK, Json(summaries)).into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=300"),
    );
    apply_dev_cors(&mut resp, &state);
    resp
}

async fn get_pack_by_section(
    State(state): State<Arc<AppState>>,
    AxumPath((snapshot_str, section_id)): AxumPath<(String, String)>,
) -> Response {
    let req_id = state.next_request_id();
    let Ok(snapshot_id) = SnapshotId::parse(snapshot_str) else {
        return error_response(
            &state,
            StatusCode::BAD_REQUEST,
            req_id,
            ErrorCode::InvalidInput,
            "Invalid snapshot identifier.",
            false,
            None,
        );
    };
    let idx = match state.registry.read() {
        Ok(reg) => reg.get(&snapshot_id),
        Err(_) => {
            return error_response(
                &state,
                StatusCode::INTERNAL_SERVER_ERROR,
                req_id,
                ErrorCode::Internal,
                "Catalog lock unavailable.",
                true,
                None,
            );
        }
    };
    let Some(idx) = idx else {
        return error_response(
            &state,
            StatusCode::NOT_FOUND,
            req_id,
            ErrorCode::UnknownRelease,
            "Snapshot not found.",
            false,
            None,
        );
    };
    if idx.state == SnapshotState::Retired {
        return error_response(
            &state,
            StatusCode::GONE,
            req_id,
            ErrorCode::SnapshotRetired,
            "Snapshot is retired; offline packs cannot be downloaded from retired editions.",
            false,
            None,
        );
    }
    let Some(pack) = build_pack_for_section(&idx, &section_id) else {
        return error_response(
            &state,
            StatusCode::NOT_FOUND,
            req_id,
            ErrorCode::UnknownRelease,
            "Chapter section not found in snapshot.",
            false,
            None,
        );
    };
    let mut resp = (StatusCode::OK, Json(pack)).into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=300"),
    );
    apply_dev_cors(&mut resp, &state);
    resp
}

struct QueueGuard<'a> {
    counter: &'a AtomicUsize,
}
impl Drop for QueueGuard<'_> {
    fn drop(&mut self) {
        self.counter.fetch_sub(1, Ordering::AcqRel);
    }
}

fn parse_query_body(state: &AppState, req_id: &RequestId, body: &Bytes) -> Result<Query, Response> {
    if body.len() > MAX_QUERY_BODY_BYTES {
        return Err(error_response(
            state,
            StatusCode::PAYLOAD_TOO_LARGE,
            req_id.clone(),
            ErrorCode::TooLarge,
            "Shorten the question locally.",
            false,
            None,
        ));
    }
    let query: Query = serde_json::from_slice(body).map_err(|_| {
        error_response(
            state,
            StatusCode::BAD_REQUEST,
            req_id.clone(),
            ErrorCode::InvalidInput,
            "Edit the text or choose a valid mode.",
            false,
            None,
        )
    })?;
    if query.validate().is_err() {
        return Err(error_response(
            state,
            StatusCode::BAD_REQUEST,
            req_id.clone(),
            ErrorCode::InvalidInput,
            "Edit the text or choose a valid mode.",
            false,
            None,
        ));
    }
    Ok(query)
}

fn map_retrieval_err(state: &AppState, req_id: RequestId, err: depth_retrieval::RetrievalError) -> Response {
    let (status, retryable, msg) = match err.code() {
        ErrorCode::InvalidInput => (StatusCode::BAD_REQUEST, false, "Edit the text or choose a valid mode."),
        ErrorCode::ScopeConflict => (StatusCode::CONFLICT, false, "Resolve release mismatch before searching."),
        ErrorCode::SnapshotRetired => (StatusCode::GONE, false, "Choose an available manual edition."),
        ErrorCode::UnknownRelease => (StatusCode::UNPROCESSABLE_ENTITY, false, "Ask for a supported PostgreSQL scope."),
        _ => (StatusCode::INTERNAL_SERVER_ERROR, true, "Search failed internally."),
    };
    error_response(state, status, req_id, err.code(), msg, retryable, None)
}

async fn post_search(
    State(state): State<Arc<AppState>>,
    method: Method,
    body: Bytes,
) -> Response {
    let _ = method;
    let req_id = state.next_request_id();
    let query = match parse_query_body(&state, &req_id, &body) {
        Ok(q) => q,
        Err(resp) => return resp,
    };

    let current_queued = state.queued.fetch_add(1, Ordering::AcqRel) + 1;
    let _guard = QueueGuard { counter: &state.queued };
    if current_queued > state.queue_limit {
        return error_response(
            &state,
            StatusCode::TOO_MANY_REQUESTS,
            req_id,
            ErrorCode::RateLimited,
            "Search queue full. Try again shortly.",
            true,
            Some(1),
        );
    }

    let permit = match tokio::time::timeout(
        Duration::from_secs(SEARCH_TIMEOUT_SECS),
        state.worker_semaphore.clone().acquire_owned(),
    )
    .await
    {
        Ok(Ok(p)) => p,
        _ => {
            return error_response(
                &state,
                StatusCode::SERVICE_UNAVAILABLE,
                req_id,
                ErrorCode::Unavailable,
                "Search capacity timed out. Try again.",
                true,
                Some(1),
            );
        }
    };

    let state_clone = state.clone();
    let req_id_clone = req_id.clone();
    let encoder = state.encoder.clone();
    let task = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let lua = LuaPolicyEngine::new(None)
            .map_err(|e| depth_retrieval::RetrievalError::Internal(e.to_string()))?;
        let guard = state_clone
            .registry
            .read()
            .map_err(|_| depth_retrieval::RetrievalError::Internal("lock poisoned".to_string()))?;
        execute_hybrid_search(
            &guard,
            &query,
            req_id_clone,
            Some(&lua),
            encoder.as_deref(),
        )
    });

    let outcome = match tokio::time::timeout(Duration::from_secs(SEARCH_TIMEOUT_SECS), task).await {
        Ok(Ok(res)) => res,
        Ok(Err(_)) => {
            return error_response(
                &state,
                StatusCode::INTERNAL_SERVER_ERROR,
                req_id,
                ErrorCode::Internal,
                "Search worker failed.",
                true,
                None,
            );
        }
        Err(_) => {
            return error_response(
                &state,
                StatusCode::SERVICE_UNAVAILABLE,
                req_id,
                ErrorCode::Unavailable,
                "Search timed out. Try again.",
                true,
                Some(1),
            );
        }
    };

    match outcome {
        Ok(results) => {
            let mut resp = (StatusCode::OK, Json(results)).into_response();
            resp.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("no-store"),
            );
            apply_dev_cors(&mut resp, &state);
            resp
        }
        Err(err) => map_retrieval_err(&state, req_id, err),
    }
}

async fn post_ask(
    State(state): State<Arc<AppState>>,
    body: Bytes,
) -> Response {
    let req_id = state.next_request_id();
    let query = match parse_query_body(&state, &req_id, &body) {
        Ok(q) => q,
        Err(resp) => return resp,
    };

    // API_SPEC.md: Only text mode may call ask.
    if query.mode != QueryMode::Text {
        return error_response(
            &state,
            StatusCode::BAD_REQUEST,
            req_id,
            ErrorCode::InvalidInput,
            "SQLSTATE lookups do not use explanation generation.",
            false,
            None,
        );
    }

    let permit = match tokio::time::timeout(
        Duration::from_secs(SEARCH_TIMEOUT_SECS),
        state.generation_semaphore.clone().acquire_owned(),
    )
    .await
    {
        Ok(Ok(p)) => p,
        _ => {
            return error_response(
                &state,
                StatusCode::TOO_MANY_REQUESTS,
                req_id,
                ErrorCode::RateLimited,
                "Explanation queue full. Use search passages.",
                true,
                Some(2),
            );
        }
    };

    let state_clone = state.clone();
    let req_id_clone = req_id.clone();
    let query_clone = query.clone();
    let encoder = state.encoder.clone();

    let retrieval_task = tokio::task::spawn_blocking(move || {
        let lua = LuaPolicyEngine::new(None)
            .map_err(|e| depth_retrieval::RetrievalError::Internal(e.to_string()))?;
        let guard = state_clone
            .registry
            .read()
            .map_err(|_| depth_retrieval::RetrievalError::Internal("lock poisoned".to_string()))?;
        execute_hybrid_search(
            &guard,
            &query_clone,
            req_id_clone,
            Some(&lua),
            encoder.as_deref(),
        )
    });

    let results = match tokio::time::timeout(Duration::from_secs(SEARCH_TIMEOUT_SECS), retrieval_task).await {
        Ok(Ok(Ok(r))) => r,
        Ok(Ok(Err(err))) => {
            drop(permit);
            return map_retrieval_err(&state, req_id, err);
        }
        _ => {
            drop(permit);
            return error_response(
                &state,
                StatusCode::SERVICE_UNAVAILABLE,
                req_id,
                ErrorCode::Unavailable,
                "Search timed out.",
                true,
                Some(1),
            );
        }
    };

    // Separate generation deadline preserving search results on timeout (`AT-F10`)
    let provider = state.provider.clone();
    let results_for_fallback = results.clone();
    let gen_task = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let lua = LuaPolicyEngine::new(None).ok();
        explain_results(&query, results, provider.as_ref(), lua.as_ref())
    });

    let answer = match tokio::time::timeout(Duration::from_secs(GENERATION_DEADLINE_SECS), gen_task).await {
        Ok(Ok(Ok(ans))) => ans,
        _ => depth_protocol::Answer {
            results: results_for_fallback,
            status: depth_protocol::AnswerStatus::Unavailable,
            claims: Vec::new(),
        },
    };

    let mut resp = (StatusCode::OK, Json(answer)).into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store"),
    );
    apply_dev_cors(&mut resp, &state);
    resp
}

async fn post_eval(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let req_id = state.next_request_id();
    let Some(ref expected) = state.operator_token else {
        return error_response(
            &state,
            StatusCode::FORBIDDEN,
            req_id,
            ErrorCode::Forbidden,
            "Operator listener disabled.",
            false,
            None,
        );
    };
    let auth = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "));
    if auth != Some(expected.as_str()) {
        return error_response(
            &state,
            StatusCode::UNAUTHORIZED,
            req_id,
            ErrorCode::Unauthorized,
            "Operator authentication required.",
            false,
            None,
        );
    }
    let eval_req: Evaluation = match serde_json::from_slice(&body) {
        Ok(e) => e,
        Err(_) => {
            return error_response(
                &state,
                StatusCode::BAD_REQUEST,
                req_id,
                ErrorCode::InvalidInput,
                "Invalid evaluation identifiers.",
                false,
                None,
            );
        }
    };
    if eval_req.validate().is_err() {
        return error_response(
            &state,
            StatusCode::BAD_REQUEST,
            req_id,
            ErrorCode::InvalidInput,
            "Invalid evaluation identifiers.",
            false,
            None,
        );
    }
    let job = Job {
        job_id: req_id,
        state: JobState::Queued,
    };
    (StatusCode::ACCEPTED, Json(job)).into_response()
}
