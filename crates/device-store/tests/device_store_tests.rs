use depth_device_store::{
    build_public_handoff_markdown, extract_sqlstate_candidates, CaptureInput, DeviceStore,
    EvidenceInput, ProjectRecord, PublicHandoffCapture, PublicHandoffInput, RecentRecord,
    SaveDecisionInput,
};
use depth_protocol::sha256_hex;

fn sample_evidence(major: &str, chunk_id: &str, excerpt: &str) -> EvidenceInput {
    EvidenceInput {
        chunk_id: chunk_id.to_string(),
        heading: "MERGE".to_string(),
        source_url: format!("https://www.postgresql.org/docs/{major}/sql-merge.html"),
        excerpt: excerpt.to_string(),
        start_byte: 0,
        end_byte: excerpt.len(),
        sha256: sha256_hex(excerpt.as_bytes()),
    }
}

#[test]
fn at_f20_f21_f22_f23_f25_transactional_save_rollback_collections_notes_search_and_erase() {
    let mut store = DeviceStore::open_in_memory().unwrap();
    store
        .upsert_project(&ProjectRecord {
            id: "proj-prod".to_string(),
            name: "SecretProdApp".to_string(),
            major: "16".to_string(),
            changed_at: "2026-12-18T00:00:00Z".to_string(),
        })
        .unwrap();

    // AT-F20: fail on second capture -> full rollback, 0 rows written
    let bad_save = SaveDecisionInput {
        id: "dec-bad".to_string(),
        save_key: "key-bad".to_string(),
        project_id: Some("proj-prod".to_string()),
        prior_id: None,
        title: "Merge rollback test".to_string(),
        question: "Can MERGE use RETURNING?".to_string(),
        mode: "text".to_string(),
        saved_at: "2026-12-18T00:00:00Z".to_string(),
        captures: vec![
            CaptureInput {
                side: 0,
                major: "16".to_string(),
                snapshot: "pg16-seed".to_string(),
                captured_at: "2026-12-18T00:00:00Z".to_string(),
                finding: "Unsupported".to_string(),
                predicate: Some("merge.returning".to_string()),
                verdict: "unsupported".to_string(),
                evidence: vec![sample_evidence("16", "c16-m", "There is no RETURNING clause with MERGE.")],
            },
            CaptureInput {
                side: 1,
                major: "18".to_string(), // invalid!
                snapshot: "pg18-invalid".to_string(),
                captured_at: "2026-12-18T00:00:00Z".to_string(),
                finding: "Unknown".to_string(),
                predicate: None,
                verdict: "unknown".to_string(),
                evidence: vec![sample_evidence("17", "c17-m", "RETURNING")],
            },
        ],
        collection_ids: vec![],
    };
    assert!(store.save_decision(&bad_save).is_err());
    assert!(store.search_decisions(None, None, None, None).unwrap().is_empty());

    // Valid pair save + two collections
    store.create_collection("col-a", "Upgrade 17").unwrap();
    store.create_collection("col-b", "SQL Review").unwrap();

    let good_save = SaveDecisionInput {
        id: "dec-1".to_string(),
        save_key: "key-1".to_string(),
        project_id: Some("proj-prod".to_string()),
        prior_id: None,
        title: "Returning rows after merge".to_string(),
        question: "Can MERGE use RETURNING?".to_string(),
        mode: "text".to_string(),
        saved_at: "2026-12-18T00:00:00Z".to_string(),
        captures: vec![
            CaptureInput {
                side: 0,
                major: "16".to_string(),
                snapshot: "pg16-seed".to_string(),
                captured_at: "2026-12-18T00:00:00Z".to_string(),
                finding: "Unsupported".to_string(),
                predicate: Some("merge.returning".to_string()),
                verdict: "unsupported".to_string(),
                evidence: vec![sample_evidence("16", "c16-m", "There is no RETURNING clause with MERGE.")],
            },
            CaptureInput {
                side: 1,
                major: "17".to_string(),
                snapshot: "pg17-seed".to_string(),
                captured_at: "2026-12-18T00:00:00Z".to_string(),
                finding: "Supported".to_string(),
                predicate: Some("merge.returning".to_string()),
                verdict: "supported".to_string(),
                evidence: vec![sample_evidence("17", "c17-m", "[ RETURNING { * | output_expression } ]")],
            },
        ],
        collection_ids: vec!["col-a".to_string(), "col-b".to_string()],
    };
    let saved = store.save_decision(&good_save).unwrap();
    // Retry with same save_key returns existing record cleanly
    let retried = store.save_decision(&good_save).unwrap();
    assert_eq!(saved.id, retried.id);

    // AT-F21: remove from one collection, other survives
    store.set_membership("col-a", "dec-1", false).unwrap();
    assert!(store.search_decisions(None, None, Some("col-a"), None).unwrap().is_empty());
    assert_eq!(store.search_decisions(None, None, Some("col-b"), None).unwrap().len(), 1);

    // AT-F22: private note persists locally
    store.set_note("dec-1", "PRIVATE_CANARY_NOTE: customer billing table", "2026-12-18T01:00:00Z").unwrap();
    assert!(store.get_decision("dec-1").unwrap().note.unwrap().contains("PRIVATE_CANARY_NOTE"));

    // AT-F23: offline LIKE search on excerpt & title + major
    assert_eq!(store.search_decisions(Some("RETURNING"), Some("16"), None, None).unwrap().len(), 1);

    // AT-F15: linked revision leaves original untouched
    let rev2 = SaveDecisionInput {
        id: "dec-2".to_string(),
        save_key: "key-2".to_string(),
        project_id: Some("proj-prod".to_string()),
        prior_id: Some("dec-1".to_string()),
        title: "Returning rows after merge (recheck)".to_string(),
        question: "Can MERGE use RETURNING?".to_string(),
        mode: "text".to_string(),
        saved_at: "2026-12-19T00:00:00Z".to_string(),
        captures: vec![good_save.captures[1].clone()],
        collection_ids: vec![],
    };
    store.save_decision(&rev2).unwrap();
    assert_eq!(store.get_decision("dec-2").unwrap().prior_id.as_deref(), Some("dec-1"));
    assert_eq!(store.get_decision("dec-1").unwrap().captures.len(), 2);

    // AT-F07 & AT-F25: private search does not persist recents; clearing recents leaves decisions intact
    store
        .record_recent(
            &RecentRecord {
                id: "rec-1".to_string(),
                query: "max_connections".to_string(),
                major: "16".to_string(),
                snapshot: "pg16-seed".to_string(),
                searched_at: "2026-12-18T00:00:00Z".to_string(),
            },
            true,
            false,
        )
        .unwrap();
    store
        .record_recent(
            &RecentRecord {
                id: "rec-priv".to_string(),
                query: "secret_private_query".to_string(),
                major: "16".to_string(),
                snapshot: "pg16-seed".to_string(),
                searched_at: "2026-12-18T00:01:00Z".to_string(),
            },
            true,
            true, // private mode active
        )
        .unwrap();
    assert_eq!(store.list_recents().unwrap().len(), 1);

    store.clear_recents().unwrap();
    assert!(store.list_recents().unwrap().is_empty());
    assert_eq!(store.search_decisions(None, None, None, None).unwrap().len(), 2);

    store.erase_all().unwrap();
    assert!(store.search_decisions(None, None, None, None).unwrap().is_empty());
}

