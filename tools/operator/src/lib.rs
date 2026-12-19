//! Private operator library for ingestion, verification, promotion, and offline evaluation.

use depth_index::{
    build_snapshot_index, load_dense_artifact, load_manifest_artifact, open_server_db,
    persist_and_promote_snapshot, write_dense_artifact, write_manifest_artifact, CatalogRegistry,
};
use depth_ingest::{
    build_snapshot_manifest, ingest_html_page, parse_legal_notice, verify_manifest_invariants,
    DEFAULT_MAX_PAGE_BYTES,
};
use depth_lua_host::{bundled_policy_digest, LuaPolicyEngine};
use depth_protocol::{
    is_valid_pg_doc_url, Major, Product, Query, QueryMode, RequestId, Scope, SnapshotId,
    SnapshotState,
};
use depth_retrieval::{execute_hybrid_search, score_bm25, score_dense_exact, DenseEncoder, BM25_B, BM25_K1};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

#[derive(Debug, Deserialize)]
struct QuestionRow {
    id: String,
    split: String,
    major: Option<String>,
    group: String,
    family: String,
    mode: String,
    question: String,
    expected: String,
    source_hints: Vec<String>,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct EvalReport {
    pub policy_digest: String,
    pub retrieval_mode: String,
    pub total_queries: usize,
    pub scored_queries: usize,
    pub wrong_release_hits: usize,
    pub recall_at_5: f64,
    pub recall_at_10: f64,
    pub mrr: f64,
    pub ndcg_at_10: f64,
    pub by_family: BTreeMap<String, usize>,
    pub per_query_outcomes: BTreeMap<String, String>,
    pub per_query_ranks: BTreeMap<String, Vec<String>>,
}

fn load_qrels(path: &Path) -> Result<HashMap<String, HashMap<String, u8>>, String> {
    let text = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
    let mut map: HashMap<String, HashMap<String, u8>> = HashMap::new();
    for (idx, line) in text.lines().enumerate() {
        if idx == 0 || line.trim().is_empty() {
            continue;
        }
        let cols: Vec<&str> = line.split(',').collect();
        if cols.len() < 7 {
            continue;
        }
        let query_id = cols[0].trim().to_string();
        let chunk_id = cols[4].trim().to_string();
        let rel: u8 = cols[6].trim().parse().unwrap_or(0);
        map.entry(query_id).or_default().insert(chunk_id, rel);
    }
    Ok(map)
}

pub fn run_offline_eval(
    registry: &CatalogRegistry,
    questions_path: &Path,
    qrels_path: &Path,
    split_filter: Option<&str>,
) -> Result<EvalReport, String> {
    run_offline_eval_with_encoder(registry, questions_path, qrels_path, split_filter, None)
}

pub fn run_offline_eval_with_encoder(
    registry: &CatalogRegistry,
    questions_path: &Path,
    qrels_path: &Path,
    split_filter: Option<&str>,
    encoder: Option<&dyn DenseEncoder>,
) -> Result<EvalReport, String> {
    let (report, _) =
        run_offline_eval_measured(registry, questions_path, qrels_path, split_filter, encoder)?;
    Ok(report)
}

pub fn run_offline_eval_measured(
    registry: &CatalogRegistry,
    questions_path: &Path,
    qrels_path: &Path,
    split_filter: Option<&str>,
    encoder: Option<&dyn DenseEncoder>,
) -> Result<(EvalReport, Vec<u64>), String> {
    let q_text = std::fs::read_to_string(questions_path).map_err(|e| e.to_string())?;
    let qrels = load_qrels(qrels_path)?;
    let lua_engine = LuaPolicyEngine::new(None).map_err(|e| e.to_string())?;

    let mut total_queries = 0usize;
    let mut scored_queries = 0usize;
    let mut wrong_release_hits = 0usize;
    let mut sum_r5 = 0.0;
    let mut sum_r10 = 0.0;
    let mut sum_mrr = 0.0;
    let mut sum_ndcg = 0.0;
    let mut by_family: BTreeMap<String, usize> = BTreeMap::new();
    let mut per_query_outcomes: BTreeMap<String, String> = BTreeMap::new();
    let mut per_query_ranks: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut latencies_ms: Vec<u64> = Vec::new();

    for line in q_text.lines().filter(|l| !l.trim().is_empty()) {
        let row: QuestionRow = serde_json::from_str(line).map_err(|e| e.to_string())?;
        if let Some(filter) = split_filter {
            if row.split != filter {
                continue;
            }
        }
        total_queries += 1;
        *by_family.entry(row.family.clone()).or_insert(0) += 1;

        let Some(major_str) = row.major.as_deref() else {
            continue;
        };
        let Some(major) = Major::parse(major_str) else {
            continue;
        };
        let Some(snapshot_idx) = registry.latest_for_major(major) else {
            continue;
        };

        let mode = if row.mode == "sqlstate" {
            QueryMode::Sqlstate
        } else {
            QueryMode::Text
        };

        let query = Query {
            scope: Scope {
                product: Product::Postgresql,
                major,
                snapshot: snapshot_idx.scope.snapshot.clone(),
            },
            mode,
            text: row.question.clone(),
            limit: 10,
            trace: true,
        };

        let req_id = RequestId::parse(format!("eval-{}", row.id)).map_err(|e| e.to_string())?;
        let t0 = Instant::now();
        let search_res = execute_hybrid_search(registry, &query, req_id, Some(&lua_engine), encoder);
        let elapsed_ms = t0.elapsed().as_millis() as u64;
        latencies_ms.push(elapsed_ms);

        let res = match search_res {
            Ok(res) => res,
            Err(err) => {
                per_query_outcomes.insert(row.id.clone(), format!("error:{:?}", err.code()));
                per_query_ranks.insert(row.id.clone(), Vec::new());
                continue;
            }
        };

        let outcome_label = format!(
            "{:?}{}",
            res.outcome,
            res.finding
                .as_ref()
                .map(|f| format!(":{:?}", f.value))
                .unwrap_or_default()
        );
        per_query_outcomes.insert(row.id.clone(), outcome_label);

        for hit in &res.hits {
            if !hit.url.contains(&format!("/docs/{}/", major.as_str())) {
                wrong_release_hits += 1;
            }
        }

        let ranked_ids: Vec<String> = res.hits.iter().map(|h| h.chunk_id.to_string()).collect();
        per_query_ranks.insert(row.id.clone(), ranked_ids.clone());

        if mode == QueryMode::Sqlstate {
            continue;
        }
        if let Some(judgments) = qrels.get(&row.id) {
            let relevant_total = judgments.values().filter(|&&g| g >= 2).count();
            if relevant_total == 0 {
                continue;
            }
            scored_queries += 1;

            let rel_at_5 = ranked_ids
                .iter()
                .take(5)
                .filter(|id| judgments.get(*id).copied().unwrap_or(0) >= 2)
                .count();
            let rel_at_10 = ranked_ids
                .iter()
                .take(10)
                .filter(|id| judgments.get(*id).copied().unwrap_or(0) >= 2)
                .count();
            sum_r5 += rel_at_5 as f64 / relevant_total as f64;
            sum_r10 += rel_at_10 as f64 / relevant_total as f64;

            let first_rel_rank = ranked_ids
                .iter()
                .enumerate()
                .find(|(_, id)| judgments.get(*id).copied().unwrap_or(0) >= 2)
                .map(|(i, _)| i + 1);
            if let Some(r) = first_rel_rank {
                sum_mrr += 1.0 / (r as f64);
            }

            let dcg: f64 = ranked_ids
                .iter()
                .take(10)
                .enumerate()
                .map(|(i, id)| {
                    let g = judgments.get(id).copied().unwrap_or(0) as i32;
                    ((2_f64.powi(g)) - 1.0) / ((i as f64 + 2.0).log2())
                })
                .sum();
            let mut ideal_grades: Vec<u8> = judgments.values().copied().collect();
            ideal_grades.sort_by(|a, b| b.cmp(a));
            let idcg: f64 = ideal_grades
                .into_iter()
                .take(10)
                .enumerate()
                .map(|(i, g)| ((2_f64.powi(g as i32)) - 1.0) / ((i as f64 + 2.0).log2()))
                .sum();
            if idcg > 0.0 {
                sum_ndcg += dcg / idcg;
            }
        }
        let _ = (&row.group, &row.expected, &row.source_hints);
    }

    let denom = if scored_queries > 0 {
        scored_queries as f64
    } else {
        1.0
    };

    let report = EvalReport {
        policy_digest: bundled_policy_digest(),
        retrieval_mode: if encoder.is_some() {
            "hybrid_rrf".to_string()
        } else {
            "lexical_bm25".to_string()
        },
        total_queries,
        scored_queries,
        wrong_release_hits,
        recall_at_5: if scored_queries > 0 { sum_r5 / denom } else { 0.0 },
        recall_at_10: if scored_queries > 0 { sum_r10 / denom } else { 0.0 },
        mrr: if scored_queries > 0 { sum_mrr / denom } else { 0.0 },
        ndcg_at_10: if scored_queries > 0 { sum_ndcg / denom } else { 0.0 },
        by_family,
        per_query_outcomes,
        per_query_ranks,
    };
    Ok((report, latencies_ms))
}

pub fn cmd_ingest(args: &[String]) -> Result<(), String> {
    let mut major_str = None;
    let mut snapshot_str = None;
    let mut source_dir = None;
    let mut out_dir = None;
    let mut db_path = None;
    let mut coverage = "English PostgreSQL manual slice".to_string();

    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--major" => { major_str = args.get(i + 1).cloned(); i += 2; }
            "--snapshot" => { snapshot_str = args.get(i + 1).cloned(); i += 2; }
            "--source-dir" => { source_dir = args.get(i + 1).map(PathBuf::from); i += 2; }
            "--out-dir" => { out_dir = args.get(i + 1).map(PathBuf::from); i += 2; }
            "--db" => { db_path = args.get(i + 1).map(PathBuf::from); i += 2; }
            "--coverage" => { if let Some(c) = args.get(i + 1) { coverage = c.clone(); } i += 2; }
            other => return Err(format!("unknown flag '{other}'")),
        }
    }

    let major = Major::parse(major_str.as_deref().ok_or("--major required")?)
        .ok_or("major must be 16 or 17")?;
    let snapshot_id = SnapshotId::parse(snapshot_str.ok_or("--snapshot required")?)
        .map_err(|e| e.to_string())?;
    let src = source_dir.ok_or("--source-dir required")?;
    let out = out_dir.ok_or("--out-dir required")?;

    let legal_bytes = std::fs::read(src.join("legalnotice.html"))
        .map_err(|_| "legalnotice.html missing in source-dir".to_string())?;
    let captured_at = "2026-12-18T00:00:00Z";
    let notice = parse_legal_notice(major, captured_at, &legal_bytes, "operator")
        .map_err(|e| e.to_string())?;

    let mut pages = Vec::new();
    for entry in std::fs::read_dir(&src).map_err(|e| e.to_string())? {
        let path = entry.map_err(|e| e.to_string())?.path();
        if path.extension().and_then(|s| s.to_str()) != Some("html") {
            continue;
        }
        let file_name = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
        if file_name == "legalnotice.html" {
            continue;
        }
        let url = format!("https://www.postgresql.org/docs/{}/{}", major.as_str(), file_name);
        let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
        let parsed = ingest_html_page(major, &snapshot_id, &url, &bytes, DEFAULT_MAX_PAGE_BYTES)
            .map_err(|e| e.to_string())?;
        pages.push(parsed);
    }

    let manifest = build_snapshot_manifest(
        snapshot_id.clone(),
        major,
        captured_at,
        &coverage,
        vec![notice],
        pages,
    )
    .map_err(|e| e.to_string())?;
    verify_manifest_invariants(&manifest).map_err(|e| e.to_string())?;

    let artifact_sha = write_manifest_artifact(&out, &manifest).map_err(|e| e.to_string())?;
    if let Some(db) = db_path {
        let mut conn = open_server_db(&db).map_err(|e| e.to_string())?;
        persist_and_promote_snapshot(
            &mut conn,
            &manifest,
            &artifact_sha,
            "lexical-only",
            "ingest-v1",
            "postgresql-license",
        )
        .map_err(|e| e.to_string())?;
    }

    println!(
        "Ingested snapshot {} ({} sections, {} chunks, {} sqlstates, {} facts, sha={})",
        manifest.snapshot_id,
        manifest.sections.len(),
        manifest.chunks.len(),
        manifest.sqlstates.len(),
        manifest.facts.len(),
        artifact_sha
    );
    Ok(())
}

