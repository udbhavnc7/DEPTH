use depth_ingest::{
    build_snapshot_manifest, ingest_html_page, parse_legal_notice, verify_manifest_invariants,
    DEFAULT_MAX_PAGE_BYTES,
};
use depth_protocol::{FindingValue, Major, SnapshotId};

const LEGAL_HTML_16: &str = r#"<!doctype html><html><head><title>Legal Notice</title></head><body><main>
<h1>Legal Notice</h1>
<p>PostgreSQL is Copyright (c) 1996-2024 by The PostgreSQL Global Development Group.</p>
</main></body></html>"#;

const LEGAL_HTML_17: &str = r#"<!doctype html><html><head><title>Legal Notice</title></head><body><main>
<h1>Legal Notice</h1>
<p>PostgreSQL is Copyright (c) 1996-2025 by The PostgreSQL Global Development Group.</p>
</main></body></html>"#;

const MERGE_HTML_16: &str = r#"<!doctype html><html><head><title>MERGE</title></head><body>
<div class="navheader"><a href="index.html">Home</a></div>
<main id="docContent">
  <div class="breadcrumb">SQL Commands / MERGE</div>
  <h1 id="sql-merge">MERGE</h1>
  <h2 id="sql-merge-synopsis">Synopsis</h2>
  <pre>MERGE INTO target_table_name [ [ AS ] target_alias ]
USING data_source ON join_condition
WHEN MATCHED THEN { UPDATE SET ... | DELETE | DO NOTHING }</pre>
  <h2 id="sql-merge-description">Description</h2>
  <p>MERGE performs actions that modify rows in the target table using a source relation. There is no RETURNING clause with MERGE.</p>
</main>
<script>alert("ignore me")</script>
</body></html>"#;

const MERGE_HTML_17: &str = r#"<!doctype html><html><head><title>MERGE</title></head><body>
<main id="docContent">
  <div class="breadcrumb">SQL Commands / MERGE</div>
  <h1 id="sql-merge">MERGE</h1>
  <h2 id="sql-merge-synopsis">Synopsis</h2>
  <pre>MERGE INTO target_table_name [ [ AS ] target_alias ]
USING data_source ON join_condition
WHEN MATCHED THEN { UPDATE SET ... | DELETE | DO NOTHING }
[ RETURNING { * | output_expression [ [ AS ] output_name ] } [, ...] ]</pre>
  <h2 id="sql-merge-description">Description</h2>
  <p>MERGE supports an optional RETURNING clause and merge_action() to inspect each action performed.</p>
</main>
</body></html>"#;

const ERRCODES_HTML_16: &str = r#"<!doctype html><html><head><title>Appendix A. PostgreSQL Error Codes</title></head><body><main>
<h1 id="errcodes-appendix">Appendix A. PostgreSQL Error Codes</h1>
<table>
  <thead><tr><th>Error Code</th><th>Condition Name</th></tr></thead>
  <tbody>
    <tr><td colspan="2">Class 23 — Integrity Constraint Violation</td></tr>
    <tr><td>23503</td><td>foreign_key_violation</td></tr>
    <tr><td>23505</td><td>unique_violation</td></tr>
  </tbody>
</table>
</main></body></html>"#;

const ERRCODES_HTML_17: &str = r#"<!doctype html><html><head><title>Appendix A. PostgreSQL Error Codes</title></head><body><main>
<h1 id="errcodes-appendix">Appendix A. PostgreSQL Error Codes</h1>
<table>
  <thead><tr><th>Error Code</th><th>Condition Name</th></tr></thead>
  <tbody>
    <tr><td colspan="2">Class 23 — Integrity Constraint Violation</td></tr>
    <tr><td>23503</td><td>foreign_key_violation</td></tr>
    <tr><td>23505</td><td>unique_violation</td></tr>
  </tbody>
</table>
</main></body></html>"#;

