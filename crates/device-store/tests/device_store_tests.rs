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

#[test]
fn at_f29_f31_f32_r2_review_queue_migration_recovery_and_checklist_export() {
    use depth_device_store::{
        build_public_upgrade_checklist_markdown, CreateReviewRunInput, ReviewRowInput,
        ReviewRowResultUpdate,
    };

    let tmp_dir = std::env::temp_dir().join(format!("depth-r2-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp_dir);
    std::fs::create_dir_all(&tmp_dir).unwrap();
    let db_path = tmp_dir.join("device.sqlite");

    // Seed an existing R1 v1 database to test transactional backup + v2 migration
    {
        let conn = rusqlite::Connection::open(&db_path).unwrap();
        conn.execute_batch(depth_device_store::DEVICE_SCHEMA_SQL).unwrap();
    }

    let mut store = DeviceStore::open(&db_path).unwrap();
    assert!(!db_path.with_extension("v1.bak").exists());

    // Seed 11 saved decisions
    for idx in 1..=11 {
        store
            .save_decision(&SaveDecisionInput {
                id: format!("dec-{idx}"),
                save_key: format!("key-{idx}"),
                project_id: None,
                prior_id: None,
                title: format!("Decision {idx}"),
                question: if idx == 1 {
                    "Can MERGE use RETURNING?".to_string()
                } else {
                    format!("Query {idx}?")
                },
                mode: "text".to_string(),
                saved_at: format!("2026-12-18T00:{idx:02}:00Z"),
                captures: vec![CaptureInput {
                    side: 0,
                    major: "16".to_string(),
                    snapshot: "pg16-old".to_string(),
                    captured_at: "2026-12-18T00:00:00Z".to_string(),
                    finding: "Prior finding".to_string(),
                    predicate: Some("merge.returning".to_string()),
                    verdict: "unsupported".to_string(),
                    evidence: vec![EvidenceInput {
                        chunk_id: format!("c16-{idx}"),
                        heading: "MERGE".to_string(),
                        source_url: "https://www.postgresql.org/docs/16/sql-merge.html".to_string(),
                        excerpt: "MERGE does not support RETURNING.".to_string(),
                        start_byte: 0,
                        end_byte: 33,
                        sha256: depth_protocol::sha256_hex(b"MERGE does not support RETURNING."),
                    }],
                }],
                collection_ids: vec![],
            })
            .unwrap();
        store
            .set_note(&format!("dec-{idx}"), &format!("PRIVATE_R2_CANARY_{idx}"), "2026-12-18T01:00:00Z")
            .unwrap();
    }

    let make_row = |idx: usize| ReviewRowInput {
        decision_id: format!("dec-{idx}"),
        question: if idx == 1 {
            "Can MERGE use RETURNING?".to_string()
        } else {
            format!("Query {idx}?")
        },
        mode: "text".to_string(),
        prior_major: "16".to_string(),
        prior_snapshot: "pg16-old".to_string(),
        prior_finding: "Prior finding".to_string(),
        prior_verdict: "unsupported".to_string(),
    };

    // AT-F29: 11 rows rejected before run creation
    let eleven = (1..=11).map(make_row).collect();
    assert!(store
        .create_review_run(&CreateReviewRunInput {
            id: "run-too-big".to_string(),
            target_major: "17".to_string(),
            target_snapshot: "pg17-new".to_string(),
            created_at: "2026-12-19T00:00:00Z".to_string(),
            rows: eleven,
        })
        .is_err());

    // Valid 4-row batch starts running
    let run = store
        .create_review_run(&CreateReviewRunInput {
            id: "run-1".to_string(),
            target_major: "17".to_string(),
            target_snapshot: "pg17-new".to_string(),
            created_at: "2026-12-19T00:00:00Z".to_string(),
            rows: (1..=4).map(make_row).collect(),
        })
        .unwrap();
    assert_eq!(run.status, "running");

    // Complete 2 rows (contradictory + failed), mark row 1 reviewed; rows 3 & 4 remain pending
    store
        .update_review_row_result(&ReviewRowResultUpdate {
            run_id: "run-1".to_string(),
            decision_id: "dec-1".to_string(),
            machine_label: "contradictory".to_string(),
            new_snapshot: Some("pg17-new".to_string()),
            new_finding: Some("MERGE with RETURNING: supported".to_string()),
            new_verdict: Some("supported".to_string()),
            new_source_url: Some("https://www.postgresql.org/docs/17/sql-merge.html".to_string()),
            error_message: None,
            updated_at: "2026-12-19T00:01:00Z".to_string(),
        })
        .unwrap();
    store
        .set_review_row_human_status("run-1", "dec-1", "reviewed", "2026-12-19T00:01:30Z")
        .unwrap();
    store
        .update_review_row_result(&ReviewRowResultUpdate {
            run_id: "run-1".to_string(),
            decision_id: "dec-2".to_string(),
            machine_label: "failed".to_string(),
            new_snapshot: None,
            new_finding: None,
            new_verdict: None,
            new_source_url: None,
            error_message: Some("Provider timed out".to_string()),
            updated_at: "2026-12-19T00:02:00Z".to_string(),
        })
        .unwrap();

    // AT-F31: Reopen client DB -> interrupted run automatically pauses and completed rows stay intact
    drop(store);
    let reopened = DeviceStore::open(&db_path).unwrap();
    let runs = reopened.list_review_runs().unwrap();
    assert_eq!(runs.len(), 1);
    assert_eq!(runs[0].status, "paused");
    assert_eq!(runs[0].rows[0].machine_label, "contradictory");
    assert_eq!(runs[0].rows[0].human_status, "reviewed");
    assert_eq!(runs[0].rows[1].machine_label, "failed");
    assert_eq!(runs[0].rows[2].machine_label, "pending");

    // AT-F32: Checklist puts open failed rows BEFORE reviewed rows and omits private notes
    let md = build_public_upgrade_checklist_markdown(&runs[0]).unwrap();
    let idx_failed = md.find("Query 2?").unwrap();
    let idx_reviewed = md.find("Can MERGE use RETURNING?").unwrap();
    assert!(idx_failed < idx_reviewed, "Open/failed row must precede reviewed row");
    assert!(md.contains("Provider timed out"));
    assert!(!md.contains("PRIVATE_R2_CANARY"));

    let _ = std::fs::remove_dir_all(&tmp_dir);
}
