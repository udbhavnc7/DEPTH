use depth_lua_host::{
    bundled_policy_digest, FusedCandidate, LuaPolicyEngine, PostingInput,
};
use std::collections::HashSet;

#[test]
fn lua_sandbox_blocks_os_io_debug_package_and_infinite_loops() {
    let engine = LuaPolicyEngine::new(None).unwrap();
    assert!(engine
        .eval_sandboxed_bool("os == nil and io == nil and debug == nil and package == nil and load == nil and dofile == nil")
        .unwrap());
    // Infinite loop must abort via instruction budget hook
    let runaway = engine.eval_sandboxed_bool("(function() while true do end end)()");
    assert!(runaway.is_err());
}

#[test]
fn lua_bm25_matches_hand_checked_ln_1_6() {
    let engine = LuaPolicyEngine::new(Some(&bundled_policy_digest())).unwrap();
    // N=3, df=2, tf=1, all doc_lengths=5, mean_length=5 => ln(1.6)
    let postings = [
        PostingInput { doc_ord: 0, tf: 1 },
        PostingInput { doc_ord: 1, tf: 1 },
    ];
    let doc_lengths = [5, 5, 5];
    let res = engine
        .score_bm25_batch(&postings, 3, 2, &doc_lengths, 5.0, 1.2, 0.75)
        .unwrap();
    let expected = 1.6_f64.ln();
    assert!((res[0].1 - expected).abs() < 1e-12);
    assert!((res[1].1 - expected).abs() < 1e-12);
}

#[test]
fn lua_rrf_matches_worked_example_from_rank_fusion_spec() {
    let engine = LuaPolicyEngine::new(None).unwrap();
    let lexical = vec!["A".to_string(), "B".to_string()];
    let dense = vec!["B".to_string(), "C".to_string(), "A".to_string()];
    let fused = engine.fuse_rrf(60, &lexical, &dense).unwrap();
    assert_eq!(fused.len(), 3);

    // Winner must be B (0.03252247), then A (0.03226646), then C (0.01612903)
    assert_eq!(fused[0].chunk_id, "B");
    assert!((fused[0].total - 0.03252247).abs() < 1e-6);
    assert_eq!(fused[1].chunk_id, "A");
    assert!((fused[1].total - 0.03226646).abs() < 1e-6);
    assert_eq!(fused[2].chunk_id, "C");
    assert!(fused[2].lexical_rank.is_none());
    assert!((fused[2].lexical_part - 0.0).abs() < 1e-12);
    assert!((fused[2].total - 0.01612903).abs() < 1e-6);
}

#[test]
fn host_rejects_foreign_snapshot_id_injected_into_fused_results() {
    let allowed: HashSet<&str> = ["c16-a", "c16-b"].into_iter().collect();
    let tampered = vec![FusedCandidate {
        chunk_id: "c17-foreign".to_string(),
        lexical_rank: Some(1),
        dense_rank: None,
        lexical_part: 1.0 / 61.0,
        dense_part: 0.0,
        total: 1.0 / 61.0,
    }];
    assert!(LuaPolicyEngine::validate_fused_subset(&allowed, &tampered).is_err());
}
