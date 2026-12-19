//! Scope-bound hybrid retrieval (Lua BM25 + exact float32 dense scan + Lua RRF),
//! direct SQLSTATE lookup, conflict detection, and post-ranking revalidation.

use depth_index::{
    contextual_chunk_heading, tokenize, CatalogRegistry, DenseMatrix, SnapshotIndex,
};
use depth_ingest::{IngestedChunk, SnapshotManifest};
use depth_lua_host::{LuaPolicyEngine, PostingInput};
use depth_protocol::{
    sha256_hex, ErrorCode, Finding, Hit, Major, Query, QueryMode, RequestId, ResultOutcome,
    ResultWarning, Results, RetrievalMethod, SnapshotState, Trace,
};
use std::cmp::Ordering;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::Arc;
use std::time::Instant;
use thiserror::Error;

pub const BM25_K1: f64 = 1.2;
pub const BM25_B: f64 = 0.75;
pub const RRF_K: u32 = 60;
pub const CANDIDATE_DEPTH: usize = 50;

#[derive(Debug, Error)]
pub enum RetrievalError {
    #[error("invalid query: {0}")]
    InvalidInput(String),
    #[error("query text conflicts with selected release")]
    ScopeConflict,
    #[error("requested release or snapshot is unknown")]
    UnknownRelease,
    #[error("requested snapshot is retired")]
    SnapshotRetired,
    #[error("internal retrieval integrity error: {0}")]
    Internal(String),
}

impl RetrievalError {
    pub fn code(&self) -> ErrorCode {
        match self {
            RetrievalError::InvalidInput(_) => ErrorCode::InvalidInput,
            RetrievalError::ScopeConflict => ErrorCode::ScopeConflict,
            RetrievalError::UnknownRelease => ErrorCode::UnknownRelease,
            RetrievalError::SnapshotRetired => ErrorCode::SnapshotRetired,
            RetrievalError::Internal(_) => ErrorCode::Internal,
        }
    }
}

/// Pinned dense embedding interface implemented on server CPU (`BGE-small-en-v1.5` via FastEmbed or test doubles).
pub trait DenseEncoder: Send + Sync {
    fn model_revision(&self) -> &str;
    fn tokenizer_revision(&self) -> &str;
    fn dim(&self) -> usize;
    fn encode_passage(&self, heading: &str, body: &str) -> Result<Vec<f32>, RetrievalError>;
    fn encode_query(&self, query: &str) -> Result<Vec<f32>, RetrievalError>;
}

/// L2-normalizes a float32 vector in place, rejecting zero or non-finite vectors (`VECTOR_SEARCH.md`).
pub fn l2_normalize(vec: &mut [f32]) -> Result<(), RetrievalError> {
    if vec.is_empty() {
        return Err(RetrievalError::Internal("empty vector".to_string()));
    }
    let mut sum_sq = 0.0_f64;
    for &v in vec.iter() {
        if !v.is_finite() {
            return Err(RetrievalError::Internal("non-finite vector component".to_string()));
        }
        sum_sq += f64::from(v) * f64::from(v);
    }
    if sum_sq <= 0.0 || !sum_sq.is_finite() {
        return Err(RetrievalError::Internal("zero norm vector rejected".to_string()));
    }
    let inv = (1.0 / sum_sq.sqrt()) as f32;
    for v in vec.iter_mut() {
        *v *= inv;
    }
    Ok(())
}

/// Builds a row-aligned float32 `DenseMatrix` over a snapshot's chunks.
pub fn build_dense_matrix(
    chunks: &[IngestedChunk],
    encoder: &dyn DenseEncoder,
) -> Result<DenseMatrix, RetrievalError> {
    encode_chunks_dense(chunks, None, encoder)
}

/// Builds a row-aligned float32 `DenseMatrix` with parent section headings from a manifest.
pub fn build_dense_matrix_for_manifest(
    manifest: &SnapshotManifest,
    encoder: &dyn DenseEncoder,
) -> Result<DenseMatrix, RetrievalError> {
    let sections: HashMap<&str, &str> = manifest
        .sections
        .iter()
        .map(|s| (s.id.as_str(), s.heading.as_str()))
        .collect();
    encode_chunks_dense(&manifest.chunks, Some(&sections), encoder)
}

