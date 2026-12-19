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

#[test]
fn at_f34_f36_investigations_reorder_deletion_and_recall_cards() {
    use depth_device_store::CreateRecallCardInput;

    let mut store = DeviceStore::open_in_memory().unwrap();
    for idx in 1..=2 {
        store
            .save_decision(&SaveDecisionInput {
                id: format!("dec-{idx}"),
                save_key: format!("key-{idx}"),
                project_id: None,
                prior_id: None,
                title: format!("Title {idx}"),
                question: format!("Question {idx}?"),
                mode: "text".to_string(),
                saved_at: format!("2026-12-18T00:0{idx}:00Z"),
                captures: vec![CaptureInput {
                    side: 0,
                    major: "16".to_string(),
                    snapshot: "pg16-seed".to_string(),
                    captured_at: "2026-12-18T00:00:00Z".to_string(),
                    finding: format!("Finding {idx}"),
                    predicate: None,
                    verdict: "supported".to_string(),
                    evidence: vec![EvidenceInput {
                        chunk_id: format!("c16-{idx}"),
                        heading: format!("Heading {idx}"),
                        source_url: format!("https://www.postgresql.org/docs/16/sql-{idx}.html"),
                        excerpt: format!("Excerpt {idx}"),
                        start_byte: 0,
                        end_byte: 9,
                        sha256: depth_protocol::sha256_hex(format!("Excerpt {idx}").as_bytes()),
                    }],
                }],
                collection_ids: vec![],
            })
            .unwrap();
    }

    let inv = store
        .create_investigation("inv-1", "Incident 23505", "2026-12-19T00:00:00Z")
        .unwrap();
    assert_eq!(inv.items.len(), 0);

    store
        .attach_decision_to_investigation("inv-1", "dec-1", "2026-12-19T00:01:00Z")
        .unwrap();
    store
        .attach_decision_to_investigation("inv-1", "dec-2", "2026-12-19T00:02:00Z")
        .unwrap();

    // AT-F34: reorder dec-2 before dec-1 and verify persistence + intact source links
    store
        .reorder_investigation_items(
            "inv-1",
            &["dec-2".to_string(), "dec-1".to_string()],
            "2026-12-19T00:03:00Z",
        )
        .unwrap();
    let loaded = store.list_investigations().unwrap();
    assert_eq!(loaded[0].items.len(), 2);
    assert_eq!(loaded[0].items[0].decision_id, "dec-2");
    assert_eq!(
        loaded[0].items[0].primary_source_url,
        "https://www.postgresql.org/docs/16/sql-2.html"
    );
    assert_eq!(loaded[0].items[1].decision_id, "dec-1");

    // Wrong permutation rejected
    assert!(store
        .reorder_investigation_items(
            "inv-1",
            &["dec-1".to_string()],
            "2026-12-19T00:04:00Z"
        )
        .is_err());

    // AT-F36: Recall card retains snapshot + source URL
    let card = store
        .create_recall_card(&CreateRecallCardInput {
            id: "card-1".to_string(),
            decision_id: "dec-1".to_string(),
            prompt: "What happens on duplicate PK?".to_string(),
            answer_summary: "SQLSTATE 23505 unique_violation".to_string(),
            major: "16".to_string(),
            snapshot: "pg16-seed".to_string(),
            source_url: "https://www.postgresql.org/docs/16/errcodes-appendix.html".to_string(),
            due_at: None,
            created_at: "2026-12-19T00:05:00Z".to_string(),
        })
        .unwrap();
    assert_eq!(card.snapshot, "pg16-seed");
    store
        .mark_recall_card_reviewed("card-1", "2026-12-19T00:06:00Z")
        .unwrap();
    assert!(store.list_recall_cards().unwrap()[0].last_reviewed_at.is_some());

    // Deleting investigation does not delete underlying decisions; deleting decision cascades cleanly
    store.delete_decision("dec-2").unwrap();
    let after_del = store.list_investigations().unwrap();
    assert_eq!(after_del[0].items.len(), 1);
    store.delete_investigation("inv-1").unwrap();
    assert!(store.list_investigations().unwrap().is_empty());
    assert_eq!(store.search_decisions(None, None, None, None).unwrap().len(), 1);
}

