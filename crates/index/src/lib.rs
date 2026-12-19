//! Per-snapshot immutable search artifacts, self-built tokenizer, postings, and SQLite metadata.

use depth_ingest::{
    IngestedChunk, IngestedSection, ReviewedFact, SnapshotManifest, SqlstateRow,
};
use depth_protocol::{
    is_valid_pg_doc_url, sha256_hex, Catalog, CatalogEntry, ChunkId, Major, Product, Scope,
    Sha256Hex, SnapshotId, SnapshotState,
};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;
use thiserror::Error;

pub const SERVER_SCHEMA_SQL: &str = include_str!("../../../contracts/server.sql");

#[derive(Debug, Error)]
pub enum IndexError {
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("protocol error: {0}")]
    Protocol(#[from] depth_protocol::ProtocolError),
    #[error("ingest error: {0}")]
    Ingest(#[from] depth_ingest::IngestError),
    #[error("integrity mismatch: {0}")]
    Integrity(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Posting {
    pub doc_ord: usize,
    pub tf: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DenseMatrix {
    pub model_revision: String,
    pub tokenizer_revision: String,
    pub dim: usize,
    /// Row-major L2-normalized float32 embeddings aligned 1:1 with `chunks` ordinals.
    pub data: Vec<f32>,
    pub digest_sha256: String,
}

/// Immutable per-snapshot index handle pinned for the full lifetime of a query.
#[derive(Debug, Clone)]
pub struct SnapshotIndex {
    pub scope: Scope,
    pub captured_at: String,
    pub state: SnapshotState,
    pub coverage: String,
    pub manifest_sha256: Sha256Hex,
    pub sections: HashMap<String, IngestedSection>,
    pub chunks: Vec<IngestedChunk>,
    pub chunk_ordinals: HashMap<String, usize>,
    pub postings: BTreeMap<String, Vec<Posting>>,
    pub doc_lengths: Vec<u32>,
    pub mean_doc_length: f64,
    pub sqlstates: HashMap<String, SqlstateRow>,
    pub facts: Vec<ReviewedFact>,
    pub dense: Option<DenseMatrix>,
}

/// Tokenizes text according to `engine/BM25.md`:
/// preserves exact tokens (`max_connections`, `pg_catalog.pg_class`, `--single`, `23505`)
/// alongside deduplicated normalized component tokens at each position.
pub fn tokenize(input: &str) -> Vec<String> {
    let mut out = Vec::new();
    for raw in input.split(|c: char| c.is_whitespace() || matches!(c, ',' | ';' | '(' | ')' | '[' | ']' | '{' | '}' | '<' | '>' | '"' | '\'' | '?' | '!')) {
        let trimmed = raw.trim_matches(|c: char| matches!(c, ':' | '.' | '/'));
        if trimmed.is_empty() {
            continue;
        }
        let lower = trimmed.to_ascii_lowercase();
        let mut emitted_here = HashSet::new();
        if emitted_here.insert(lower.clone()) {
            out.push(lower.clone());
        }

        // Preserve opaque SQLSTATE / numeric identifiers without splitting
        let is_numeric_or_sqlstate =
            lower.len() == 5 && lower.bytes().all(|b| b.is_ascii_alphanumeric()) && lower.bytes().any(|b| b.is_ascii_digit());
        if is_numeric_or_sqlstate {
            continue;
        }

        // Leading CLI flag (`--single` -> `single`)
        if let Some(flag_body) = lower.strip_prefix("--") {
            if !flag_body.is_empty() && emitted_here.insert(flag_body.to_string()) {
                out.push(flag_body.to_string());
            }
        }

        // Dotted or underscored identifiers (`pg_catalog.pg_class` -> `pg_catalog`, `pg_class`; `max_connections` -> `max`, `connections`)
        if lower.contains('.') {
            for part in lower.split('.').filter(|p| !p.is_empty()) {
                if emitted_here.insert(part.to_string()) {
                    out.push(part.to_string());
                }
            }
        } else if lower.contains('_') {
            for part in lower.split('_').filter(|p| !p.is_empty()) {
                if emitted_here.insert(part.to_string()) {
                    out.push(part.to_string());
                }
            }
        }
    }
    out
}

/// Builds an immutable `SnapshotIndex` from a verified `SnapshotManifest`.
/// Strips PostgreSQL DocBook page title prefixes so bare headings carry parent context.
pub fn clean_section_title(heading: &str) -> &str {
    let trimmed = heading.trim();
    if let Some(rest) = trimmed.strip_prefix("PostgreSQL: Documentation:") {
        let rest = rest.trim_start();
        for prefix in ["16:", "17:"] {
            if let Some(after) = rest.strip_prefix(prefix) {
                return after.trim();
            }
        }
        return rest;
    }
    trimmed
}

/// Combines parent section title and chunk heading without duplicating shared prefixes.
pub fn contextual_chunk_heading(section_heading: Option<&str>, chunk_heading: &str) -> String {
    let chunk_trim = chunk_heading.trim();
    let Some(sec_raw) = section_heading else {
        return chunk_trim.to_string();
    };
    let sec_title = clean_section_title(sec_raw);
    if sec_title.is_empty()
        || chunk_trim
            .to_ascii_lowercase()
            .contains(&sec_title.to_ascii_lowercase())
    {
        chunk_trim.to_string()
    } else if chunk_trim.is_empty() {
        sec_title.to_string()
    } else {
        format!("{sec_title} — {chunk_trim}")
    }
}

pub fn build_snapshot_index(
    manifest: &SnapshotManifest,
    state: SnapshotState,
    dense: Option<DenseMatrix>,
) -> Result<SnapshotIndex, IndexError> {
    depth_ingest::verify_manifest_invariants(manifest)?;
    let scope = Scope {
        product: Product::Postgresql,
        major: manifest.major,
        snapshot: manifest.snapshot_id.clone(),
    };
    scope.validate()?;

    let manifest_sha = Sha256Hex::parse(manifest.manifest_sha256.clone())?;
    let mut sections = HashMap::with_capacity(manifest.sections.len());
    for s in &manifest.sections {
        sections.insert(s.id.clone(), s.clone());
    }

    let chunks = manifest.chunks.clone();
    if chunks.is_empty() {
        return Err(IndexError::Integrity("cannot build empty snapshot index".to_string()));
    }

    let mut chunk_ordinals = HashMap::with_capacity(chunks.len());
    let mut postings: BTreeMap<String, Vec<Posting>> = BTreeMap::new();
    let mut doc_lengths = Vec::with_capacity(chunks.len());
    let mut total_len: u64 = 0;

    for (ord, chunk) in chunks.iter().enumerate() {
        if !is_valid_pg_doc_url(&chunk.url, Some(manifest.major)) {
            return Err(IndexError::Integrity(format!(
                "wrong-release URL {} in snapshot {}",
                chunk.url, manifest.snapshot_id
            )));
        }
        if chunk_ordinals
            .insert(chunk.chunk_id.as_str().to_string(), ord)
            .is_some()
        {
            return Err(IndexError::Integrity(format!(
                "duplicate chunk_id {}",
                chunk.chunk_id
            )));
        }

        // Index section context + heading + body together
        let contextual_heading = contextual_chunk_heading(
            sections.get(&chunk.section_id).map(|s| s.heading.as_str()),
            &chunk.heading,
        );
        let combined = format!("{contextual_heading}\n{}", chunk.body);
        let tokens = tokenize(&combined);
        let doc_len = tokens.len() as u32;
        if doc_len == 0 {
            return Err(IndexError::Integrity(format!(
                "chunk {} produced zero tokens",
                chunk.chunk_id
            )));
        }
        doc_lengths.push(doc_len);
        total_len += u64::from(doc_len);

        let mut tf_map: BTreeMap<String, u32> = BTreeMap::new();
        for tok in tokens {
            *tf_map.entry(tok).or_insert(0) += 1;
        }
        for (term, tf) in tf_map {
            postings
                .entry(term)
                .or_default()
                .push(Posting { doc_ord: ord, tf });
        }
    }

    let mean_doc_length = total_len as f64 / chunks.len() as f64;
    if !mean_doc_length.is_finite() || mean_doc_length <= 0.0 {
        return Err(IndexError::Integrity(
            "non-positive mean document length in non-empty index".to_string(),
        ));
    }

    if let Some(ref d) = dense {
        if d.dim == 0 || d.data.len() != chunks.len() * d.dim {
            return Err(IndexError::Integrity(
                "dense matrix dimensions do not match chunk count".to_string(),
            ));
        }
        for v in &d.data {
            if !v.is_finite() {
                return Err(IndexError::Integrity(
                    "dense vector contains non-finite value".to_string(),
                ));
            }
        }
    }

    let mut sqlstates = HashMap::with_capacity(manifest.sqlstates.len());
    for row in &manifest.sqlstates {
        sqlstates.insert(row.code.clone(), row.clone());
    }

    Ok(SnapshotIndex {
        scope,
        captured_at: manifest.captured_at.clone(),
        state,
        coverage: manifest.coverage.clone(),
        manifest_sha256: manifest_sha,
        sections,
        chunks,
        chunk_ordinals,
        postings,
        doc_lengths,
        mean_doc_length,
        sqlstates,
        facts: manifest.facts.clone(),
        dense,
    })
}

impl SnapshotIndex {
    pub fn catalog_entry(&self) -> CatalogEntry {
        CatalogEntry {
            scope: self.scope.clone(),
            captured_at: self.captured_at.clone(),
            state: self.state,
            coverage: self.coverage.clone(),
            manifest_sha256: self.manifest_sha256.clone(),
        }
    }

    pub fn chunk_by_id(&self, id: &ChunkId) -> Option<(usize, &IngestedChunk)> {
        let ord = *self.chunk_ordinals.get(id.as_str())?;
        self.chunks.get(ord).map(|c| (ord, c))
    }
}

/// Thread-safe read-only catalog of immutable per-snapshot handles.
#[derive(Debug, Clone, Default)]
pub struct CatalogRegistry {
    snapshots: HashMap<String, Arc<SnapshotIndex>>,
    ordered_ids: Vec<String>,
}

impl CatalogRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(&mut self, index: SnapshotIndex) -> Result<(), IndexError> {
        index.scope.validate()?;
        let key = index.scope.snapshot.as_str().to_string();
        if !self.snapshots.contains_key(&key) {
            self.ordered_ids.push(key.clone());
        }
        self.snapshots.insert(key, Arc::new(index));
        Ok(())
    }

    pub fn get(&self, snapshot: &SnapshotId) -> Option<Arc<SnapshotIndex>> {
        self.snapshots.get(snapshot.as_str()).cloned()
    }

    pub fn latest_for_major(&self, major: Major) -> Option<Arc<SnapshotIndex>> {
        self.ordered_ids
            .iter()
            .filter_map(|id| self.snapshots.get(id))
            .find(|s| s.scope.major == major && s.state == SnapshotState::Ready)
            .cloned()
    }

    pub fn catalog(&self) -> Catalog {
        let entries = self
            .ordered_ids
            .iter()
            .filter_map(|id| self.snapshots.get(id))
            .map(|s| s.catalog_entry())
            .collect();
        Catalog { entries }
    }
}

/// Initializes a fresh server metadata SQLite database using `contracts/server.sql`.
pub fn open_server_db(path: &Path) -> Result<Connection, IndexError> {
    let is_new = !path.exists();
    let conn = Connection::open(path)?;
    conn.execute_batch("PRAGMA foreign_keys = ON;")?;
    if is_new {
        conn.execute_batch(SERVER_SCHEMA_SQL)?;
    }
    Ok(conn)
}

/// Persists a `SnapshotManifest` into `contracts/server.sql` metadata tables inside a single transaction,
/// promoting the snapshot to `ready` while marking any prior `ready` snapshot for that major `stale`.
pub fn persist_and_promote_snapshot(
    conn: &mut Connection,
    manifest: &SnapshotManifest,
    artifact_key: &str,
    model_revision: &str,
    tokenizer_revision: &str,
    license_key: &str,
) -> Result<(), IndexError> {
    depth_ingest::verify_manifest_invariants(manifest)?;
    let tx = conn.transaction()?;

    tx.execute(
        "UPDATE snapshot SET state = 'stale' WHERE major = ?1 AND state = 'ready'",
        params![manifest.major.as_str()],
    )?;

    tx.execute(
        "INSERT INTO snapshot (id, major, captured_at, state, manifest_sha, model_revision, tokenizer_revision, artifact_key, license_key)
         VALUES (?1, ?2, ?3, 'building', ?4, ?5, ?6, ?7, ?8)",
        params![
            manifest.snapshot_id.as_str(),
            manifest.major.as_str(),
            manifest.captured_at,
            manifest.manifest_sha256,
            model_revision,
            tokenizer_revision,
            artifact_key,
            license_key,
        ],
    )?;

    for sec in &manifest.sections {
        tx.execute(
            "INSERT INTO section (snapshot_id, id, url, heading, page_sha) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                manifest.snapshot_id.as_str(),
                sec.id,
                sec.url,
                sec.heading,
                sec.page_sha256,
            ],
        )?;
    }

    for (vector_row, chunk) in manifest.chunks.iter().enumerate() {
        tx.execute(
            "INSERT INTO chunk (snapshot_id, id, section_id, ordinal, body, sha, tokens, vector_row)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                manifest.snapshot_id.as_str(),
                chunk.chunk_id.as_str(),
                chunk.section_id,
                chunk.ordinal as i64,
                chunk.body,
                chunk.sha256,
                chunk.tokens as i64,
                vector_row as i64,
            ],
        )?;
    }

    for fact in &manifest.facts {
        let val = match fact.value {
            depth_protocol::FindingValue::Supported => "supported",
            depth_protocol::FindingValue::Unsupported => "unsupported",
            depth_protocol::FindingValue::Defined => "defined",
        };
        tx.execute(
            "INSERT INTO fact (snapshot_id, predicate, value, chunk_id, review_revision)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                manifest.snapshot_id.as_str(),
                fact.predicate,
                val,
                fact.chunk_id.as_str(),
                fact.review_revision,
            ],
        )?;
    }

    tx.execute(
        "UPDATE snapshot SET state = 'ready' WHERE id = ?1",
        params![manifest.snapshot_id.as_str()],
    )?;

    tx.commit()?;
    Ok(())
}

