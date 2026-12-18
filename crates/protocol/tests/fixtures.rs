use depth_protocol::{
    is_valid_pg_doc_url, Answer, Catalog, ErrorResponse, Major, Query, Results,
};
use serde_json::Value;
use std::path::PathBuf;

fn examples_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("contracts")
        .join("examples")
}

fn load_str(name: &str) -> String {
    std::fs::read_to_string(examples_dir().join(format!("{name}.json")))
        .expect("fixture file should exist")
}

#[test]
fn positive_fixtures_round_trip_and_validate() {
    let catalog: Catalog = serde_json::from_str(&load_str("catalog")).unwrap();
    catalog.validate().unwrap();
    assert_eq!(catalog.entries.len(), 2);

    let err: ErrorResponse = serde_json::from_str(&load_str("error_lookup")).unwrap_or_else(|_| {
        serde_json::from_str(&load_str("retired")).unwrap()
    });
    err.validate().unwrap();

    let retired: ErrorResponse = serde_json::from_str(&load_str("retired")).unwrap();
    retired.validate().unwrap();

    let err_q: Query = serde_json::from_str(&load_str("error_lookup")).unwrap();
    err_q.validate().unwrap();

    let abstain: Answer = serde_json::from_str(&load_str("abstain")).unwrap();
    abstain.validate().unwrap();

    for v in ["16", "17"] {
        let q_raw = load_str(&format!("query{v}"));
        let q: Query = serde_json::from_str(&q_raw).unwrap();
        q.validate().unwrap();
        let q_round: Query =
            serde_json::from_str(&serde_json::to_string(&q).unwrap()).unwrap();
        assert_eq!(q, q_round);

        let r_raw = load_str(&format!("results{v}"));
        let r: Results = serde_json::from_str(&r_raw).unwrap();
        r.validate().unwrap();
        for hit in &r.hits {
            hit.validate_against_canonical_chunk(hit.excerpt.as_bytes())
                .unwrap();
        }
        let r_round: Results =
            serde_json::from_str(&serde_json::to_string(&r).unwrap()).unwrap();
        assert_eq!(r, r_round);

        let a_raw = load_str(&format!("answer{v}"));
        let a: Answer = serde_json::from_str(&a_raw).unwrap();
        a.validate().unwrap();
        let a_round: Answer =
            serde_json::from_str(&serde_json::to_string(&a).unwrap()).unwrap();
        assert_eq!(a, a_round);
    }
}

#[test]
fn rejects_invalid_scopes_unknown_fields_and_bad_queries() {
    let base: Value = serde_json::from_str(&load_str("query16")).unwrap();

    for bad_major in ["15", "18", "latest", ""] {
        let mut v = base.clone();
        v["scope"]["major"] = Value::String(bad_major.to_string());
        assert!(serde_json::from_value::<Query>(v).is_err());
    }

    let mut bad_product = base.clone();
    bad_product["scope"]["product"] = Value::String("mysql".to_string());
    assert!(serde_json::from_value::<Query>(bad_product).is_err());

    let mut extra_field = serde_json::from_str::<Value>(&load_str("error_lookup")).unwrap();
    extra_field["notes"] = Value::String("do not send".to_string());
    assert!(serde_json::from_value::<Query>(extra_field).is_err());

    let mut bad_sqlstate = serde_json::from_str::<Value>(&load_str("error_lookup")).unwrap();
    bad_sqlstate["text"] = Value::String("23505 private log".to_string());
    let parsed: Query = serde_json::from_value(bad_sqlstate).unwrap();
    assert!(parsed.validate().is_err());

    let mut bad_limit = serde_json::from_str::<Value>(&load_str("error_lookup")).unwrap();
    bad_limit["limit"] = Value::from(11);
    let parsed: Query = serde_json::from_value(bad_limit).unwrap();
    assert!(parsed.validate().is_err());

    let mut blank_query = base;
    blank_query["text"] = Value::String("   \t\n  ".to_string());
    let parsed: Query = serde_json::from_value(blank_query).unwrap();
    assert!(parsed.validate().is_err());
}

#[test]
fn rejects_cross_version_urls_and_broken_citations() {
    let mut a16: Answer = serde_json::from_str(&load_str("answer16")).unwrap();
    let a17: Answer = serde_json::from_str(&load_str("answer17")).unwrap();
    a16.results.hits[0].url = a17.results.hits[0].url.clone();
    assert!(a16.validate().is_err());

    let mut a17_bad_ref = a17.clone();
    a17_bad_ref.claims[0].evidence = vec![depth_protocol::ChunkId::parse("absent").unwrap()];
    assert!(a17_bad_ref.validate().is_err());

    let mut abstain_val: Value = serde_json::from_str(&load_str("abstain")).unwrap();
    let a16_val: Value = serde_json::from_str(&load_str("answer16")).unwrap();
    abstain_val["claims"] = a16_val["claims"].clone();
    let parsed: Answer = serde_json::from_value(abstain_val).unwrap();
    assert!(parsed.validate().is_err());

    assert!(!is_valid_pg_doc_url(
        "https://user@www.postgresql.org/docs/16/sql-merge.html",
        Some(Major::V16)
    ));
    assert!(!is_valid_pg_doc_url(
        "https://www.postgresql.org:8443/docs/16/sql-merge.html",
        Some(Major::V16)
    ));
    assert!(!is_valid_pg_doc_url(
        "https://www.postgresql.org/docs/16/../17/sql-merge.html",
        Some(Major::V16)
    ));
}