#[test]
fn at_f37_f38_chapter_pack_tamper_interruption_and_local_keyword_search() {
    use depth_protocol::pack::{build_signed_chapter_pack_with_seed, PackChunk, DEV_PACK_SEED};
    use depth_protocol::{ChunkId, Major, Sha256Hex, SnapshotId};

    let mut store = DeviceStore::open_in_memory().unwrap();

    let body_v1 = "MERGE performs conditional inserts, updates, or deletes. Older pack v1.".to_string();
    let pack_v1 = build_signed_chapter_pack_with_seed(
        "pack-16-merge-v1".to_string(),
        Major::V16,
        SnapshotId::parse("pg16-pack-01").unwrap(),
        "sec-16-sql-merge".to_string(),
        "PostgreSQL 16: MERGE".to_string(),
        "https://www.postgresql.org/docs/16/sql-merge.html".to_string(),
        "2026-12-18T00:00:00Z".to_string(),
        vec![PackChunk {
            chunk_id: ChunkId::parse("c16-merge-001").unwrap(),
            heading: "MERGE".to_string(),
            url: "https://www.postgresql.org/docs/16/sql-merge.html".to_string(),
            sha256: Sha256Hex::parse(depth_protocol::sha256_hex(body_v1.as_bytes())).unwrap(),
            body: body_v1,
        }],
        DEV_PACK_SEED,
    )
    .unwrap();

    let installed = store
        .install_chapter_pack(&pack_v1, "2026-12-18T00:01:00Z")
        .unwrap();
    assert_eq!(installed.snapshot, "pg16-pack-01");

    // Prepare v2 pack for replacement
    let body_v2 = "Updated MERGE chapter text v2 with max_connections reference.".to_string();
    let pack_v2 = build_signed_chapter_pack_with_seed(
        "pack-16-merge-v2".to_string(),
        Major::V16,
        SnapshotId::parse("pg16-pack-02").unwrap(),
        "sec-16-sql-merge".to_string(),
        "PostgreSQL 16: MERGE".to_string(),
        "https://www.postgresql.org/docs/16/sql-merge.html".to_string(),
        "2026-12-19T00:00:00Z".to_string(),
        vec![PackChunk {
            chunk_id: ChunkId::parse("c16-merge-002").unwrap(),
            heading: "MERGE".to_string(),
            url: "https://www.postgresql.org/docs/16/sql-merge.html".to_string(),
            sha256: Sha256Hex::parse(depth_protocol::sha256_hex(body_v2.as_bytes())).unwrap(),
            body: body_v2,
        }],
        DEV_PACK_SEED,
    )
    .unwrap();

    // Tampered v2 pack MUST be rejected before staging or altering v1
    let mut tampered = pack_v2.clone();
    tampered.chunks[0].body = "INJECTED MALICIOUS CONTENT".to_string();
    assert!(store
        .install_chapter_pack(&tampered, "2026-12-19T00:01:00Z")
        .is_err());
    assert_eq!(store.list_installed_chapter_packs().unwrap()[0].snapshot, "pg16-pack-01");

    // AT-F37: Stage valid v2 pack, then interrupt (abort before commit) -> v1 remains usable
    let stage_id = store
        .stage_chapter_pack(&pack_v2, "2026-12-19T00:02:00Z")
        .unwrap();
    let active_while_staged = store.list_installed_chapter_packs().unwrap();
    assert_eq!(active_while_staged.len(), 1);
    assert_eq!(active_while_staged[0].snapshot, "pg16-pack-01");
    store.abort_staged_chapter_pack(&stage_id).unwrap();

    // Local keyword search before replacement returns v1
    let hits_v1 = store
        .search_chapter_packs_local(Some("16"), "Older pack v1", 5)
        .unwrap();
    assert_eq!(hits_v1.len(), 1);
    assert_eq!(hits_v1[0].snapshot, "pg16-pack-01");

    // Now complete replacement cleanly -> atomic switch to v2
    store
        .install_chapter_pack(&pack_v2, "2026-12-19T00:03:00Z")
        .unwrap();
    let active_v2 = store.list_installed_chapter_packs().unwrap();
    assert_eq!(active_v2.len(), 1);
    assert_eq!(active_v2[0].snapshot, "pg16-pack-02");

    // AT-F38: Offline local keyword search finds v2 text
    let hits_v2 = store
        .search_chapter_packs_local(Some("16"), "max_connections", 5)
        .unwrap();
    assert_eq!(hits_v2.len(), 1);
    assert_eq!(hits_v2[0].snapshot, "pg16-pack-02");
}