#[test]
fn imports_two_merge_pages_and_appendix_samples_with_anchors_and_notices() {
    let snap16 = SnapshotId::parse("pg16-mini-01").unwrap();
    let snap17 = SnapshotId::parse("pg17-mini-01").unwrap();

    let n16 = parse_legal_notice(Major::V16, "2026-12-18T00:00:00Z", LEGAL_HTML_16.as_bytes(), "ci").unwrap();
    let n17 = parse_legal_notice(Major::V17, "2026-12-18T00:00:00Z", LEGAL_HTML_17.as_bytes(), "ci").unwrap();

    let p16_merge = ingest_html_page(
        Major::V16,
        &snap16,
        "https://www.postgresql.org/docs/16/sql-merge.html",
        MERGE_HTML_16.as_bytes(),
        DEFAULT_MAX_PAGE_BYTES,
    )
    .unwrap();
    let p16_err = ingest_html_page(
        Major::V16,
        &snap16,
        "https://www.postgresql.org/docs/16/errcodes-appendix.html",
        ERRCODES_HTML_16.as_bytes(),
        DEFAULT_MAX_PAGE_BYTES,
    )
    .unwrap();

    let p17_merge = ingest_html_page(
        Major::V17,
        &snap17,
        "https://www.postgresql.org/docs/17/sql-merge.html",
        MERGE_HTML_17.as_bytes(),
        DEFAULT_MAX_PAGE_BYTES,
    )
    .unwrap();
    let p17_err = ingest_html_page(
        Major::V17,
        &snap17,
        "https://www.postgresql.org/docs/17/errcodes-appendix.html",
        ERRCODES_HTML_17.as_bytes(),
        DEFAULT_MAX_PAGE_BYTES,
    )
    .unwrap();

    let m16 = build_snapshot_manifest(
        snap16,
        Major::V16,
        "2026-12-18T00:00:00Z",
        "M0 mini corpus (MERGE + Appendix A)",
        vec![n16],
        vec![p16_merge, p16_err],
    )
    .unwrap();
    let m17 = build_snapshot_manifest(
        snap17,
        Major::V17,
        "2026-12-18T00:00:00Z",
        "M0 mini corpus (MERGE + Appendix A)",
        vec![n17],
        vec![p17_merge, p17_err],
    )
    .unwrap();

    verify_manifest_invariants(&m16).unwrap();
    verify_manifest_invariants(&m17).unwrap();

    // Navigation & scripts stripped
    assert!(!m16.chunks.iter().any(|c| c.body.contains("alert(\"ignore me\")")));
    // Anchors mapped cleanly
    assert!(m16.sections[0].anchors.iter().any(|a| a.anchor_id == "sql-merge-description"));
    // Code indentation & LF preserved
    assert!(m16.chunks.iter().any(|c| !c.body.contains('\r')));

    // Reviewed predicates match expected 16 vs 17 capability difference
    assert!(m16.facts.iter().any(|f| f.predicate == "merge.returning" && f.value == FindingValue::Unsupported));
    assert!(m17.facts.iter().any(|f| f.predicate == "merge.returning" && f.value == FindingValue::Supported));
    assert!(m16.sqlstates.iter().any(|s| s.code == "23505" && s.condition == "unique_violation"));
    assert!(m17.sqlstates.iter().any(|s| s.code == "23505" && s.condition == "unique_violation"));
}

#[test]
fn rejects_disallowed_urls_and_oversized_pages() {
    let snap16 = SnapshotId::parse("pg16-mini-01").unwrap();
    assert!(ingest_html_page(
        Major::V16,
        &snap16,
        "https://evil.example/docs/16/sql-merge.html",
        MERGE_HTML_16.as_bytes(),
        DEFAULT_MAX_PAGE_BYTES,
    )
    .is_err());

    assert!(ingest_html_page(
        Major::V16,
        &snap16,
        "https://www.postgresql.org/docs/17/sql-merge.html",
        MERGE_HTML_17.as_bytes(),
        DEFAULT_MAX_PAGE_BYTES,
    )
    .is_err());

    assert!(ingest_html_page(
        Major::V16,
        &snap16,
        "https://www.postgresql.org/docs/16/sql-merge.html",
        MERGE_HTML_16.as_bytes(),
        10,
    )
    .is_err());
}