fn encode_chunks_dense(
    chunks: &[IngestedChunk],
    sections: Option<&HashMap<&str, &str>>,
    encoder: &dyn DenseEncoder,
) -> Result<DenseMatrix, RetrievalError> {
    let dim = encoder.dim();
    if dim == 0 {
        return Err(RetrievalError::Internal("encoder dim must be > 0".to_string()));
    }
    let mut data = Vec::with_capacity(chunks.len() * dim);
    let mut raw_bytes = Vec::with_capacity(chunks.len() * dim * 4);
    for chunk in chunks {
        let heading = match sections {
            Some(sec_map) => contextual_chunk_heading(
                sec_map.get(chunk.section_id.as_str()).copied(),
                &chunk.heading,
            ),
            None => chunk.heading.clone(),
        };
        let mut vec = encoder.encode_passage(&heading, &chunk.body)?;
        if vec.len() != dim {
            return Err(RetrievalError::Internal("passage vector dimension mismatch".to_string()));
        }
        l2_normalize(&mut vec)?;
        for f in &vec {
            raw_bytes.extend_from_slice(&f.to_le_bytes());
        }
        data.extend(vec);
    }
    Ok(DenseMatrix {
        model_revision: encoder.model_revision().to_string(),
        tokenizer_revision: encoder.tokenizer_revision().to_string(),
        dim,
        data,
        digest_sha256: sha256_hex(&raw_bytes),
    })
}

/// Detects explicit PostgreSQL major version mentions in query text.
/// Avoids false positives on units like `16 MB` or `17 ms`.
pub fn detect_explicit_release_mentions(text: &str) -> (bool, bool) {
    let lower = text.to_ascii_lowercase();
    let tokens: Vec<&str> = lower
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '.')
        .filter(|s| !s.is_empty())
        .collect();

    let mut has_16 = false;
    let mut has_17 = false;

    for (idx, tok) in tokens.iter().enumerate() {
        let base_num = tok.split('.').next().unwrap_or(tok);
        let is_16 = base_num == "16" || *tok == "v16" || *tok == "pg16";
        let is_17 = base_num == "17" || *tok == "v17" || *tok == "pg17";
        if !is_16 && !is_17 {
            continue;
        }
        let prev = idx.checked_sub(1).and_then(|i| tokens.get(i)).copied().unwrap_or("");
        let next = tokens.get(idx + 1).copied().unwrap_or("");
        let is_unit = matches!(
            next,
            "b" | "kb" | "mb" | "gb" | "tb" | "ms" | "s" | "sec" | "seconds" | "rows" | "bytes" | "bit" | "bits"
        );
        let has_pg_context = matches!(
            prev,
            "pg" | "postgres" | "postgresql" | "version" | "release" | "v" | "in" | "on" | "for" | "with" | "from" | "to"
        ) || *tok == "v16"
            || *tok == "v17"
            || *tok == "pg16"
            || *tok == "pg17"
            || tok.contains('.');

        if !is_unit && (has_pg_context || tokens.len() <= 6) {
            if is_16 {
                has_16 = true;
            }
            if is_17 {
                has_17 = true;
            }
        }
    }
    (has_16, has_17)
}

/// Checks if a query asks for private/runtime server state that documentation alone cannot reveal (F11).
pub fn is_local_runtime_question(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.contains("my server")
        || lower.contains("my database")
        || lower.contains("my production")
        || lower.contains("on my host")
        || lower.contains("actual value on my")
        || lower.contains("current connection limit on my")
        || lower.contains("which record my app")
}

/// Pure Rust BM25 reference implementation matching `engine/BM25.md`.
fn is_query_filler(term: &str) -> bool {
    matches!(
        term,
        "a" | "an"
            | "are"
            | "be"
            | "can"
            | "could"
            | "did"
            | "do"
            | "does"
            | "how"
            | "i"
            | "is"
            | "it"
            | "may"
            | "might"
            | "my"
            | "should"
            | "that"
            | "the"
            | "this"
            | "use"
            | "used"
            | "using"
            | "was"
            | "we"
            | "were"
            | "what"
            | "when"
            | "where"
            | "which"
            | "who"
            | "why"
            | "would"
            | "you"
    )
}

