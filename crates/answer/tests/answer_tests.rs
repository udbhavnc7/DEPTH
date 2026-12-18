use depth_answer::{explain_results, AnswerError, DisabledProvider, ExplanationProvider, PromptPayload};
use depth_protocol::{
    sha256_hex, AnswerStatus, ChunkId, Hit, Major, Product, Query, QueryMode, RequestId,
    ResultOutcome, Results, RetrievalMethod, Scope, Sha256Hex, SnapshotId, Timing,
};

struct MockProvider(String);
impl ExplanationProvider for MockProvider {
    fn model_revision(&self) -> &str { "mock-v1" }
    fn generate_json(&self, _: &str, _: &PromptPayload) -> Result<String, AnswerError> {
        Ok(self.0.clone())
    }
}

struct TimeoutProvider;
impl ExplanationProvider for TimeoutProvider {
    fn model_revision(&self) -> &str { "timeout-v1" }
    fn generate_json(&self, _: &str, _: &PromptPayload) -> Result<String, AnswerError> {
        Err(AnswerError::ProviderUnavailable("timeout".to_string()))
    }
}

fn sample_query(text: &str) -> Query {
    Query {
        scope: Scope {
            product: Product::Postgresql,
            major: Major::V16,
            snapshot: SnapshotId::parse("pg16-test").unwrap(),
        },
        mode: QueryMode::Text,
        text: text.to_string(),
        limit: 5,
        trace: false,
    }
}

fn sample_results(outcome: ResultOutcome) -> Results {
    let excerpt = "There is no RETURNING clause with MERGE.";
    let sha = sha256_hex(excerpt.as_bytes());
    Results {
        request_id: RequestId::parse("req-1").unwrap(),
        scope: Scope {
            product: Product::Postgresql,
            major: Major::V16,
            snapshot: SnapshotId::parse("pg16-test").unwrap(),
        },
        captured_at: "2026-12-18T00:00:00Z".to_string(),
        method: RetrievalMethod::Lexical,
        outcome,
        warning: None,
        hits: vec![Hit {
            chunk_id: ChunkId::parse("c16-merge").unwrap(),
            rank: 1,
            heading: "MERGE".to_string(),
            url: "https://www.postgresql.org/docs/16/sql-merge.html".to_string(),
            excerpt: excerpt.to_string(),
            start_byte: 0,
            end_byte: excerpt.len(),
            chunk_sha256: Sha256Hex::parse(sha).unwrap(),
            trace: None,
        }],
        finding: None,
        timing: Timing {
            lexical_ms: Some(2),
            dense_ms: None,
            fusion_ms: 0,
            retrieval_ms: 3,
            generation_ms: None,
        },
    }
}

#[test]
fn valid_cited_answer_passes_and_invalid_reference_discards_all_claims() {
    let q = sample_query("Can MERGE use RETURNING?");
    let r = sample_results(ResultOutcome::Matches);

    let good = MockProvider(r#"{"claims":[{"text":"PostgreSQL 16 excludes RETURNING from MERGE.","evidence":["c16-merge"]}]}"#.to_string());
    let ans = explain_results(&q, r.clone(), &good, None).unwrap();
    assert_eq!(ans.status, AnswerStatus::Grounded);
    assert_eq!(ans.claims.len(), 1);

    // One valid claim + one invented citation -> reject ENTIRE explanation while keeping hits (AT-F09/CITATION_ENGINE)
    let partial_bad = MockProvider(r#"{"claims":[{"text":"Valid.","evidence":["c16-merge"]},{"text":"Fabricated.","evidence":["c17-missing"]}]}"#.to_string());
    let discarded = explain_results(&q, r.clone(), &partial_bad, None).unwrap();
    assert_eq!(discarded.status, AnswerStatus::Abstained);
    assert!(discarded.claims.is_empty());
    assert_eq!(discarded.results.hits.len(), 1);

    // Code-fenced invalid JSON rejected cleanly
    let fenced = MockProvider("```json\n{\"claims\":[{\"text\":\"x\",\"evidence\":[\"c16-merge\"]}]}\n```".to_string());
    let rejected = explain_results(&q, r.clone(), &fenced, None).unwrap();
    assert_eq!(rejected.status, AnswerStatus::Abstained);
    assert!(rejected.claims.is_empty());
}

#[test]
fn provider_timeout_and_disabled_preserve_passages_and_private_server_abstains() {
    let q = sample_query("Can MERGE use RETURNING?");
    let r = sample_results(ResultOutcome::Matches);

    let unavailable = explain_results(&q, r.clone(), &TimeoutProvider, None).unwrap();
    assert_eq!(unavailable.status, AnswerStatus::Unavailable);
    assert!(unavailable.claims.is_empty());
    assert_eq!(unavailable.results.hits.len(), 1);

    let disabled = explain_results(&q, r.clone(), &DisabledProvider, None).unwrap();
    assert_eq!(disabled.status, AnswerStatus::Unavailable);
    assert_eq!(disabled.results.hits.len(), 1);

    // AT-F11: local server runtime request abstains even with a willing model
    let q_local = sample_query("What is the actual max_connections on my server?");
    let good = MockProvider(r#"{"claims":[{"text":"It is 100.","evidence":["c16-merge"]}]}"#.to_string());
    let abstained = explain_results(&q_local, r, &good, None).unwrap();
    assert_eq!(abstained.status, AnswerStatus::Abstained);
    assert!(abstained.claims.is_empty());
}
