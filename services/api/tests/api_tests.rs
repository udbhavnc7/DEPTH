use axum::{
    body::Body,
    http::{header, Request, StatusCode},
};
use depth_api::{build_operator_router, build_public_router, ApiConfig, AppState};
use depth_index::{build_snapshot_index, CatalogRegistry};
use depth_ingest::{build_snapshot_manifest, ingest_html_page, parse_legal_notice, DEFAULT_MAX_PAGE_BYTES};
use depth_protocol::{Answer, AnswerStatus, Catalog, ErrorCode, ErrorResponse, FindingValue, Major, Results, SnapshotId, SnapshotState};
use http_body_util::BodyExt;
use tower::ServiceExt;

fn sample_registry(include_retired: bool) -> CatalogRegistry {
    let legal = "<html><body><main><p>PostgreSQL Copyright.</p></main></body></html>";
    let m16_html = "<html><body><main><h1>MERGE</h1><p>There is no RETURNING clause with MERGE.</p></main></body></html>";
    let m17_html = "<html><body><main><h1>MERGE</h1><pre>[ RETURNING { * | output_expression } ]</pre><p>MERGE supports RETURNING.</p></main></body></html>";
    let err_html = "<html><body><main><h1>Appendix A</h1><table><tr><td>23505</td><td>unique_violation</td></tr></table></main></body></html>";

    let s16 = SnapshotId::parse("pg16-api").unwrap();
    let s17 = SnapshotId::parse("pg17-api").unwrap();
    let n16 = parse_legal_notice(Major::V16, "2026-12-18T00:00:00Z", legal.as_bytes(), "ci").unwrap();
    let n17 = parse_legal_notice(Major::V17, "2026-12-18T00:00:00Z", legal.as_bytes(), "ci").unwrap();

    let m16 = build_snapshot_manifest(
        s16.clone(),
        Major::V16,
        "2026-12-18T00:00:00Z",
        "API test",
        vec![n16.clone()],
        vec![
            ingest_html_page(Major::V16, &s16, "https://www.postgresql.org/docs/16/sql-merge.html", m16_html.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
            ingest_html_page(Major::V16, &s16, "https://www.postgresql.org/docs/16/errcodes-appendix.html", err_html.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
        ],
    ).unwrap();
    let m17 = build_snapshot_manifest(
        s17.clone(),
        Major::V17,
        "2026-12-18T00:00:00Z",
        "API test",
        vec![n17],
        vec![
            ingest_html_page(Major::V17, &s17, "https://www.postgresql.org/docs/17/sql-merge.html", m17_html.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
            ingest_html_page(Major::V17, &s17, "https://www.postgresql.org/docs/17/errcodes-appendix.html", err_html.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
        ],
    ).unwrap();

    let mut reg = CatalogRegistry::new();
    reg.register(build_snapshot_index(&m16, SnapshotState::Ready, None).unwrap()).unwrap();
    reg.register(build_snapshot_index(&m17, SnapshotState::Ready, None).unwrap()).unwrap();

    if include_retired {
        let s16_old = SnapshotId::parse("pg16-retired").unwrap();
        let m_old = build_snapshot_manifest(
            s16_old.clone(),
            Major::V16,
            "2026-11-01T00:00:00Z",
            "Retired",
            vec![n16],
            vec![ingest_html_page(Major::V16, &s16_old, "https://www.postgresql.org/docs/16/sql-merge.html", m16_html.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap()],
        ).unwrap();
        reg.register(build_snapshot_index(&m_old, SnapshotState::Retired, None).unwrap()).unwrap();
    }
    reg
}

#[tokio::test]
async fn corpora_search_and_error_contracts_hold() {
    let cfg = ApiConfig {
        workers: 2,
        queue_limit: 8,
        operator_token: Some("secret-op-token".to_string()),
        allow_dev_cors: false,
        ..ApiConfig::default()
    };
    let state = AppState::new(sample_registry(true), &cfg);
    let app = build_public_router(state.clone());

    // 1. GET /v1/corpora + ETag 304
    let res = app
        .clone()
        .oneshot(Request::get("/v1/corpora").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let etag = res.headers().get(header::ETAG).unwrap().clone();
    let body = res.into_body().collect().await.unwrap().to_bytes();
    let catalog: Catalog = serde_json::from_slice(&body).unwrap();
    catalog.validate().unwrap();
    assert_eq!(catalog.entries.len(), 3);

    let res_304 = app
        .clone()
        .oneshot(
            Request::get("/v1/corpora")
                .header(header::IF_NONE_MATCH, etag)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_304.status(), StatusCode::NOT_MODIFIED);

    // 2. POST /v1/search on PG 16
    let q16 = serde_json::json!({
        "scope": {"product":"postgresql","major":"16","snapshot":"pg16-api"},
        "mode": "text",
        "text": "Can MERGE use RETURNING?",
        "limit": 5,
        "trace": true
    });
    let res16 = app
        .clone()
        .oneshot(
            Request::post("/v1/search")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(q16.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res16.status(), StatusCode::OK);
    assert_eq!(
        res16.headers().get(header::CACHE_CONTROL).unwrap(),
        "no-store"
    );
    let parsed16: Results = serde_json::from_slice(&res16.into_body().collect().await.unwrap().to_bytes()).unwrap();
    parsed16.validate().unwrap();
    assert_eq!(parsed16.finding.unwrap().value, FindingValue::Unsupported);

    // 3. 409 Scope Conflict before ranking
    let q_conflict = serde_json::json!({
        "scope": {"product":"postgresql","major":"16","snapshot":"pg16-api"},
        "mode": "text",
        "text": "PostgreSQL 17 MERGE RETURNING",
        "limit": 5,
        "trace": false
    });
    let res_409 = app
        .clone()
        .oneshot(
            Request::post("/v1/search")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(q_conflict.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_409.status(), StatusCode::CONFLICT);
    let err_409: ErrorResponse = serde_json::from_slice(&res_409.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(err_409.code, ErrorCode::ScopeConflict);

    // 4. 410 Retired Snapshot
    let q_ret = serde_json::json!({
        "scope": {"product":"postgresql","major":"16","snapshot":"pg16-retired"},
        "mode": "text",
        "text": "MERGE",
        "limit": 5,
        "trace": false
    });
    let res_410 = app
        .clone()
        .oneshot(
            Request::post("/v1/search")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(q_ret.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_410.status(), StatusCode::GONE);

    // 5. 413 Body > 4 KiB
    let huge = "x".repeat(4500);
    let res_413 = app
        .clone()
        .oneshot(
            Request::post("/v1/search")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(huge))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_413.status(), StatusCode::PAYLOAD_TOO_LARGE);

    // 6. Public router must NOT expose /v1/eval
    let res_pub_eval = app
        .clone()
        .oneshot(Request::post("/v1/eval").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res_pub_eval.status(), StatusCode::NOT_FOUND);

    // 7. Operator router requires Bearer token
    let op_app = build_operator_router(state);
    let eval_body = serde_json::json!({
        "manifest_id": "pg16-api",
        "judgments_id": "dev-set",
        "configuration_id": "bm25-v1"
    });
    let res_unauth = op_app
        .clone()
        .oneshot(
            Request::post("/v1/eval")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(eval_body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_unauth.status(), StatusCode::UNAUTHORIZED);

    let res_auth = op_app
        .oneshot(
            Request::post("/v1/eval")
                .header(header::AUTHORIZATION, "Bearer secret-op-token")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(eval_body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_auth.status(), StatusCode::ACCEPTED);

    // 8. POST /v1/ask with disabled generator returns Unavailable while preserving search passages (AT-F10)
    let res_ask = app
        .clone()
        .oneshot(
            Request::post("/v1/ask")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(q16.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_ask.status(), StatusCode::OK);
    let ans: Answer = serde_json::from_slice(&res_ask.into_body().collect().await.unwrap().to_bytes()).unwrap();
    ans.validate().unwrap();
    assert_eq!(ans.status, AnswerStatus::Unavailable);
    assert!(ans.claims.is_empty());
    assert_eq!(ans.results.hits.len(), 1);

    // 9. POST /v1/ask rejects sqlstate mode
    let q_sql = serde_json::json!({
        "scope": {"product":"postgresql","major":"16","snapshot":"pg16-api"},
        "mode": "sqlstate",
        "text": "23505",
        "limit": 5,
        "trace": false
    });
    let res_ask_sql = app
        .clone()
        .oneshot(
            Request::post("/v1/ask")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(q_sql.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_ask_sql.status(), StatusCode::BAD_REQUEST);

    // 10. GET /v1/packs returns signed chapter pack metadata, downloads verifiable pack, and denies retired snapshot
    use depth_protocol::pack::{ChapterPackSummary, SignedChapterPack};
    let res_packs = app
        .clone()
        .oneshot(Request::get("/v1/packs").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res_packs.status(), StatusCode::OK);
    let summaries: Vec<ChapterPackSummary> =
        serde_json::from_slice(&res_packs.into_body().collect().await.unwrap().to_bytes()).unwrap();
    let merge_summary = summaries
        .iter()
        .find(|s| s.snapshot.as_str() == "pg16-api" && s.section_id == "sec-16-sql-merge")
        .expect("pg16 sql-merge pack summary");

    let res_pack = app
        .clone()
        .oneshot(
            Request::get(format!(
                "/v1/packs/{}/{}",
                merge_summary.snapshot.as_str(),
                merge_summary.section_id
            ))
            .body(Body::empty())
            .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_pack.status(), StatusCode::OK);
    let signed: SignedChapterPack =
        serde_json::from_slice(&res_pack.into_body().collect().await.unwrap().to_bytes()).unwrap();
    signed.verify().unwrap();

    let res_retired_pack = app
        .oneshot(
            Request::get("/v1/packs/pg16-retired/sec-16-sql-merge")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_retired_pack.status(), StatusCode::GONE);
}
