use depth_index::{build_snapshot_index, CatalogRegistry};
use depth_ingest::{build_snapshot_manifest, ingest_html_page, parse_legal_notice, DEFAULT_MAX_PAGE_BYTES};
use depth_protocol::{FindingValue, Major, Product, Query, QueryMode, RequestId, ResultOutcome, Scope, SnapshotId, SnapshotState};
use depth_retrieval::{execute_search, score_bm25, RetrievalError, BM25_B, BM25_K1};

const LEGAL: &str = "<html><body><main><p>PostgreSQL Copyright.</p></main></body></html>";
const MERGE_16: &str = "<html><body><main><h1>MERGE</h1><p>There is no RETURNING clause with MERGE.</p></main></body></html>";
const MERGE_17: &str = "<html><body><main><h1>MERGE</h1><pre>[ RETURNING { * | output_expression } ]</pre><p>MERGE supports RETURNING and merge_action().</p></main></body></html>";
const ERRCODES_16: &str = "<html><body><main><h1>Appendix A</h1><table><tr><td>23505</td><td>unique_violation</td></tr></table></main></body></html>";
const ERRCODES_17: &str = "<html><body><main><h1>Appendix A</h1><table><tr><td>23505</td><td>unique_violation</td></tr></table></main></body></html>";

fn test_registry() -> CatalogRegistry {
    let s16 = SnapshotId::parse("pg16-test").unwrap();
    let s17 = SnapshotId::parse("pg17-test").unwrap();
    let n16 = parse_legal_notice(Major::V16, "2026-12-18T00:00:00Z", LEGAL.as_bytes(), "ci").unwrap();
    let n17 = parse_legal_notice(Major::V17, "2026-12-18T00:00:00Z", LEGAL.as_bytes(), "ci").unwrap();

    let m16 = build_snapshot_manifest(
        s16.clone(),
        Major::V16,
        "2026-12-18T00:00:00Z",
        "test",
        vec![n16],
        vec![
            ingest_html_page(Major::V16, &s16, "https://www.postgresql.org/docs/16/sql-merge.html", MERGE_16.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
            ingest_html_page(Major::V16, &s16, "https://www.postgresql.org/docs/16/errcodes-appendix.html", ERRCODES_16.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
        ],
    ).unwrap();
    let m17 = build_snapshot_manifest(
        s17.clone(),
        Major::V17,
        "2026-12-18T00:00:00Z",
        "test",
        vec![n17],
        vec![
            ingest_html_page(Major::V17, &s17, "https://www.postgresql.org/docs/17/sql-merge.html", MERGE_17.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
            ingest_html_page(Major::V17, &s17, "https://www.postgresql.org/docs/17/errcodes-appendix.html", ERRCODES_17.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
        ],
    ).unwrap();

    let mut reg = CatalogRegistry::new();
    reg.register(build_snapshot_index(&m16, SnapshotState::Ready, None).unwrap()).unwrap();
    reg.register(build_snapshot_index(&m17, SnapshotState::Ready, None).unwrap()).unwrap();
    reg
}

#[test]
fn isolates_versions_and_returns_correct_merge_returning_findings() {
    let reg = test_registry();

    let q16 = Query {
        scope: Scope { product: Product::Postgresql, major: Major::V16, snapshot: SnapshotId::parse("pg16-test").unwrap() },
        mode: QueryMode::Text,
        text: "Can MERGE use RETURNING?".to_string(),
        limit: 5,
        trace: true,
    };
    let r16 = execute_search(&reg, &q16, RequestId::parse("req-16").unwrap()).unwrap();
    assert_eq!(r16.outcome, ResultOutcome::Matches);
    assert!(r16.hits.iter().all(|h| h.url.contains("/docs/16/")));
    assert_eq!(r16.finding.as_ref().unwrap().value, FindingValue::Unsupported);

    let q17 = Query {
        scope: Scope { product: Product::Postgresql, major: Major::V17, snapshot: SnapshotId::parse("pg17-test").unwrap() },
        mode: QueryMode::Text,
        text: "Can MERGE use RETURNING?".to_string(),
        limit: 5,
        trace: true,
    };
    let r17 = execute_search(&reg, &q17, RequestId::parse("req-17").unwrap()).unwrap();
    assert_eq!(r17.outcome, ResultOutcome::Matches);
    assert!(r17.hits.iter().all(|h| h.url.contains("/docs/17/")));
    assert_eq!(r17.finding.as_ref().unwrap().value, FindingValue::Supported);
}

#[test]
fn rejects_release_conflict_before_ranking_and_resolves_sqlstate() {
    let reg = test_registry();

    let conflict_q = Query {
        scope: Scope { product: Product::Postgresql, major: Major::V16, snapshot: SnapshotId::parse("pg16-test").unwrap() },
        mode: QueryMode::Text,
        text: "Can PostgreSQL 17 MERGE use RETURNING?".to_string(),
        limit: 5,
        trace: false,
    };
    let err = execute_search(&reg, &conflict_q, RequestId::parse("req-c").unwrap()).unwrap_err();
    assert!(matches!(err, RetrievalError::ScopeConflict));

    // Unit-like numbers like "16 MB" must NOT trigger a release conflict on PG 17
    let unit_q = Query {
        scope: Scope { product: Product::Postgresql, major: Major::V17, snapshot: SnapshotId::parse("pg17-test").unwrap() },
        mode: QueryMode::Text,
        text: "With 16 MB buffer does MERGE work?".to_string(),
        limit: 5,
        trace: false,
    };
    assert!(execute_search(&reg, &unit_q, RequestId::parse("req-u").unwrap()).is_ok());

    // Direct SQLSTATE lookup
    let sql_q = Query {
        scope: Scope { product: Product::Postgresql, major: Major::V16, snapshot: SnapshotId::parse("pg16-test").unwrap() },
        mode: QueryMode::Sqlstate,
        text: "23505".to_string(),
        limit: 5,
        trace: false,
    };
    let r_sql = execute_search(&reg, &sql_q, RequestId::parse("req-sql").unwrap()).unwrap();
    assert_eq!(r_sql.outcome, ResultOutcome::Matches);
    assert!(r_sql.hits[0].trace.is_none());
    assert!(r_sql.finding.unwrap().label.contains("unique_violation"));
}

#[test]
fn bm25_matches_hand_checked_formula_and_tie_breaks() {
    // 3 equal-length chunks (5 tokens each: 2-word heading + 3-word body)
    // Query "shared": N=3, df=2, tf=1, length == mean_length => idf = ln(1 + 1.5/2.5) = ln(1.6)
    let s16 = SnapshotId::parse("pg16-bm25").unwrap();
    let n16 = parse_legal_notice(Major::V16, "2026-12-18T00:00:00Z", LEGAL.as_bytes(), "ci").unwrap();
    let html = r#"<html><body><main>
        <h2 id="a">Section A</h2><p>shared beta gamma</p>
        <h2 id="b">Section B</h2><p>shared delta epsilon</p>
        <h2 id="c">Section C</h2><p>zeta eta theta</p>
    </main></body></html>"#;
    let parsed = ingest_html_page(Major::V16, &s16, "https://www.postgresql.org/docs/16/sql-merge.html", html.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap();
    let manifest = build_snapshot_manifest(s16, Major::V16, "2026-12-18T00:00:00Z", "bm25", vec![n16], vec![parsed]).unwrap();
    let index = build_snapshot_index(&manifest, SnapshotState::Ready, None).unwrap();

    let scores = score_bm25(&index, "shared", BM25_K1, BM25_B).unwrap();
    assert_eq!(scores.len(), 2);
    let expected = 1.6_f64.ln();
    assert!((scores[0].1 - expected).abs() < 1e-12);
    assert!((scores[1].1 - expected).abs() < 1e-12);

    // Deterministic tie-breaker: ascending chunk_id
    let id0 = index.chunks[scores[0].0].chunk_id.as_str();
    let id1 = index.chunks[scores[1].0].chunk_id.as_str();
    assert!(id0 < id1);
}

#[test]
fn out_of_domain_query_abstains_with_insufficient_evidence_on_fuller_corpus() {
    let s17 = SnapshotId::parse("pg17-ood").unwrap();
    let n17 = parse_legal_notice(Major::V17, "2026-12-18T00:00:00Z", LEGAL.as_bytes(), "ci").unwrap();
    let mut body = String::from("<html><body><main><h1>MERGE</h1>");
    for idx in 0..12 {
        body.push_str(&format!(
            "<h2 id=\"sec-{idx}\">MERGE Clause {idx}</h2><p>PostgreSQL command syntax details {idx} for database rows.</p>"
        ));
    }
    body.push_str("</main></body></html>");
    let page = ingest_html_page(
        Major::V17,
        &s17,
        "https://www.postgresql.org/docs/17/sql-merge.html",
        body.as_bytes(),
        DEFAULT_MAX_PAGE_BYTES,
    )
    .unwrap();
    let manifest = build_snapshot_manifest(
        s17.clone(),
        Major::V17,
        "2026-12-18T00:00:00Z",
        "ood",
        vec![n17],
        vec![page],
    )
    .unwrap();
    let mut reg = CatalogRegistry::new();
    reg.register(build_snapshot_index(&manifest, SnapshotState::Ready, None).unwrap())
        .unwrap();

    let ood = Query {
        scope: Scope {
            product: Product::Postgresql,
            major: Major::V17,
            snapshot: s17,
        },
        mode: QueryMode::Text,
        text: "What command changes a Docker image tag?".to_string(),
        limit: 5,
        trace: false,
    };
    let res = execute_search(&reg, &ood, RequestId::parse("req-ood").unwrap()).unwrap();
    assert_eq!(res.outcome, ResultOutcome::Insufficient);
    assert!(res.hits.is_empty());
}