fn bm25_query_terms(query_text: &str) -> BTreeSet<String> {
    let raw: BTreeSet<String> = tokenize(query_text).into_iter().collect();
    let filtered: BTreeSet<String> = raw
        .iter()
        .filter(|t| !is_query_filler(t.as_str()))
        .cloned()
        .collect();
    if filtered.is_empty() {
        raw
    } else {
        filtered
    }
}

pub fn score_bm25(
    index: &SnapshotIndex,
    query_text: &str,
    k1: f64,
    b: f64,
) -> Result<Vec<(usize, f64)>, RetrievalError> {
    if index.chunks.is_empty() {
        return Ok(Vec::new());
    }
    if !index.mean_doc_length.is_finite() || index.mean_doc_length <= 0.0 {
        return Err(RetrievalError::Internal(
            "zero mean document length in non-empty index".to_string(),
        ));
    }

    let unique_terms = bm25_query_terms(query_text);
    if unique_terms.is_empty() {
        return Ok(Vec::new());
    }

    let n = index.chunks.len() as f64;
    let mut scores: HashMap<usize, f64> = HashMap::new();
    let mut matched_idf: HashMap<usize, f64> = HashMap::new();
    let mut total_idf = 0.0_f64;

    for term in unique_terms {
        let Some(postings) = index.postings.get(&term) else {
            total_idf += absent_term_idf(n);
            continue;
        };
        let df = postings.len() as f64;
        if df <= 0.0 || df > n {
            return Err(RetrievalError::Internal("invalid df count".to_string()));
        }
        let idf = (1.0 + (n - df + 0.5) / (df + 0.5)).ln();
        if !idf.is_finite() || idf < 0.0 {
            return Err(RetrievalError::Internal("non-finite idf".to_string()));
        }
        total_idf += idf;

        for posting in postings {
            let doc_len = *index.doc_lengths.get(posting.doc_ord).ok_or_else(|| {
                RetrievalError::Internal("posting ordinal out of range".to_string())
            })?;
            if posting.tf == 0 || posting.tf > doc_len {
                return Err(RetrievalError::Internal(
                    "posting term frequency out of valid document bounds".to_string(),
                ));
            }
            let tf = f64::from(posting.tf);
            let norm = k1 * (1.0 - b + b * (f64::from(doc_len) / index.mean_doc_length));
            let contrib = idf * tf * (k1 + 1.0) / (tf + norm);
            if !contrib.is_finite() || contrib < 0.0 {
                return Err(RetrievalError::Internal("non-finite BM25 contribution".to_string()));
            }
            *scores.entry(posting.doc_ord).or_insert(0.0) += contrib;
            *matched_idf.entry(posting.doc_ord).or_insert(0.0) += idf;
        }
    }

    apply_idf_coverage(&mut scores, &matched_idf, total_idf);

    sort_ranked_scores(index, scores)
}

