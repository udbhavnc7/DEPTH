use depth_index::{
    build_snapshot_index, open_server_db, persist_and_promote_snapshot, tokenize, CatalogRegistry,
};
use depth_ingest::{build_snapshot_manifest, ingest_html_page, parse_legal_notice, DEFAULT_MAX_PAGE_BYTES};
use depth_protocol::{Major, SnapshotId, SnapshotState};

const LEGAL: &str = "<html><body><main><p>PostgreSQL Copyright.</p></main></body></html>";
const MERGE_16: &str = "<html><body><main><h1>MERGE</h1><pre>max_connections pg_catalog.pg_class --single 23505</pre><p>There is no RETURNING clause with MERGE.</p></main></body></html>";
const MERGE_17: &str = "<html><body><main><h1>MERGE</h1><p>MERGE supports RETURNING.</p></main></body></html>";

#[test]
fn tokenizer_preserves_exact_identifiers_flags_and_sqlstate() {
    let tokens = tokenize("max_connections pg_catalog.pg_class --single 23505");
    assert!(tokens.contains(&"max_connections".to_string()));
    assert!(tokens.contains(&"max".to_string()));
    assert!(tokens.contains(&"connections".to_string()));
    assert!(tokens.contains(&"pg_catalog.pg_class".to_string()));
    assert!(tokens.contains(&"pg_catalog".to_string()));
    assert!(tokens.contains(&"pg_class".to_string()));
    assert!(tokens.contains(&"--single".to_string()));
    assert!(tokens.contains(&"single".to_string()));
    assert!(tokens.contains(&"23505".to_string()));
    // 23505 must not produce stray splits
    assert_eq!(tokens.iter().filter(|t| t.contains("23505")).count(), 1);
}

#[test]
fn builds_scoped_indexes_and_persists_to_server_sqlite_with_promotion() {
    let s16_a = SnapshotId::parse("pg16-r1").unwrap();
    let s16_b = SnapshotId::parse("pg16-r2").unwrap();
    let s17 = SnapshotId::parse("pg17-r1").unwrap();

    let n16 = parse_legal_notice(Major::V16, "2026-12-18T00:00:00Z", LEGAL.as_bytes(), "ci").unwrap();
    let n17 = parse_legal_notice(Major::V17, "2026-12-18T00:00:00Z", LEGAL.as_bytes(), "ci").unwrap();

    let p16 = ingest_html_page(Major::V16, &s16_a, "https://www.postgresql.org/docs/16/sql-merge.html", MERGE_16.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap();
    let m16_a = build_snapshot_manifest(s16_a.clone(), Major::V16, "2026-12-18T00:00:00Z", "mini", vec![n16.clone()], vec![p16]).unwrap();

    let p16_b = ingest_html_page(Major::V16, &s16_b, "https://www.postgresql.org/docs/16/sql-merge.html", MERGE_16.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap();
    let m16_b = build_snapshot_manifest(s16_b.clone(), Major::V16, "2026-12-19T00:00:00Z", "mini", vec![n16], vec![p16_b]).unwrap();

    let p17 = ingest_html_page(Major::V17, &s17, "https://www.postgresql.org/docs/17/sql-merge.html", MERGE_17.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap();
    let m17 = build_snapshot_manifest(s17, Major::V17, "2026-12-18T00:00:00Z", "mini", vec![n17], vec![p17]).unwrap();

    let mut reg = CatalogRegistry::new();
    reg.register(build_snapshot_index(&m16_b, SnapshotState::Ready, None).unwrap()).unwrap();
    reg.register(build_snapshot_index(&m17, SnapshotState::Ready, None).unwrap()).unwrap();
    assert_eq!(reg.catalog().entries.len(), 2);

    let temp_dir = std::env::temp_dir().join(format!("depth-index-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&temp_dir);
    std::fs::create_dir_all(&temp_dir).unwrap();
    let db_path = temp_dir.join("server.db");

    let mut conn = open_server_db(&db_path).unwrap();
    persist_and_promote_snapshot(&mut conn, &m16_a, "art-16-1", "none", "ingest-v1", "pg16").unwrap();
    persist_and_promote_snapshot(&mut conn, &m16_b, "art-16-2", "none", "ingest-v1", "pg16").unwrap();
    persist_and_promote_snapshot(&mut conn, &m17, "art-17-1", "none", "ingest-v1", "pg17").unwrap();

    let state_a: String = conn.query_row("SELECT state FROM snapshot WHERE id = 'pg16-r1'", [], |r| r.get(0)).unwrap();
    let state_b: String = conn.query_row("SELECT state FROM snapshot WHERE id = 'pg16-r2'", [], |r| r.get(0)).unwrap();
    assert_eq!(state_a, "stale");
    assert_eq!(state_b, "ready");

    drop(conn);
    let _ = std::fs::remove_dir_all(&temp_dir);
}
