//! Isolated R3 Team Workspace HTTP router (`10_TEAMS_PRD.md`, `F40`, `T22`).
//! Intentionally separated from `build_public_router` so anonymous R1 endpoints
//! carry no identity, tenant, or shared collection state.

use axum::{
    extract::{Path as AxumPath, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
    Json, Router,
};
use depth_device_store::team::{
    CreateSpaceInput, PublishTeamFindingInput, TeamRole, TeamStore, TeamStoreError,
};
use depth_protocol::{ErrorCode, ErrorResponse, RequestId};
use serde::Deserialize;
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc, Mutex,
};
use std::time::{SystemTime, UNIX_EPOCH};

fn utc_now_rfc3339() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0) as i64;
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let hour = rem / 3_600;
    let minute = (rem % 3_600) / 60;
    let second = rem % 60;
    // Howard Hinnant civil_from_days algorithm (UTC Gregorian).
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let mut y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    if m <= 2 {
        y += 1;
    }
    format!("{y:04}-{m:02}-{d:02}T{hour:02}:{minute:02}:{second:02}Z")
}

pub struct TeamState {
    pub store: Mutex<TeamStore>,
    pub req_seq: AtomicU64,
}

impl TeamState {
    pub fn in_memory() -> Result<Arc<Self>, TeamStoreError> {
        Ok(Arc::new(Self {
            store: Mutex::new(TeamStore::open_in_memory()?),
            req_seq: AtomicU64::new(1),
        }))
    }

    pub fn open(path: &std::path::Path) -> Result<Arc<Self>, TeamStoreError> {
        Ok(Arc::new(Self {
            store: Mutex::new(TeamStore::open(path)?),
            req_seq: AtomicU64::new(1),
        }))
    }

    fn next_request_id(&self) -> RequestId {
        let id = self.req_seq.fetch_add(1, Ordering::Relaxed);
        RequestId::parse(format!("teamreq-{id}")).unwrap()
    }
}

pub fn build_team_router(state: Arc<TeamState>) -> Router {
    Router::new()
        .route("/team/v1/spaces", post(post_create_space))
        .route("/team/v1/spaces/{space_id}/consent", post(post_consent))
        .route("/team/v1/spaces/{space_id}/members", post(post_add_member).get(get_members))
        .route(
            "/team/v1/spaces/{space_id}/members/{member_id}",
            delete(delete_member),
        )
        .route(
            "/team/v1/spaces/{space_id}/findings",
            get(get_findings).post(post_publish_finding),
        )
        .route(
            "/team/v1/spaces/{space_id}/findings/{record_id}",
            get(get_finding).delete(delete_finding),
        )
        .route("/team/v1/spaces/{space_id}/audit", get(get_audit))
        .with_state(state)
}

fn header_identity(headers: &HeaderMap) -> Result<(String, String), (&'static str, &'static str)> {
    let tenant = headers
        .get("x-depth-tenant")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or(("x-depth-tenant", "Missing tenant header"))?;
    let member = headers
        .get("x-depth-member")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or(("x-depth-member", "Missing caller identity header"))?;
    Ok((tenant.to_string(), member.to_string()))
}

fn team_error_response(
    req_id: RequestId,
    status: StatusCode,
    code: ErrorCode,
    message: &str,
) -> Response {
    let payload = ErrorResponse {
        code,
        message: message.to_string(),
        request_id: req_id,
        retryable: false,
    };
    let mut resp = (status, Json(payload)).into_response();
    resp.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    resp
}

fn map_store_error(req_id: RequestId, err: TeamStoreError) -> Response {
    match err {
        TeamStoreError::AccessDenied(msg) => {
            team_error_response(req_id, StatusCode::FORBIDDEN, ErrorCode::Forbidden, &msg)
        }
        TeamStoreError::ConsentRequired => team_error_response(
            req_id,
            StatusCode::FORBIDDEN,
            ErrorCode::Forbidden,
            "Consent must be recorded before publishing public team findings.",
        ),
        TeamStoreError::NotFound => team_error_response(
            req_id,
            StatusCode::NOT_FOUND,
            ErrorCode::InvalidInput,
            "Team record not found.",
        ),
        TeamStoreError::Validation(msg) => {
            team_error_response(req_id, StatusCode::BAD_REQUEST, ErrorCode::InvalidInput, &msg)
        }
        TeamStoreError::Sqlite(_) => team_error_response(
            req_id,
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::Internal,
            "Team storage failure.",
        ),
    }
}

#[derive(Deserialize)]
struct AddMemberBody {
    member_id: String,
    role: TeamRole,
    added_at: String,
}

#[derive(Deserialize)]
struct ConsentBody {
    policy_version: String,
    consented_at: String,
}