/// Executes self-built BM25 using the sandboxed Lua 5.4 `bm25.lua` policy module (`T08`).
pub fn score_bm25_lua(
    index: &SnapshotIndex,
    query_text: &str,
    lua_engine: &LuaPolicyEngine,
    k1: f64,
    b: f64,
) -> Result<Vec<(usize, f64)>, RetrievalError> {
    if index.chunks.is_empty() {
        return Ok(Vec::new());
    }
    let unique_terms = bm25_query_terms(query_text);
    if unique_terms.is_empty() {
        return Ok(Vec::new());
    }

    let n = index.chunks.len() as f64;
    let mut owned_batches: Vec<(Vec<PostingInput>, usize, f64)> = Vec::new();
    let mut total_idf = 0.0_f64;
    for term in unique_terms {
        if let Some(postings) = index.postings.get(&term) {
            let inputs: Vec<PostingInput> = postings
                .iter()
                .map(|p| PostingInput {
                    doc_ord: p.doc_ord,
                    tf: p.tf,
                })
                .collect();
            let df = inputs.len();
            let idf = (1.0 + (n - df as f64 + 0.5) / (df as f64 + 0.5)).ln();
            total_idf += idf;
            owned_batches.push((inputs, df, idf));
        } else {
            total_idf += absent_term_idf(n);
        }
    }

    if owned_batches.is_empty() {
        return Ok(Vec::new());
    }

    let refs: Vec<(&[PostingInput], usize)> = owned_batches
        .iter()
        .map(|(v, df, _)| (v.as_slice(), *df))
        .collect();

    let mut scores = lua_engine
        .accumulate_bm25(
            &refs,
            index.chunks.len(),
            &index.doc_lengths,
            index.mean_doc_length,
            k1,
            b,
        )
        .map_err(|e| RetrievalError::Internal(e.to_string()))?;

    let mut matched_idf: HashMap<usize, f64> = HashMap::new();
    for (inputs, _, idf) in &owned_batches {
        for p in inputs {
            *matched_idf.entry(p.doc_ord).or_insert(0.0) += *idf;
        }
    }
    apply_idf_coverage(&mut scores, &matched_idf, total_idf);

    sort_ranked_scores(index, scores)
}

fn absent_term_idf(n: f64) -> f64 {
    (1.0 + (n + 0.5) / 0.5).ln()
}

fn apply_idf_coverage(
    scores: &mut HashMap<usize, f64>,
    matched_idf: &HashMap<usize, f64>,
    total_idf: f64,
) {
    if total_idf <= 0.0 {
        return;
    }
    for (doc_ord, score) in scores {
        let coverage = matched_idf.get(doc_ord).copied().unwrap_or(0.0) / total_idf;
        *score *= coverage * coverage;
    }
}

fn sort_ranked_scores(
    index: &SnapshotIndex,
    scores: HashMap<usize, f64>,
) -> Result<Vec<(usize, f64)>, RetrievalError> {
    let mut ranked: Vec<(usize, f64)> = scores.into_iter().filter(|&(_, s)| s > 0.0).collect();
    ranked.sort_by(|(ord_a, score_a), (ord_b, score_b)| {
        score_b
            .partial_cmp(score_a)
            .unwrap_or(Ordering::Equal)
            .then_with(|| {
                let id_a = index.chunks[*ord_a].chunk_id.as_str();
                let id_b = index.chunks[*ord_b].chunk_id.as_str();
                id_a.cmp(id_b)
            })
    });
    Ok(ranked)
}

/// Computes exact dot-product cosine ranking over an immutable `SnapshotIndex`'s dense matrix.
pub fn score_dense_exact(
    index: &SnapshotIndex,
    query_vec: &[f32],
) -> Result<Vec<(usize, f64)>, RetrievalError> {
    let Some(ref dense) = index.dense else {
        return Ok(Vec::new());
    };
    if query_vec.len() != dense.dim {
        return Err(RetrievalError::Internal(
            "query embedding dimension mismatch".to_string(),
        ));
    }
    let mut norm_sq = 0.0_f64;
    for &v in query_vec {
        if !v.is_finite() {
            return Err(RetrievalError::Internal(
                "non-finite query vector entry".to_string(),
            ));
        }
        norm_sq += f64::from(v) * f64::from(v);
    }
    if norm_sq <= 0.0 {
        return Err(RetrievalError::Internal("zero query vector".to_string()));
    }

    let mut scored = Vec::with_capacity(index.chunks.len());
    for (ord, chunk_row) in dense.data.chunks_exact(dense.dim).enumerate() {
        let mut dot = 0.0_f64;
        for (a, b) in query_vec.iter().zip(chunk_row.iter()) {
            dot += f64::from(*a) * f64::from(*b);
        }
        if !dot.is_finite() {
            return Err(RetrievalError::Internal("non-finite dot product".to_string()));
        }
        scored.push((ord, dot));
    }
    scored.sort_by(|(ord_a, score_a), (ord_b, score_b)| {
        score_b
            .partial_cmp(score_a)
            .unwrap_or(Ordering::Equal)
            .then_with(|| {
                let id_a = index.chunks[*ord_a].chunk_id.as_str();
                let id_b = index.chunks[*ord_b].chunk_id.as_str();
                id_a.cmp(id_b)
            })
    });
    Ok(scored)
}

