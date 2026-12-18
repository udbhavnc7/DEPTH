use depth_index::{build_snapshot_index, CatalogRegistry};
use depth_ingest::{build_snapshot_manifest, ingest_html_page, parse_legal_notice, DEFAULT_MAX_PAGE_BYTES};
use depth_operator::run_offline_eval;
use depth_protocol::{Major, SnapshotId, SnapshotState};
use std::path::PathBuf;

const LEGAL: &str = "<html><body><main><p>PostgreSQL Copyright.</p></main></body></html>";
const MERGE_16: &str = "<html><body><main><h1>MERGE</h1><p>There is no RETURNING clause with MERGE.</p></main></body></html>";
const MERGE_17: &str = "<html><body><main><h1>MERGE</h1><pre>[ RETURNING { * | output_expression } ]</pre><p>MERGE supports RETURNING and merge_action().</p></main></body></html>";
const CONN: &str = "<html><body><main><h2 id=\"GUC-MAX-CONNECTIONS\">max_connections</h2><p>Maximum number of concurrent connections to the database server.</p></main></body></html>";
const ERR: &str = "<html><body><main><h1>Appendix A</h1><table><tr><td>23505</td><td>unique_violation</td></tr><tr><td>23503</td><td>foreign_key_violation</td></tr></table></main></body></html>";

#[test]
fn offline_eval_is_deterministic_and_zero_wrong_release_leaks() {
    let s16 = SnapshotId::parse("pg16-eval").unwrap();
    let s17 = SnapshotId::parse("pg17-eval").unwrap();
    let n16 = parse_legal_notice(Major::V16, "2026-12-18T00:00:00Z", LEGAL.as_bytes(), "ci").unwrap();
    let n17 = parse_legal_notice(Major::V17, "2026-12-18T00:00:00Z", LEGAL.as_bytes(), "ci").unwrap();

    let m16 = build_snapshot_manifest(
        s16.clone(),
        Major::V16,
        "2026-12-18T00:00:00Z",
        "eval",
        vec![n16],
        vec![
            ingest_html_page(Major::V16, &s16, "https://www.postgresql.org/docs/16/sql-merge.html", MERGE_16.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
            ingest_html_page(Major::V16, &s16, "https://www.postgresql.org/docs/16/runtime-config-connection.html", CONN.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
            ingest_html_page(Major::V16, &s16, "https://www.postgresql.org/docs/16/errcodes-appendix.html", ERR.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
        ],
    ).unwrap();
    let m17 = build_snapshot_manifest(
        s17.clone(),
        Major::V17,
        "2026-12-18T00:00:00Z",
        "eval",
        vec![n17],
        vec![
            ingest_html_page(Major::V17, &s17, "https://www.postgresql.org/docs/17/sql-merge.html", MERGE_17.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
            ingest_html_page(Major::V17, &s17, "https://www.postgresql.org/docs/17/runtime-config-connection.html", CONN.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
            ingest_html_page(Major::V17, &s17, "https://www.postgresql.org/docs/17/errcodes-appendix.html", ERR.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
        ],
    ).unwrap();

    let mut reg = CatalogRegistry::new();
    reg.register(build_snapshot_index(&m16, SnapshotState::Ready, None).unwrap()).unwrap();
    reg.register(build_snapshot_index(&m17, SnapshotState::Ready, None).unwrap()).unwrap();

    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..");
    let questions = root.join("research").join("fixtures").join("questions.jsonl");
    let qrels = root.join("research").join("fixtures").join("qrels.csv");

    let run1 = run_offline_eval(&reg, &questions, &qrels, Some("demo")).unwrap();
    let run2 = run_offline_eval(&reg, &questions, &qrels, Some("demo")).unwrap();
    assert_eq!(run1, run2);
    assert_eq!(run1.total_queries, 18);
    assert_eq!(run1.wrong_release_hits, 0);
}