pub fn cmd_verify(args: &[String]) -> Result<(), String> {
    let path = args
        .windows(2)
        .find(|w| w[0] == "--manifest")
        .map(|w| PathBuf::from(&w[1]))
        .ok_or("--manifest <path> required")?;
    let manifest = load_manifest_artifact(&path).map_err(|e| e.to_string())?;
    let idx = build_snapshot_index(&manifest, SnapshotState::Ready, None).map_err(|e| e.to_string())?;
    println!(
        "Verified snapshot {} (PG {}): {} chunks, {} sqlstates, {} facts",
        idx.scope.snapshot,
        idx.scope.major,
        idx.chunks.len(),
        idx.sqlstates.len(),
        idx.facts.len()
    );
    Ok(())
}

pub fn cmd_eval(args: &[String]) -> Result<(), String> {
    let mut catalog_dir = None;
    let mut questions = None;
    let mut qrels = None;
    let mut split = None;
    let mut model_dir: Option<PathBuf> = None;
    let mut verbose = false;
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--catalog-dir" => { catalog_dir = args.get(i + 1).map(PathBuf::from); i += 2; }
            "--questions" => { questions = args.get(i + 1).map(PathBuf::from); i += 2; }
            "--qrels" => { qrels = args.get(i + 1).map(PathBuf::from); i += 2; }
            "--split" => { split = args.get(i + 1).cloned(); i += 2; }
            "--model-dir" => { model_dir = args.get(i + 1).map(PathBuf::from); i += 2; }
            "--verbose" => { verbose = true; i += 1; }
            other => return Err(format!("unknown flag '{other}'")),
        }
    }
    let dir = catalog_dir.ok_or("--catalog-dir required")?;
    let q_path = questions.ok_or("--questions required")?;
    let r_path = qrels.ok_or("--qrels required")?;

    let mut reg = CatalogRegistry::new();
    for entry in std::fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let p = entry.map_err(|e| e.to_string())?.path();
        if p.file_name().and_then(|n| n.to_str()).map(|n| n.ends_with(".manifest.json")).unwrap_or(false) {
            let m = load_manifest_artifact(&p).map_err(|e| e.to_string())?;
            let dense_path = p.with_file_name(format!("{}.dense.json", m.snapshot_id));
            let dense = if dense_path.exists() {
                Some(load_dense_artifact(&dense_path, m.chunks.len()).map_err(|e| e.to_string())?)
            } else {
                None
            };
            reg.register(build_snapshot_index(&m, SnapshotState::Ready, dense).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
        }
    }

    #[cfg(any(feature = "fastembed-onnx", feature = "fastembed-onnx-dynamic"))]
    let owned_encoder = if let Some(dir) = model_dir.as_deref() {
        Some(
            depth_retrieval::fastembed_cpu::FastEmbedBgeSmall::new(dir)
                .map_err(|e| format!("failed to load model dir {}: {e}", dir.display()))?,
        )
    } else {
        None
    };
    #[cfg(any(feature = "fastembed-onnx", feature = "fastembed-onnx-dynamic"))]
    let enc_ref: Option<&dyn DenseEncoder> = owned_encoder.as_ref().map(|e| e as &dyn DenseEncoder);
    #[cfg(not(any(feature = "fastembed-onnx", feature = "fastembed-onnx-dynamic")))]
    let enc_ref: Option<&dyn DenseEncoder> = {
        let _ = model_dir;
        None
    };

    let (report, mut latencies_ms) =
        run_offline_eval_measured(&reg, &q_path, &r_path, split.as_deref(), enc_ref)?;
    if verbose {
        let q_text = std::fs::read_to_string(&q_path).map_err(|e| e.to_string())?;
        for line in q_text.lines().filter(|l| !l.trim().is_empty()) {
            let row: QuestionRow = serde_json::from_str(line).map_err(|e| e.to_string())?;
            let (Some(maj_s), true) = (row.major.as_deref(), row.mode == "text") else {
                continue;
            };
            let Some(maj) = Major::parse(maj_s) else { continue };
            let Some(idx) = reg.latest_for_major(maj) else { continue };
            let bm25_top = score_bm25(&idx, &row.question, BM25_K1, BM25_B)
                .ok()
                .and_then(|v| v.first().map(|x| x.1))
                .unwrap_or(0.0);
            let dense_top = enc_ref
                .and_then(|e| e.encode_query(&row.question).ok())
                .and_then(|mut qv| {
                    depth_retrieval::l2_normalize(&mut qv).ok()?;
                    score_dense_exact(&idx, &qv).ok()
                })
                .and_then(|v| v.first().map(|x| x.1))
                .unwrap_or(0.0);
            eprintln!(
                "PROBE {} [{}] bm25_top={:.4} dense_top={:.4} :: {}",
                row.id, row.expected, bm25_top, dense_top, row.question
            );
        }
    }
    println!("{}", serde_json::to_string_pretty(&report).map_err(|e| e.to_string())?);
    if !latencies_ms.is_empty() {
        latencies_ms.sort_unstable();
        let p50 = latencies_ms[((latencies_ms.len() - 1) * 50) / 100];
        let p95 = latencies_ms[((latencies_ms.len() - 1) * 95) / 100];
        eprintln!(
            "Eval timings ({} mode, n={}): p50={}ms, p95={}ms, wrong_release_hits={}",
            report.retrieval_mode,
            latencies_ms.len(),
            p50,
            p95,
            report.wrong_release_hits
        );
    }
    Ok(())
}