pub fn execute_search(
    registry: &CatalogRegistry,
    query: &Query,
    request_id: RequestId,
) -> Result<Results, RetrievalError> {
    let lua = LuaPolicyEngine::new(None).map_err(|e| RetrievalError::Internal(e.to_string()))?;
    execute_hybrid_search(registry, query, request_id, Some(&lua), None)
}

/// Executes full scoped retrieval with Lua BM25, optional exact dense search, Lua RRF fusion, and Rust validation.
pub fn execute_hybrid_search(
    registry: &CatalogRegistry,
    query: &Query,
    request_id: RequestId,
    lua_engine: Option<&LuaPolicyEngine>,
    encoder: Option<&dyn DenseEncoder>,
) -> Result<Results, RetrievalError> {
    query
        .validate()
        .map_err(|e| RetrievalError::InvalidInput(e.to_string()))?;

    let snapshot: Arc<SnapshotIndex> = registry
        .get(&query.scope.snapshot)
        .ok_or(RetrievalError::UnknownRelease)?;

    if snapshot.scope.product != query.scope.product || snapshot.scope.major != query.scope.major {
        return Err(RetrievalError::UnknownRelease);
    }
    if snapshot.state == SnapshotState::Retired {
        return Err(RetrievalError::SnapshotRetired);
    }

    if query.mode == QueryMode::Text {
        let (has_16, has_17) = detect_explicit_release_mentions(&query.text);
        let conflict = match query.scope.major {
            Major::V16 => has_17,
            Major::V17 => has_16,
        };
        if conflict {
            return Err(RetrievalError::ScopeConflict);
        }
    }

    let stale_warning = if snapshot.state == SnapshotState::Stale {
        Some(ResultWarning::Stale)
    } else {
        None
    };

    let t_start = Instant::now();
    let limit = usize::from(query.limit);

    // Direct SQLSTATE lookup
    if query.mode == QueryMode::Sqlstate {
        let lex_start = Instant::now();
        let code = query.text.as_str();
        let mut hits = Vec::new();
        let mut finding = None;
        let outcome = if let Some(row) = snapshot.sqlstates.get(code) {
            let (_ord, chunk) = snapshot.chunk_by_id(&row.chunk_id).ok_or_else(|| {
                RetrievalError::Internal("sqlstate row references missing chunk".to_string())
            })?;
            let bytes = chunk.body.as_bytes();
            let hit = Hit {
                chunk_id: chunk.chunk_id.clone(),
                rank: 1,
                heading: chunk.heading.clone(),
                url: chunk.url.clone(),
                excerpt: chunk.body.clone(),
                start_byte: 0,
                end_byte: bytes.len(),
                chunk_sha256: depth_protocol::Sha256Hex::parse(sha256_hex(bytes))
                    .map_err(|e| RetrievalError::Internal(e.to_string()))?,
                trace: None,
            };
            hit.validate_against_canonical_chunk(bytes)
                .map_err(|e| RetrievalError::Internal(e.to_string()))?;
            hits.push(hit);
            finding = Some(Finding {
                predicate: format!("sqlstate.{code}"),
                value: depth_protocol::FindingValue::Defined,
                label: format!("{code} · {}", row.condition),
                evidence: vec![chunk.chunk_id.clone()],
            });
            ResultOutcome::Matches
        } else {
            ResultOutcome::Insufficient
        };
        let elapsed_ms = lex_start.elapsed().as_millis() as u64;
        let results = Results {
            request_id,
            scope: snapshot.scope.clone(),
            captured_at: snapshot.captured_at.clone(),
            method: RetrievalMethod::Direct,
            outcome,
            warning: stale_warning,
            hits,
            finding,
            timing: depth_protocol::Timing {
                lexical_ms: Some(elapsed_ms),
                dense_ms: None,
                fusion_ms: 0,
                retrieval_ms: t_start.elapsed().as_millis() as u64,
                generation_ms: None,
            },
        };
        results
            .validate()
            .map_err(|e| RetrievalError::Internal(e.to_string()))?;
        return Ok(results);
    }

    // Lexical path
    let lex_start = Instant::now();
    let lex_ranked = match lua_engine {
        Some(lua) => score_bm25_lua(&snapshot, &query.text, lua, BM25_K1, BM25_B)?,
        None => score_bm25(&snapshot, &query.text, BM25_K1, BM25_B)?,
    };
    let lexical_ms = lex_start.elapsed().as_millis() as u64;
    let lex_top = lex_ranked.first().map(|&(_, s)| s).unwrap_or(0.0);
    let lex_ids: Vec<String> = lex_ranked
        .iter()
        .take(CANDIDATE_DEPTH)
        .map(|(ord, _)| snapshot.chunks[*ord].chunk_id.as_str().to_string())
        .collect();

    // Dense path (pinned to same immutable SnapshotIndex handle)
    let mut dense_ms: Option<u64> = None;
    let mut dense_ids: Vec<String> = Vec::new();
    let mut dense_used = false;
    let mut dense_top = 0.0_f64;
    if let (Some(enc), Some(ref mat)) = (encoder, &snapshot.dense) {
        if mat.model_revision == enc.model_revision()
            && mat.tokenizer_revision == enc.tokenizer_revision()
            && mat.dim == enc.dim()
        {
            let d_start = Instant::now();
            if let Ok(mut q_vec) = enc.encode_query(&query.text) {
                if q_vec.len() == mat.dim && l2_normalize(&mut q_vec).is_ok() {
                    if let Ok(d_ranked) = score_dense_exact(&snapshot, &q_vec) {
                        dense_top = d_ranked.first().map(|&(_, s)| s).unwrap_or(0.0);
                        dense_ids = d_ranked
                            .iter()
                            .take(CANDIDATE_DEPTH)
                            .map(|(ord, _)| snapshot.chunks[*ord].chunk_id.as_str().to_string())
                            .collect();
                        dense_used = true;
                        dense_ms = Some(d_start.elapsed().as_millis() as u64);
                    }
                }
            }
        }
    }

    let fusion_start = Instant::now();
    let allowed_snapshot_ids: HashSet<&str> = snapshot
        .chunks
        .iter()
        .map(|c| c.chunk_id.as_str())
        .collect();

    type RankedCandidate = (String, Option<u32>, Option<u32>);
    let (method, ordered_candidates): (RetrievalMethod, Vec<RankedCandidate>) =
        if dense_used {
            let fused = if let Some(lua) = lua_engine {
                let res = lua
                    .fuse_rrf(RRF_K, &lex_ids, &dense_ids)
                    .map_err(|e| RetrievalError::Internal(e.to_string()))?;
                LuaPolicyEngine::validate_fused_subset(&allowed_snapshot_ids, &res)
                    .map_err(|e| RetrievalError::Internal(e.to_string()))?;
                res
            } else {
                // Pure Rust deterministic RRF fallback
                let mut by_id: HashMap<String, (Option<u32>, Option<u32>)> = HashMap::new();
                for (i, id) in lex_ids.iter().enumerate() {
                    by_id.entry(id.clone()).or_insert((None, None)).0 = Some((i + 1) as u32);
                }
                for (i, id) in dense_ids.iter().enumerate() {
                    by_id.entry(id.clone()).or_insert((None, None)).1 = Some((i + 1) as u32);
                }
                let mut vec: Vec<_> = by_id
                    .into_iter()
                    .map(|(chunk_id, (lr, dr))| {
                        let lp = lr.map(|r| 1.0 / f64::from(RRF_K + r)).unwrap_or(0.0);
                        let dp = dr.map(|r| 1.0 / f64::from(RRF_K + r)).unwrap_or(0.0);
                        depth_lua_host::FusedCandidate {
                            chunk_id,
                            lexical_rank: lr,
                            dense_rank: dr,
                            lexical_part: lp,
                            dense_part: dp,
                            total: lp + dp,
                        }
                    })
                    .collect();
                vec.sort_by(|a, b| {
                    b.total
                        .partial_cmp(&a.total)
                        .unwrap_or(Ordering::Equal)
                        .then_with(|| a.chunk_id.cmp(&b.chunk_id))
                });
                vec
            };

            (
                RetrievalMethod::Rrf,
                fused
                    .into_iter()
                    .take(limit)
                    .map(|f| (f.chunk_id, f.lexical_rank, f.dense_rank))
                    .collect(),
            )
        } else {
            (
                RetrievalMethod::Lexical,
                lex_ids
                    .into_iter()
                    .take(limit)
                    .enumerate()
                    .map(|(i, id)| (id, Some((i + 1) as u32), None))
                    .collect(),
            )
        };
    let fusion_ms = fusion_start.elapsed().as_millis() as u64;

    let mut hits = Vec::with_capacity(ordered_candidates.len());
    for (idx, (cid_str, lex_rank, dense_rank)) in ordered_candidates.into_iter().enumerate() {
        let cid = depth_protocol::ChunkId::parse(cid_str)
            .map_err(|e| RetrievalError::Internal(e.to_string()))?;
        let (_ord, chunk) = snapshot.chunk_by_id(&cid).ok_or_else(|| {
            RetrievalError::Internal("post-ranking chunk_id missing from snapshot".to_string())
        })?;
        let bytes = chunk.body.as_bytes();
        let rank = (idx + 1) as u32;
        let trace = if query.trace {
            Some(Trace {
                lexical_rank: lex_rank,
                dense_rank,
                k: RRF_K,
                lexical_part: lex_rank.map(|r| 1.0 / f64::from(RRF_K + r)).unwrap_or(0.0),
                dense_part: dense_rank.map(|r| 1.0 / f64::from(RRF_K + r)).unwrap_or(0.0),
                rule: "rrf-v1".to_string(),
            })
        } else {
            None
        };
        let hit = Hit {
            chunk_id: chunk.chunk_id.clone(),
            rank,
            heading: chunk.heading.clone(),
            url: chunk.url.clone(),
            excerpt: chunk.body.clone(),
            start_byte: 0,
            end_byte: bytes.len(),
            chunk_sha256: depth_protocol::Sha256Hex::parse(sha256_hex(bytes))
                .map_err(|e| RetrievalError::Internal(e.to_string()))?,
            trace,
        };
        hit.validate_against_canonical_chunk(bytes)
            .map_err(|e| RetrievalError::Internal(e.to_string()))?;
        hits.push(hit);
    }

    let lower_q = query.text.to_ascii_lowercase();
    let wants_merge_returning =
        lower_q.contains("merge") && (lower_q.contains("returning") || lower_q.contains("return"));

    let mut finding = if wants_merge_returning {
        let mut matched_template = None;
        let mut evidence = Vec::new();
        let mut seen_evidence = HashSet::new();
        for hit in &hits {
            if let Some(fact) = snapshot
                .facts
                .iter()
                .find(|f| f.predicate == "merge.returning" && f.chunk_id == hit.chunk_id)
            {
                if matched_template.is_none() {
                    matched_template = Some(fact);
                }
                if seen_evidence.insert(fact.chunk_id.as_str().to_string()) && evidence.len() < 5 {
                    evidence.push(fact.chunk_id.clone());
                }
            }
        }
        matched_template.map(|f| Finding {
            predicate: f.predicate.clone(),
            value: f.value,
            label: f.label.clone(),
            evidence,
        })
    } else {
        None
    };

    let corpus_has_scale = snapshot.chunks.len() >= 10;
    let lex_sufficient = if corpus_has_scale {
        lex_top >= 1.0
    } else {
        lex_top > 0.0
    };
    let dense_sufficient = dense_used
        && if corpus_has_scale {
            dense_top >= 0.70
        } else {
            dense_top >= 0.50
        };

    let is_clarify = is_local_runtime_question(&query.text);
    let has_relevant_evidence = !hits.is_empty() && (lex_sufficient || dense_sufficient || finding.is_some());
    if !is_clarify && !has_relevant_evidence {
        hits.clear();
        finding = None;
    }

    let outcome = if is_clarify {
        ResultOutcome::Clarify
    } else if !has_relevant_evidence {
        ResultOutcome::Insufficient
    } else {
        ResultOutcome::Matches
    };

    let degraded_warning = if !dense_used && !hits.is_empty() {
        Some(ResultWarning::LexicalOnly)
    } else {
        None
    };

    let results = Results {
        request_id,
        scope: snapshot.scope.clone(),
        captured_at: snapshot.captured_at.clone(),
        method,
        outcome,
        warning: stale_warning.or(degraded_warning),
        hits,
        finding,
        timing: depth_protocol::Timing {
            lexical_ms: Some(lexical_ms),
            dense_ms,
            fusion_ms,
            retrieval_ms: t_start.elapsed().as_millis() as u64,
            generation_ms: None,
        },
    };
    results
        .validate()
        .map_err(|e| RetrievalError::Internal(e.to_string()))?;
    Ok(results)
}