#[test]
fn at_f16_f17_f19_sqlstate_extraction_and_public_handoff_exclude_canaries() {
    let raw_log = "2026-12-18 ERROR: duplicate key value violates unique constraint CANARY_SECRET_ROW\nSQLSTATE: 23505\nrelated SQLSTATE 23503";
    let ext = extract_sqlstate_candidates(raw_log);
    assert!(!ext.truncated);
    assert_eq!(ext.candidates, vec!["23505", "23503"]);

    let md = build_public_handoff_markdown(&PublicHandoffInput {
        summary_heading: "MERGE with RETURNING".to_string(),
        captures: vec![
            PublicHandoffCapture {
                major: "16".to_string(),
                heading: "MERGE".to_string(),
                source_url: "https://www.postgresql.org/docs/16/sql-merge.html".to_string(),
                finding: "Clause excluded in PostgreSQL 16".to_string(),
                captured_at: "2026-12-18T00:00:00Z".to_string(),
            },
            PublicHandoffCapture {
                major: "17".to_string(),
                heading: "MERGE".to_string(),
                source_url: "https://www.postgresql.org/docs/17/sql-merge.html".to_string(),
                finding: "Clause supported in PostgreSQL 17".to_string(),
                captured_at: "2026-12-18T00:00:00Z".to_string(),
            },
        ],
    })
    .unwrap();
    assert!(md.contains("PostgreSQL 16"));
    assert!(md.contains("PostgreSQL 17"));
    assert!(!md.contains("CANARY_SECRET_ROW"));
    assert!(!md.contains("SecretProdApp"));
}