pub fn cmd_fetch(args: &[String]) -> Result<(), String> {
    let mut major_str = None;
    let mut out_dir = None;
    let mut extra_pages: Option<Vec<String>> = None;

    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--major" => { major_str = args.get(i + 1).cloned(); i += 2; }
            "--out-dir" => { out_dir = args.get(i + 1).map(PathBuf::from); i += 2; }
            "--pages" => {
                if let Some(p) = args.get(i + 1) {
                    extra_pages = Some(p.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect());
                }
                i += 2;
            }
            other => return Err(format!("unknown flag '{other}'")),
        }
    }

    let major = Major::parse(major_str.as_deref().ok_or("--major required")?)
        .ok_or("major must be 16 or 17")?;
    let out = out_dir.ok_or("--out-dir required")?;
    std::fs::create_dir_all(&out).map_err(|e| e.to_string())?;

    let mut pages = vec![
        "legalnotice.html".to_string(),
        "sql-merge.html".to_string(),
        "errcodes-appendix.html".to_string(),
        "runtime-config-connection.html".to_string(),
        "dml-returning.html".to_string(),
        "sql-insert.html".to_string(),
        "sql-update.html".to_string(),
        "sql-delete.html".to_string(),
        "functions-info.html".to_string(),
        format!("release-{}.html", major.as_str()),
    ];
    if let Some(custom) = extra_pages {
        pages = custom;
    }

    let redirect_policy = reqwest::redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() > 3 {
            return attempt.error("too many redirects");
        }
        if is_valid_pg_doc_url(attempt.url().as_str(), Some(major)) {
            attempt.follow()
        } else {
            attempt.error("redirect escaped allowlisted PostgreSQL release origin")
        }
    });

    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(redirect_policy)
        .user_agent("DEPTH-Corpus-Ingestor/0.1")
        .build()
        .map_err(|e| e.to_string())?;

    for page in &pages {
        let url = format!("https://www.postgresql.org/docs/{}/{}", major.as_str(), page);
        if !is_valid_pg_doc_url(&url, Some(major)) {
            return Err(format!("disallowed manual page '{page}'"));
        }
        let resp = client.get(&url).send().map_err(|e| format!("{url}: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("{url}: HTTP {}", resp.status()));
        }
        let mut buf = Vec::new();
        resp.take((DEFAULT_MAX_PAGE_BYTES + 1) as u64)
            .read_to_end(&mut buf)
            .map_err(|e| e.to_string())?;
        if buf.len() > DEFAULT_MAX_PAGE_BYTES {
            return Err(format!("{url}: exceeded {DEFAULT_MAX_PAGE_BYTES} byte limit"));
        }
        std::fs::write(out.join(page), &buf).map_err(|e| e.to_string())?;
        println!("Fetched {url} ({} bytes)", buf.len());
    }
    Ok(())
}