#[cfg(any(feature = "fastembed-onnx", feature = "fastembed-onnx-dynamic"))]
pub mod fastembed_cpu {
    use super::{l2_normalize, DenseEncoder, RetrievalError};
    use fastembed::{EmbeddingModel, TextEmbedding, TextInitOptions};
    use std::path::Path;
    use std::sync::Mutex;

    pub const BGE_SMALL_EN_V15_REV: &str = "BAAI/bge-small-en-v1.5";
    pub const BGE_QUERY_PREFIX: &str = "Represent this sentence for searching relevant passages: ";

    /// Pinned CPU encoder using `BAAI/bge-small-en-v1.5` (384-d) via FastEmbed ONNX Runtime.
    pub struct FastEmbedBgeSmall {
        model: Mutex<TextEmbedding>,
    }

    impl FastEmbedBgeSmall {
        pub fn new(cache_dir: &Path) -> Result<Self, RetrievalError> {
            std::fs::create_dir_all(cache_dir)
                .map_err(|e| RetrievalError::Internal(e.to_string()))?;
            let opts = TextInitOptions::new(EmbeddingModel::BGESmallENV15)
                .with_cache_dir(cache_dir.to_path_buf())
                .with_show_download_progress(false);
            let model = TextEmbedding::try_new(opts)
                .map_err(|e| RetrievalError::Internal(format!("fastembed init failed: {e}")))?;
            Ok(Self {
                model: Mutex::new(model),
            })
        }
    }