/// Writes a verified `SnapshotManifest` JSON artifact and returns its lowercase SHA-256 digest.
pub fn write_manifest_artifact(dir: &Path, manifest: &SnapshotManifest) -> Result<String, IndexError> {
    std::fs::create_dir_all(dir)?;
    let bytes = serde_json::to_vec_pretty(manifest)?;
    let file_path = dir.join(format!("{}.manifest.json", manifest.snapshot_id));
    std::fs::write(&file_path, &bytes)?;
    Ok(sha256_hex(&bytes))
}

/// Reads and re-verifies a `SnapshotManifest` JSON artifact from disk.
pub fn load_manifest_artifact(file_path: &Path) -> Result<SnapshotManifest, IndexError> {
    let bytes = std::fs::read(file_path)?;
    let manifest: SnapshotManifest = serde_json::from_slice(&bytes)?;
    depth_ingest::verify_manifest_invariants(&manifest)?;
    Ok(manifest)
}

/// Writes an L2-normalized dense vector matrix artifact aligned to a snapshot manifest.
pub fn write_dense_artifact(
    dir: &Path,
    snapshot_id: &SnapshotId,
    dense: &DenseMatrix,
) -> Result<String, IndexError> {
    std::fs::create_dir_all(dir)?;
    let bytes = serde_json::to_vec(dense)?;
    let file_path = dir.join(format!("{snapshot_id}.dense.json"));
    std::fs::write(&file_path, &bytes)?;
    Ok(sha256_hex(&bytes))
}

/// Loads and verifies a `DenseMatrix` artifact against expected chunk count and SHA-256 digest.
pub fn load_dense_artifact(
    file_path: &Path,
    expected_chunks: usize,
) -> Result<DenseMatrix, IndexError> {
    let bytes = std::fs::read(file_path)?;
    let dense: DenseMatrix = serde_json::from_slice(&bytes)?;
    if dense.dim == 0 || dense.data.len() != expected_chunks * dense.dim {
        return Err(IndexError::Integrity(
            "dense artifact row count does not match snapshot chunks".to_string(),
        ));
    }
    let mut raw_bytes = Vec::with_capacity(dense.data.len() * 4);
    for &v in &dense.data {
        if !v.is_finite() {
            return Err(IndexError::Integrity(
                "dense artifact contains non-finite float".to_string(),
            ));
        }
        raw_bytes.extend_from_slice(&v.to_le_bytes());
    }
    if sha256_hex(&raw_bytes) != dense.digest_sha256 {
        return Err(IndexError::Integrity(
            "dense artifact digest mismatch".to_string(),
        ));
    }
    Ok(dense)
}