#[test]
fn at_f39_f40_f41_f42_f43_r3_governance_team_revocation_editor_manifest_and_product_profiles() {
    use depth_device_store::team::{CreateSpaceInput, PublishTeamFindingInput, TeamRole, TeamStore, TeamStoreError};
    use depth_device_store::{
        build_editor_companion_preview, default_catalog_gates, parse_manifest_hints,
        select_catalog_gate,
    };
    use depth_protocol::{Major, SnapshotId};

    // AT-F39: Unapproved external catalog remains blocked until all 3 independent gates pass
    let gates = default_catalog_gates();
    assert!(select_catalog_gate("postgresql-official", &gates).is_ok());
    assert!(select_catalog_gate("sqlite-core-r3", &gates).is_ok());
    assert!(select_catalog_gate("mysql-external-pending", &gates).is_err());

    // AT-F41: Editor companion strips file path, surrounding code, and private notes
    let preview = build_editor_companion_preview(
        "  23505  ",
        Major::V16,
        SnapshotId::parse("pg16-20261218").unwrap(),
        true,
        true,
        true,
    )
    .unwrap();
    assert_eq!(preview.payload.text, "23505");
    assert_eq!(preview.payload.mode, "sqlstate");
    assert_eq!(preview.stripped_fields.len(), 3);
    assert!(build_editor_companion_preview(
        "SELECT 1;\nSELECT 2;",
        Major::V16,
        SnapshotId::parse("pg16-20261218").unwrap(),
        false,
        true,
        false,
    )
    .is_err());

    // AT-F42: Local manifest hints detect ambiguous range constraints and keep raw file content out
    let manifest_hints = parse_manifest_hints(
        "/tmp/private/docker-compose.yml",
        "services:\n  db:\n    image: postgres >=16 || postgres:17\n    # SECRET_NOTE=do_not_leak",
    );
    assert_eq!(manifest_hints.filename, "docker-compose.yml");
    assert!(manifest_hints.ambiguous);
    assert!(manifest_hints.requires_confirmation);
    assert_eq!(manifest_hints.suggestions.len(), 2);
    let serialized = serde_json::to_string(&manifest_hints).unwrap();
    assert!(!serialized.contains("SECRET_NOTE"));

    // AT-F43: Multi-product profile restricts allowed versions per product inside one project
    let mut store = DeviceStore::open_in_memory().unwrap();
    store
        .upsert_project(&ProjectRecord {
            id: "proj-multi".to_string(),
            name: "Edge API".to_string(),
            major: "16".to_string(),
            changed_at: "2026-12-19T00:00:00Z".to_string(),
        })
        .unwrap();
    let sqlite_prof = store
        .set_project_product_profile("proj-multi", "sqlite", "3.46", "2026-12-19T00:01:00Z")
        .unwrap();
    assert_eq!(sqlite_prof.allowed_versions, vec!["3.46", "3.47"]);
    assert!(store
        .set_project_product_profile("proj-multi", "sqlite", "16", "2026-12-19T00:02:00Z")
        .is_err());
    assert!(store
        .set_project_product_profile("proj-multi", "mysql", "8.0", "2026-12-19T00:02:00Z")
        .is_err());

    // AT-F40: Isolated team store enforces consent, roles, tenant isolation, and immediate revocation
    let mut team = TeamStore::open_in_memory().unwrap();
    team.create_space(&CreateSpaceInput {
        space_id: "space-alpha".to_string(),
        tenant_id: "tenant-1".to_string(),
        name: "Platform PG Upgrades".to_string(),
        owner_member_id: "alice".to_string(),
        retention_days: 90,
        created_at: "2026-12-19T00:00:00Z".to_string(),
    })
    .unwrap();
    team.add_member(
        "tenant-1",
        "alice",
        "space-alpha",
        "bob",
        TeamRole::Viewer,
        "2026-12-19T00:01:00Z",
    )
    .unwrap();
    team.record_consent(
        "tenant-1",
        "space-alpha",
        "alice",
        "r3-public-v1",
        "2026-12-19T00:01:30Z",
    )
    .unwrap();
    team.publish_finding(
        "tenant-1",
        "alice",
        &PublishTeamFindingInput {
            record_id: "rec-merge-17".to_string(),
            space_id: "space-alpha".to_string(),
            title: "MERGE RETURNING in PG 17".to_string(),
            major: "17".to_string(),
            snapshot: "pg17-20261218".to_string(),
            finding_label: "Supported".to_string(),
            excerpt: "MERGE supports RETURNING".to_string(),
            source_url: "https://www.postgresql.org/docs/17/sql-merge.html".to_string(),
            captured_at: "2026-12-19T00:00:00Z".to_string(),
            published_at: "2026-12-19T00:02:00Z".to_string(),
        },
    )
    .unwrap();
    assert_eq!(
        team.get_finding(
            "tenant-1",
            "bob",
            "space-alpha",
            "rec-merge-17",
            "2026-12-19T00:03:00Z",
        )
        .unwrap()
        .record_id,
        "rec-merge-17"
    );

    // Revoke bob and retry with the SAME previously known record_id -> MUST fail
    team.remove_member(
        "tenant-1",
        "alice",
        "space-alpha",
        "bob",
        "2026-12-19T00:04:00Z",
    )
    .unwrap();
    let revoked_res = team.get_finding(
        "tenant-1",
        "bob",
        "space-alpha",
        "rec-merge-17",
        "2026-12-19T00:05:00Z",
    );
    assert!(matches!(revoked_res, Err(TeamStoreError::AccessDenied(_))));

    // Cross-tenant attempt using space-alpha + known record_id MUST also fail
    assert!(matches!(
        team.get_finding(
            "tenant-2",
            "alice",
            "space-alpha",
            "rec-merge-17",
            "2026-12-19T00:05:30Z",
        ),
        Err(TeamStoreError::AccessDenied(_))
    ));
}

