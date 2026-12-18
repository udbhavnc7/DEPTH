use axum::{
    body::Body,
    http::{header, Request, StatusCode},
};
use depth_answer::{AnswerError, ExplanationProvider, PromptPayload};
use depth_api::{build_public_router, ApiConfig, AppState};
use depth_device_store::{
    build_public_handoff_markdown, extract_sqlstate_candidates, CaptureInput, DeviceStore,
    EvidenceInput, ProjectRecord, PublicHandoffCapture, PublicHandoffInput, SaveDecisionInput,
};
use depth_index::{build_snapshot_index, CatalogRegistry};
use depth_ingest::{build_snapshot_manifest, ingest_html_page, parse_legal_notice, DEFAULT_MAX_PAGE_BYTES};
use depth_protocol::{Answer, AnswerStatus, FindingValue, Major, Results, SnapshotId, SnapshotState};
use http_body_util::BodyExt;
use std::sync::Arc;
use tower::ServiceExt;

struct GroundedStubProvider;
impl ExplanationProvider for GroundedStubProvider {
    fn model_revision(&self) -> &str { "stub-p1" }
    fn generate_json(&self, _instruction: &str, payload: &PromptPayload) -> Result<String, AnswerError> {
        let first_id = payload.evidence.first().map(|e| e.id.clone()).unwrap_or_default();
        if payload.major == "16" {
            Ok(format!(
                "{{\"claims\":[{{\"text\":\"PostgreSQL 16 excludes RETURNING with MERGE.\",\"evidence\":[\"{first_id}\"]}}]}}"
            ))
        } else {
            Ok(format!(
                "{{\"claims\":[{{\"text\":\"PostgreSQL 17 supports RETURNING with MERGE.\",\"evidence\":[\"{first_id}\"]}}]}}"
            ))
        }
    }
}