#[derive(Deserialize)]
struct RemoveMemberBody {
    revoked_at: String,
}

async fn post_create_space(
    State(state): State<Arc<TeamState>>,
    headers: HeaderMap,
    Json(body): Json<CreateSpaceInput>,
) -> Response {
    let req_id = state.next_request_id();
    let Ok((tenant_id, caller_id)) = header_identity(&headers) else {
        return team_error_response(
            req_id,
            StatusCode::UNAUTHORIZED,
            ErrorCode::Unauthorized,
            "Missing team caller identity headers.",
        );
    };
    if body.tenant_id != tenant_id || body.owner_member_id != caller_id {
        return team_error_response(
            req_id,
            StatusCode::FORBIDDEN,
            ErrorCode::Forbidden,
            "Space tenant and owner must match authenticated caller.",
        );
    }
    let Ok(mut store) = state.store.lock() else {
        return team_error_response(
            req_id,
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::Internal,
            "Team store unavailable.",
        );
    };
    match store.create_space(&body) {
        Ok(space) => (StatusCode::CREATED, Json(space)).into_response(),
        Err(e) => map_store_error(req_id, e),
    }
}

async fn post_consent(
    State(state): State<Arc<TeamState>>,
    AxumPath(space_id): AxumPath<String>,
    headers: HeaderMap,
    Json(body): Json<ConsentBody>,
) -> Response {
    let req_id = state.next_request_id();
    let Ok((tenant_id, caller_id)) = header_identity(&headers) else {
        return team_error_response(
            req_id,
            StatusCode::UNAUTHORIZED,
            ErrorCode::Unauthorized,
            "Missing team caller identity headers.",
        );
    };
    let Ok(mut store) = state.store.lock() else {
        return team_error_response(
            req_id,
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::Internal,
            "Team store unavailable.",
        );
    };
    match store.record_consent(
        &tenant_id,
        &space_id,
        &caller_id,
        &body.policy_version,
        &body.consented_at,
    ) {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(e) => map_store_error(req_id, e),
    }
}

async fn post_add_member(
    State(state): State<Arc<TeamState>>,
    AxumPath(space_id): AxumPath<String>,
    headers: HeaderMap,
    Json(body): Json<AddMemberBody>,
) -> Response {
    let req_id = state.next_request_id();
    let Ok((tenant_id, caller_id)) = header_identity(&headers) else {
        return team_error_response(
            req_id,
            StatusCode::UNAUTHORIZED,
            ErrorCode::Unauthorized,
            "Missing team caller identity headers.",
        );
    };
    let Ok(mut store) = state.store.lock() else {
        return team_error_response(
            req_id,
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::Internal,
            "Team store unavailable.",
        );
    };
    match store.add_member(
        &tenant_id,
        &caller_id,
        &space_id,
        &body.member_id,
        body.role,
        &body.added_at,
    ) {
        Ok(member) => (StatusCode::CREATED, Json(member)).into_response(),
        Err(e) => map_store_error(req_id, e),
    }
}

async fn get_members(
    State(state): State<Arc<TeamState>>,
    AxumPath(space_id): AxumPath<String>,
    headers: HeaderMap,
) -> Response {
    let req_id = state.next_request_id();
    let Ok((tenant_id, caller_id)) = header_identity(&headers) else {
        return team_error_response(
            req_id,
            StatusCode::UNAUTHORIZED,
            ErrorCode::Unauthorized,
            "Missing team caller identity headers.",
        );
    };
    let Ok(store) = state.store.lock() else {
        return team_error_response(
            req_id,
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::Internal,
            "Team store unavailable.",
        );
    };
    match store.list_members(&tenant_id, &caller_id, &space_id, &utc_now_rfc3339()) {
        Ok(members) => (StatusCode::OK, Json(members)).into_response(),
        Err(e) => map_store_error(req_id, e),
    }
}

async fn delete_member(
    State(state): State<Arc<TeamState>>,
    AxumPath((space_id, member_id)): AxumPath<(String, String)>,
    headers: HeaderMap,
    Json(body): Json<RemoveMemberBody>,
) -> Response {
    let req_id = state.next_request_id();
    let Ok((tenant_id, caller_id)) = header_identity(&headers) else {
        return team_error_response(
            req_id,
            StatusCode::UNAUTHORIZED,
            ErrorCode::Unauthorized,
            "Missing team caller identity headers.",
        );
    };
    let Ok(mut store) = state.store.lock() else {
        return team_error_response(
            req_id,
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::Internal,
            "Team store unavailable.",
        );
    };
    match store.remove_member(&tenant_id, &caller_id, &space_id, &member_id, &body.revoked_at) {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(e) => map_store_error(req_id, e),
    }
}