    impl DenseEncoder for FastEmbedBgeSmall {
        fn model_revision(&self) -> &str {
            BGE_SMALL_EN_V15_REV
        }

        fn tokenizer_revision(&self) -> &str {
            BGE_SMALL_EN_V15_REV
        }

        fn dim(&self) -> usize {
            384
        }

        fn encode_passage(&self, heading: &str, body: &str) -> Result<Vec<f32>, RetrievalError> {
            let input = format!("{heading}\n{body}");
            let mut guard = self
                .model
                .lock()
                .map_err(|_| RetrievalError::Internal("encoder mutex poisoned".to_string()))?;
            let mut out = guard
                .embed(vec![input], None)
                .map_err(|e| RetrievalError::Internal(e.to_string()))?;
            let mut vec = out
                .pop()
                .ok_or_else(|| RetrievalError::Internal("empty embedding output".to_string()))?;
            l2_normalize(&mut vec)?;
            Ok(vec)
        }

        fn encode_query(&self, query: &str) -> Result<Vec<f32>, RetrievalError> {
            let input = format!("{BGE_QUERY_PREFIX}{query}");
            let mut guard = self
                .model
                .lock()
                .map_err(|_| RetrievalError::Internal("encoder mutex poisoned".to_string()))?;
            let mut out = guard
                .embed(vec![input], None)
                .map_err(|e| RetrievalError::Internal(e.to_string()))?;
            let mut vec = out
                .pop()
                .ok_or_else(|| RetrievalError::Internal("empty query embedding output".to_string()))?;
            l2_normalize(&mut vec)?;
            Ok(vec)
        }
    }
}