#[cfg(any(feature = "fastembed-onnx", feature = "fastembed-onnx-dynamic"))]
pub fn cmd_build_dense(args: &[String]) -> Result<(), String> {
    let manifest_path = args
        .windows(2)
        .find(|w| w[0] == "--manifest")
        .map(|w| PathBuf::from(&w[1]))
        .ok_or("--manifest <path> required")?;
    let model_dir = args
        .windows(2)
        .find(|w| w[0] == "--model-dir")
        .map(|w| PathBuf::from(&w[1]))
        .unwrap_or_else(|| PathBuf::from("var/models"));
    let manifest = load_manifest_artifact(&manifest_path).map_err(|e| e.to_string())?;
    let encoder = depth_retrieval::fastembed_cpu::FastEmbedBgeSmall::new(&model_dir)
        .map_err(|e| e.to_string())?;
    let dense = depth_retrieval::build_dense_matrix_for_manifest(&manifest, &encoder)
        .map_err(|e| e.to_string())?;
    let out_dir = manifest_path.parent().unwrap_or_else(|| Path::new("."));
    let sha = write_dense_artifact(out_dir, &manifest.snapshot_id, &dense)
        .map_err(|e| e.to_string())?;
    println!(
        "Built dense matrix for {} ({}x{}, sha={})",
        manifest.snapshot_id,
        manifest.chunks.len(),
        dense.dim,
        sha
    );
    Ok(())
}

#[cfg(not(any(feature = "fastembed-onnx", feature = "fastembed-onnx-dynamic")))]
pub fn cmd_build_dense(_args: &[String]) -> Result<(), String> {
    let _ = (load_dense_artifact, write_dense_artifact);
    Err("Rebuild depth-operator with --features fastembed-onnx or fastembed-onnx-dynamic to encode dense vectors.".to_string())
}