async fn post_publish_finding(
    State(state): State<Arc<TeamState>>,
    AxumPath(space_id): AxumPath<String>,
    headers: HeaderMap,
    Json(mut body): Json<PublishTeamFindingInput>,
) -> Response {
    let req_id = state.next_request_id();
    let Ok((tenant_id, caller_id)) = header_identity(&headers) else {
        return team_error_response(
            req_id,
            StatusCode::UNAUTHORIZED,
            ErrorCode::Unauthorized,
            "Missing team caller identity headers.",
        );
    };
    body.space_id = space_id;
    let Ok(mut store) = state.store.lock() else {
        return team_error_response(
            req_id,
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::Internal,
            "Team store unavailable.",
        );
    };
    match store.publish_finding(&tenant_id, &caller_id, &body) {
        Ok(rec) => (StatusCode::CREATED, Json(rec)).into_response(),
        Err(e) => map_store_error(req_id, e),
    }
}

async fn get_findings(
    State(state): State<Arc<TeamState>>,
    AxumPath(space_id): AxumPath<String>,
    headers: HeaderMap,
) -> Response {
    let req_id = state.next_request_id();
    let Ok((tenant_id, caller_id)) = header_identity(&headers) else {
        return team_error_response(
            req_id,
            StatusCode::UNAUTHORIZED,
            ErrorCode::Unauthorized,
            "Missing team caller identity headers.",
        );
    };
    let Ok(store) = state.store.lock() else {
        return team_error_response(
            req_id,
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::Internal,
            "Team store unavailable.",
        );
    };
    match store.list_findings(&tenant_id, &caller_id, &space_id, &utc_now_rfc3339()) {
        Ok(list) => {
            let mut resp = (StatusCode::OK, Json(list)).into_response();
            resp.headers_mut()
                .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            resp
        }
        Err(e) => map_store_error(req_id, e),
    }
}

async fn get_finding(
    State(state): State<Arc<TeamState>>,
    AxumPath((space_id, record_id)): AxumPath<(String, String)>,
    headers: HeaderMap,
) -> Response {
    let req_id = state.next_request_id();
    let Ok((tenant_id, caller_id)) = header_identity(&headers) else {
        return team_error_response(
            req_id,
            StatusCode::UNAUTHORIZED,
            ErrorCode::Unauthorized,
            "Missing team caller identity headers.",
        );
    };
    let Ok(store) = state.store.lock() else {
        return team_error_response(
            req_id,
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::Internal,
            "Team store unavailable.",
        );
    };
    match store.get_finding(
        &tenant_id,
        &caller_id,
        &space_id,
        &record_id,
        &utc_now_rfc3339(),
    ) {
        Ok(rec) => {
            let mut resp = (StatusCode::OK, Json(rec)).into_response();
            resp.headers_mut()
                .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            resp
        }
        Err(e) => map_store_error(req_id, e),
    }
}

async fn delete_finding(
    State(state): State<Arc<TeamState>>,
    AxumPath((space_id, record_id)): AxumPath<(String, String)>,
    headers: HeaderMap,
) -> Response {
    let req_id = state.next_request_id();
    let Ok((tenant_id, caller_id)) = header_identity(&headers) else {
        return team_error_response(
            req_id,
            StatusCode::UNAUTHORIZED,
            ErrorCode::Unauthorized,
            "Missing team caller identity headers.",
        );
    };
    let Ok(mut store) = state.store.lock() else {
        return team_error_response(
            req_id,
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::Internal,
            "Team store unavailable.",
        );
    };
    match store.delete_finding(
        &tenant_id,
        &caller_id,
        &space_id,
        &record_id,
        &utc_now_rfc3339(),
    ) {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(e) => map_store_error(req_id, e),
    }
}

async fn get_audit(
    State(state): State<Arc<TeamState>>,
    AxumPath(space_id): AxumPath<String>,
    headers: HeaderMap,
) -> Response {
    let req_id = state.next_request_id();
    let Ok((tenant_id, caller_id)) = header_identity(&headers) else {
        return team_error_response(
            req_id,
            StatusCode::UNAUTHORIZED,
            ErrorCode::Unauthorized,
            "Missing team caller identity headers.",
        );
    };
    let Ok(store) = state.store.lock() else {
        return team_error_response(
            req_id,
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::Internal,
            "Team store unavailable.",
        );
    };
    match store.list_audit(&tenant_id, &caller_id, &space_id, &utc_now_rfc3339()) {
        Ok(logs) => (StatusCode::OK, Json(logs)).into_response(),
        Err(e) => map_store_error(req_id, e),
    }
}
