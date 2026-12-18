use depth_index::{build_snapshot_index, CatalogRegistry};
use depth_ingest::{build_snapshot_manifest, ingest_html_page, parse_legal_notice, DEFAULT_MAX_PAGE_BYTES};
use depth_lua_host::LuaPolicyEngine;
use depth_protocol::{Major, Product, Query, QueryMode, RequestId, ResultWarning, RetrievalMethod, Scope, SnapshotId, SnapshotState};
use depth_retrieval::{
    build_dense_matrix, execute_hybrid_search, l2_normalize, score_dense_exact, DenseEncoder,
    RetrievalError,
};

const LEGAL: &str = "<html><body><main><p>PostgreSQL Copyright.</p></main></body></html>";

struct KeywordTestEncoder;

impl DenseEncoder for KeywordTestEncoder {
    fn model_revision(&self) -> &str { "test-enc-v1" }
    fn tokenizer_revision(&self) -> &str { "test-tok-v1" }
    fn dim(&self) -> usize { 2 }
    fn encode_passage(&self, heading: &str, body: &str) -> Result<Vec<f32>, RetrievalError> {
        let lower = format!("{heading} {body}").to_ascii_lowercase();
        if lower.contains("simultaneous") || lower.contains("max_connections") || lower.contains("connections") {
            Ok(vec![1.0, 0.0])
        } else {
            Ok(vec![0.0, 1.0])
        }
    }
    fn encode_query(&self, query: &str) -> Result<Vec<f32>, RetrievalError> {
        let lower = query.to_ascii_lowercase();
        if lower.contains("clients") || lower.contains("connect") || lower.contains("simultaneously") {
            Ok(vec![1.0, 0.0])
        } else {
            Ok(vec![0.0, 1.0])
        }
    }
}

struct FailingEncoder;
impl DenseEncoder for FailingEncoder {
    fn model_revision(&self) -> &str { "test-enc-v1" }
    fn tokenizer_revision(&self) -> &str { "test-tok-v1" }
    fn dim(&self) -> usize { 2 }
    fn encode_passage(&self, _: &str, _: &str) -> Result<Vec<f32>, RetrievalError> { Ok(vec![1.0, 0.0]) }
    fn encode_query(&self, _: &str) -> Result<Vec<f32>, RetrievalError> {
        Err(RetrievalError::Internal("simulated encoder outage".to_string()))
    }
}

#[test]
fn vector_dot_product_normalization_and_cross_version_distractor_isolation() {
    // Unit check from VECTOR_SEARCH.md: (1,0) vs (1,0), (0,1), (-1,0) => 1, 0, -1
    let mut v = vec![3.0_f32, 4.0_f32];
    l2_normalize(&mut v).unwrap();
    assert!((v[0] - 0.6).abs() < 1e-6);
    assert!((v[1] - 0.8).abs() < 1e-6);
    assert!(l2_normalize(&mut [0.0, 0.0]).is_err());

    let s16 = SnapshotId::parse("pg16-vec").unwrap();
    let s17 = SnapshotId::parse("pg17-vec").unwrap();
    let n16 = parse_legal_notice(Major::V16, "2026-12-18T00:00:00Z", LEGAL.as_bytes(), "ci").unwrap();
    let n17 = parse_legal_notice(Major::V17, "2026-12-18T00:00:00Z", LEGAL.as_bytes(), "ci").unwrap();

    // PG 16 has connection config + unrelated vacuum section; PG 17 has a perfect distractor
    let p16 = ingest_html_page(
        Major::V16,
        &s16,
        "https://www.postgresql.org/docs/16/runtime-config-connection.html",
        r#"<html><body><main>
            <h2 id="GUC-MAX-CONNECTIONS">max_connections</h2><p>Determines the maximum number of concurrent sessions.</p>
            <h2 id="VACUUM">VACUUM</h2><p>Reclaims storage occupied by dead tuples.</p>
        </main></body></html>"#.as_bytes(),
        DEFAULT_MAX_PAGE_BYTES,
    ).unwrap();
    let p17 = ingest_html_page(
        Major::V17,
        &s17,
        "https://www.postgresql.org/docs/17/runtime-config-connection.html",
        r#"<html><body><main><h2 id="GUC-MAX-CONNECTIONS">max_connections</h2><p>Simultaneous connections distractor in PG 17.</p></main></body></html>"#.as_bytes(),
        DEFAULT_MAX_PAGE_BYTES,
    ).unwrap();

    let m16 = build_snapshot_manifest(s16.clone(), Major::V16, "2026-12-18T00:00:00Z", "vec", vec![n16], vec![p16]).unwrap();
    let m17 = build_snapshot_manifest(s17.clone(), Major::V17, "2026-12-18T00:00:00Z", "vec", vec![n17], vec![p17]).unwrap();

    let enc = KeywordTestEncoder;
    let d16 = build_dense_matrix(&m16.chunks, &enc).unwrap();
    let d17 = build_dense_matrix(&m17.chunks, &enc).unwrap();

    let mut reg = CatalogRegistry::new();
    let idx16 = build_snapshot_index(&m16, SnapshotState::Ready, Some(d16)).unwrap();
    reg.register(idx16.clone()).unwrap();
    reg.register(build_snapshot_index(&m17, SnapshotState::Ready, Some(d17)).unwrap()).unwrap();

    // Dimension mismatch check
    assert!(score_dense_exact(&idx16, &[1.0, 0.0, 0.0]).is_err());

    // F05 Concept search: "How many clients may connect simultaneously?" has zero keyword overlap with "concurrent sessions"
    // Dense search finds max_connections in PG 16 and NEVER returns the PG 17 distractor!
    let lua = LuaPolicyEngine::new(None).unwrap();
    let q = Query {
        scope: Scope { product: Product::Postgresql, major: Major::V16, snapshot: s16.clone() },
        mode: QueryMode::Text,
        text: "How many clients may connect simultaneously?".to_string(),
        limit: 5,
        trace: true,
    };
    let res = execute_hybrid_search(&reg, &q, RequestId::parse("req-f05").unwrap(), Some(&lua), Some(&enc)).unwrap();
    assert_eq!(res.method, RetrievalMethod::Rrf);
    assert!(res.hits.iter().all(|h| h.url.contains("/docs/16/")));
    assert_eq!(res.hits[0].heading, "max_connections");
    // Missing lexical rank must be null with 0.0 contribution (AT-F26)
    let trace = res.hits[0].trace.as_ref().unwrap();
    assert!(trace.lexical_rank.is_none());
    assert!((trace.lexical_part - 0.0).abs() < 1e-12);
    assert_eq!(trace.dense_rank, Some(1));

    // When encoder fails, degrade cleanly to LexicalOnly
    let q_lex = Query {
        scope: Scope { product: Product::Postgresql, major: Major::V16, snapshot: s16 },
        mode: QueryMode::Text,
        text: "max_connections".to_string(),
        limit: 5,
        trace: true,
    };
    let degraded = execute_hybrid_search(&reg, &q_lex, RequestId::parse("req-deg").unwrap(), Some(&lua), Some(&FailingEncoder)).unwrap();
    assert_eq!(degraded.method, RetrievalMethod::Lexical);
    assert_eq!(degraded.warning, Some(ResultWarning::LexicalOnly));
}