#[tokio::test]
async fn end_to_end_journey_ingest_search_explain_compare_save_and_handoff() {
    let legal = "<html><body><main><p>PostgreSQL Copyright.</p></main></body></html>";
    let merge16 = "<html><body><main><h1>MERGE</h1><p>There is no RETURNING clause with MERGE.</p></main></body></html>";
    let merge17 = "<html><body><main><h1>MERGE</h1><pre>[ RETURNING { * | output_expression } ]</pre><p>MERGE supports RETURNING.</p></main></body></html>";
    let err_html = "<html><body><main><h1>Appendix A</h1><table><tr><td>23505</td><td>unique_violation</td></tr></table></main></body></html>";

    let s16 = SnapshotId::parse("pg16-e2e").unwrap();
    let s17 = SnapshotId::parse("pg17-e2e").unwrap();
    let n16 = parse_legal_notice(Major::V16, "2026-12-18T00:00:00Z", legal.as_bytes(), "e2e").unwrap();
    let n17 = parse_legal_notice(Major::V17, "2026-12-18T00:00:00Z", legal.as_bytes(), "e2e").unwrap();

    let m16 = build_snapshot_manifest(
        s16.clone(),
        Major::V16,
        "2026-12-18T00:00:00Z",
        "E2E",
        vec![n16],
        vec![
            ingest_html_page(Major::V16, &s16, "https://www.postgresql.org/docs/16/sql-merge.html", merge16.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
            ingest_html_page(Major::V16, &s16, "https://www.postgresql.org/docs/16/errcodes-appendix.html", err_html.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
        ],
    ).unwrap();
    let m17 = build_snapshot_manifest(
        s17.clone(),
        Major::V17,
        "2026-12-18T00:00:00Z",
        "E2E",
        vec![n17],
        vec![
            ingest_html_page(Major::V17, &s17, "https://www.postgresql.org/docs/17/sql-merge.html", merge17.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
            ingest_html_page(Major::V17, &s17, "https://www.postgresql.org/docs/17/errcodes-appendix.html", err_html.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
        ],
    ).unwrap();

    let mut reg = CatalogRegistry::new();
    reg.register(build_snapshot_index(&m16, SnapshotState::Ready, None).unwrap()).unwrap();
    reg.register(build_snapshot_index(&m17, SnapshotState::Ready, None).unwrap()).unwrap();

    let state = AppState::with_provider(reg, &ApiConfig::default(), Arc::new(GroundedStubProvider));
    let app = build_public_router(state);

    // Search PG 16 and PG 17
    let q16 = serde_json::json!({
        "scope": {"product":"postgresql","major":"16","snapshot":"pg16-e2e"},
        "mode":"text", "text":"Can MERGE use RETURNING?", "limit":5, "trace":true
    });
    let r16_resp = app.clone().oneshot(
        Request::post("/v1/search").header(header::CONTENT_TYPE, "application/json").body(Body::from(q16.to_string())).unwrap()
    ).await.unwrap();
    assert_eq!(r16_resp.status(), StatusCode::OK);
    let r16: Results = serde_json::from_slice(&r16_resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(r16.finding.as_ref().unwrap().value, FindingValue::Unsupported);

    // Ask PG 17
    let q17 = serde_json::json!({
        "scope": {"product":"postgresql","major":"17","snapshot":"pg17-e2e"},
        "mode":"text", "text":"Can MERGE use RETURNING?", "limit":5, "trace":true
    });
    let a17_resp = app.clone().oneshot(
        Request::post("/v1/ask").header(header::CONTENT_TYPE, "application/json").body(Body::from(q17.to_string())).unwrap()
    ).await.unwrap();
    assert_eq!(a17_resp.status(), StatusCode::OK);
    let a17: Answer = serde_json::from_slice(&a17_resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    a17.validate().unwrap();
    assert_eq!(a17.status, AnswerStatus::Grounded);
    assert_eq!(a17.results.finding.as_ref().unwrap().value, FindingValue::Supported);

    // Save pair + private note + private project locally; verify handoff redacts both
    let mut store = DeviceStore::open_in_memory().unwrap();
    store.upsert_project(&ProjectRecord {
        id: "p1".to_string(),
        name: "INTERNAL_SECRET_PROJECT".to_string(),
        major: "16".to_string(),
        changed_at: "2026-12-18T00:00:00Z".to_string(),
    }).unwrap();

    let h16 = &r16.hits[0];
    let h17 = &a17.results.hits[0];
    store.save_decision(&SaveDecisionInput {
        id: "d1".to_string(),
        save_key: "k1".to_string(),
        project_id: Some("p1".to_string()),
        prior_id: None,
        title: "Returning rows after merge".to_string(),
        question: "Can MERGE use RETURNING?".to_string(),
        mode: "text".to_string(),
        saved_at: "2026-12-18T00:00:00Z".to_string(),
        captures: vec![
            CaptureInput {
                side: 0,
                major: "16".to_string(),
                snapshot: r16.scope.snapshot.to_string(),
                captured_at: r16.captured_at.clone(),
                finding: r16.finding.as_ref().unwrap().label.clone(),
                predicate: Some("merge.returning".to_string()),
                verdict: "unsupported".to_string(),
                evidence: vec![EvidenceInput {
                    chunk_id: h16.chunk_id.to_string(),
                    heading: h16.heading.clone(),
                    source_url: h16.url.clone(),
                    excerpt: h16.excerpt.clone(),
                    start_byte: h16.start_byte,
                    end_byte: h16.end_byte,
                    sha256: h16.chunk_sha256.as_str().to_string(),
                }],
            },
            CaptureInput {
                side: 1,
                major: "17".to_string(),
                snapshot: a17.results.scope.snapshot.to_string(),
                captured_at: a17.results.captured_at.clone(),
                finding: a17.results.finding.as_ref().unwrap().label.clone(),
                predicate: Some("merge.returning".to_string()),
                verdict: "supported".to_string(),
                evidence: vec![EvidenceInput {
                    chunk_id: h17.chunk_id.to_string(),
                    heading: h17.heading.clone(),
                    source_url: h17.url.clone(),
                    excerpt: h17.excerpt.clone(),
                    start_byte: h17.start_byte,
                    end_byte: h17.end_byte,
                    sha256: h17.chunk_sha256.as_str().to_string(),
                }],
            },
        ],
        collection_ids: vec![],
    }).unwrap();
    store.set_note("d1", "SECRET_PRIVATE_NOTE", "2026-12-18T00:00:00Z").unwrap();

    let md = build_public_handoff_markdown(&PublicHandoffInput {
        summary_heading: "MERGE with RETURNING".to_string(),
        captures: vec![
            PublicHandoffCapture {
                major: "16".to_string(),
                heading: h16.heading.clone(),
                source_url: h16.url.clone(),
                finding: "Excluded in PostgreSQL 16".to_string(),
                captured_at: r16.captured_at,
            },
            PublicHandoffCapture {
                major: "17".to_string(),
                heading: h17.heading.clone(),
                source_url: h17.url.clone(),
                finding: "Supported in PostgreSQL 17".to_string(),
                captured_at: a17.results.captured_at,
            },
        ],
    }).unwrap();
    assert!(!md.contains("INTERNAL_SECRET_PROJECT"));
    assert!(!md.contains("SECRET_PRIVATE_NOTE"));

    // Error log canary extraction + SQLSTATE lookup
    let extracted = extract_sqlstate_candidates("SECRET_CUSTOMER_ID=99 SQLSTATE: 23505");
    assert_eq!(extracted.candidates, vec!["23505"]);
    let q_err = serde_json::json!({
        "scope": {"product":"postgresql","major":"17","snapshot":"pg17-e2e"},
        "mode":"sqlstate", "text":"23505", "limit":5, "trace":false
    });
    let err_resp = app.oneshot(
        Request::post("/v1/search").header(header::CONTENT_TYPE, "application/json").body(Body::from(q_err.to_string())).unwrap()
    ).await.unwrap();
    assert_eq!(err_resp.status(), StatusCode::OK);
    let err_res: Results = serde_json::from_slice(&err_resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert!(err_res.finding.unwrap().label.contains("unique_violation"));
}