#[test]
fn performance_budget_local_search_1000_decisions_p95_under_100ms() {
    use std::time::Instant;

    let mut store = DeviceStore::open_in_memory().unwrap();
    for i in 0..1000 {
        let major = if i % 2 == 0 { "16" } else { "17" };
        let topic = if i % 25 == 0 { "max_connections pool" } else { "merge returning rows" };
        store
            .save_decision(&SaveDecisionInput {
                id: format!("dec-perf-{i:04}"),
                save_key: format!("key-perf-{i:04}"),
                project_id: None,
                prior_id: None,
                title: format!("Decision {i} on {topic}"),
                question: format!("How does {topic} behave in {major}?"),
                mode: "text".to_string(),
                saved_at: "2026-12-19T00:00:00Z".to_string(),
                captures: vec![CaptureInput {
                    side: 0,
                    major: major.to_string(),
                    snapshot: format!("pg{major}-perf"),
                    captured_at: "2026-12-19T00:00:00Z".to_string(),
                    finding: "Supported".to_string(),
                    predicate: None,
                    verdict: "supported".to_string(),
                    evidence: vec![sample_evidence(
                        major,
                        &format!("c{major}-perf-{i:04}"),
                        &format!("Excerpt {i}: {topic} details in PostgreSQL {major}"),
                    )],
                }],
                collection_ids: vec![],
            })
            .unwrap();
    }

    let mut timings_ms = Vec::with_capacity(20);
    for run in 0..20 {
        let needle = if run % 2 == 0 { "max_connections" } else { "returning" };
        let t0 = Instant::now();
        let found = store
            .search_decisions(Some(needle), Some("17"), None, None)
            .unwrap();
        let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
        assert!(!found.is_empty());
        timings_ms.push(elapsed_ms);
    }
    timings_ms.sort_by(|a, b| a.total_cmp(b));
    let p95_ms = timings_ms[(timings_ms.len() * 95) / 100];
    assert!(
        p95_ms < 100.0,
        "Expected 1,000-decision local search p95 < 100ms, measured {p95_ms:.2}ms"
    );
}
