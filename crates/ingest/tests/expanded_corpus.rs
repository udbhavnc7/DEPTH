use depth_ingest::{
    build_snapshot_manifest, ingest_html_page, parse_legal_notice, verify_manifest_invariants,
    DEFAULT_MAX_PAGE_BYTES,
};
use depth_protocol::{Major, SnapshotId};

const LEGAL: &str = "<html><body><main><p>PostgreSQL Copyright.</p></main></body></html>";

const CONNECTION_HTML_16: &str = r#"<!doctype html><html><head><title>Connections and Authentication</title></head><body><main>
<h1>19.3. Connections and Authentication</h1>
<dl>
  <dt id="GUC-MAX-CONNECTIONS">max_connections (integer)</dt>
  <dd><p>Determines the maximum number of concurrent connections to the database server. The default is typically 100 connections.</p></dd>
</dl>
<h2>Duplicate Boilerplate Test</h2>
<p>Repeated note across sections.</p>
<p>Repeated note across sections.</p>
</main></body></html>"#;

#[test]
fn preserves_guc_identifiers_anchors_and_deduplicates_duplicate_sections() {
    let snap = SnapshotId::parse("pg16-r1a").unwrap();
    let notice = parse_legal_notice(Major::V16, "2026-12-18T00:00:00Z", LEGAL.as_bytes(), "ci").unwrap();
    let parsed = ingest_html_page(
        Major::V16,
        &snap,
        "https://www.postgresql.org/docs/16/runtime-config-connection.html",
        CONNECTION_HTML_16.as_bytes(),
        DEFAULT_MAX_PAGE_BYTES,
    )
    .unwrap();

    assert!(parsed
        .section
        .anchors
        .iter()
        .any(|a| a.anchor_id == "GUC-MAX-CONNECTIONS" && a.url.ends_with("#GUC-MAX-CONNECTIONS")));
    assert!(parsed
        .chunks
        .iter()
        .any(|c| c.body.contains("max_connections") && c.body.contains("100 connections")));

    let manifest = build_snapshot_manifest(
        snap,
        Major::V16,
        "2026-12-18T00:00:00Z",
        "R1a expanded",
        vec![notice],
        vec![parsed],
    )
    .unwrap();
    verify_manifest_invariants(&manifest).unwrap();
}
