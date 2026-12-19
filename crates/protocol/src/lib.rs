//! Versioned wire contracts and invariant validators matching `contracts/openapi.yaml`.

pub mod pack;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fmt;
use thiserror::Error;

/// Validation error returned when a DTO violates `contracts/openapi.yaml` or product invariants.
#[derive(Debug, Error, PartialEq, Eq)]
pub enum ProtocolError {
    #[error("invalid identifier '{0}'")]
    InvalidIdentifier(String),
    #[error("invalid sha256 hex '{0}'")]
    InvalidSha256(String),
    #[error("invalid utc rfc3339 timestamp '{0}'")]
    InvalidTimestamp(String),
    #[error("invalid postgresql documentation url '{0}'")]
    InvalidUrl(String),
    #[error("invalid query: {0}")]
    InvalidQuery(String),
    #[error("invalid catalog: {0}")]
    InvalidCatalog(String),
    #[error("invalid results: {0}")]
    InvalidResults(String),
    #[error("invalid answer: {0}")]
    InvalidAnswer(String),
    #[error("invalid trace: {0}")]
    InvalidTrace(String),
    #[error("invalid error payload: {0}")]
    InvalidErrorPayload(String),
    #[error("invalid chapter pack: {0}")]
    InvalidPack(String),
}

/// Validates opaque identifiers matching `^[A-Za-z0-9_.-]{1,100}$`.
pub fn is_valid_identifier(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 100
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-'))
}

/// Validates lower-case hexadecimal SHA-256 strings (`^[0-9a-f]{64}$`).
pub fn is_valid_sha256_hex(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// Validates 5-character uppercase ASCII SQLSTATE codes (`^[0-9A-Z]{5}$`).
pub fn is_valid_sqlstate(value: &str) -> bool {
    value.len() == 5
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || b.is_ascii_uppercase())
}

/// Validates basic UTC RFC 3339 timestamps (`YYYY-MM-DDTHH:MM:SSZ` or fractional/offset).
pub fn is_valid_utc_rfc3339(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() < 20 {
        return false;
    }
    let date_ok = bytes[0..4].iter().all(u8::is_ascii_digit)
        && bytes[4] == b'-'
        && bytes[5..7].iter().all(u8::is_ascii_digit)
        && bytes[7] == b'-'
        && bytes[8..10].iter().all(u8::is_ascii_digit);
    let time_ok = (bytes[10] == b'T' || bytes[10] == b't')
        && bytes[11..13].iter().all(u8::is_ascii_digit)
        && bytes[13] == b':'
        && bytes[14..16].iter().all(u8::is_ascii_digit)
        && bytes[16] == b':'
        && bytes[17..19].iter().all(u8::is_ascii_digit);
    if !(date_ok && time_ok) {
        return false;
    }
    let rest = &value[19..];
    let after_frac = if let Some(stripped) = rest.strip_prefix('.') {
        let digits = stripped.bytes().take_while(u8::is_ascii_digit).count();
        if digits == 0 {
            return false;
        }
        &stripped[digits..]
    } else {
        rest
    };
    if after_frac == "Z" || after_frac == "z" {
        return true;
    }
    if (after_frac.starts_with('+') || after_frac.starts_with('-')) && after_frac.len() == 6 {
        let b = after_frac.as_bytes();
        return b[1..3].iter().all(u8::is_ascii_digit)
            && b[3] == b':'
            && b[4..6].iter().all(u8::is_ascii_digit);
    }
    false
}

/// Validates allowlisted official PostgreSQL manual URL matching:
/// `^https://www\.postgresql\.org/docs/(16|17)/[a-z0-9_-]+\.html(#[a-zA-Z0-9_.:-]+)?$`
pub fn is_valid_pg_doc_url(url: &str, expected_major: Option<Major>) -> bool {
    let prefix = "https://www.postgresql.org/docs/";
    let Some(rest) = url.strip_prefix(prefix) else {
        return false;
    };
    let (major_str, after_major) = if let Some(r) = rest.strip_prefix("16/") {
        ("16", r)
    } else if let Some(r) = rest.strip_prefix("17/") {
        ("17", r)
    } else {
        return false;
    };
    if let Some(expected) = expected_major {
        if expected.as_str() != major_str {
            return false;
        }
    }
    let (page, fragment) = match after_major.split_once('#') {
        Some((p, f)) => (p, Some(f)),
        None => (after_major, None),
    };
    let Some(stem) = page.strip_suffix(".html") else {
        return false;
    };
    if stem.is_empty()
        || !stem
            .bytes()
            .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'_' | b'-'))
    {
        return false;
    }
    if let Some(frag) = fragment {
        if frag.is_empty()
            || !frag
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b':' | b'-'))
        {
            return false;
        }
    }
    true
}

/// Computes lower-case hexadecimal SHA-256 digest of bytes.
pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for byte in digest {
        use std::fmt::Write;
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}

macro_rules! id_newtype {
    ($name:ident, $doc:literal) => {
        #[doc = $doc]
        #[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
        #[serde(transparent)]
        pub struct $name(String);

        impl $name {
            /// Wraps a validated identifier matching `^[A-Za-z0-9_.-]{1,100}$`.
            pub fn parse(value: impl Into<String>) -> Result<Self, ProtocolError> {
                let s = value.into();
                if is_valid_identifier(&s) {
                    Ok(Self(s))
                } else {
                    Err(ProtocolError::InvalidIdentifier(s))
                }
            }

            pub fn as_str(&self) -> &str {
                &self.0
            }

            pub fn validate(&self) -> Result<(), ProtocolError> {
                if is_valid_identifier(&self.0) {
                    Ok(())
                } else {
                    Err(ProtocolError::InvalidIdentifier(self.0.clone()))
                }
            }
        }

        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str(&self.0)
            }
        }
    };
}

id_newtype!(SnapshotId, "Immutable corpus snapshot identifier.");
id_newtype!(ChunkId, "Snapshot-scoped canonical manual chunk identifier.");
id_newtype!(RequestId, "Opaque per-request correlation identifier.");

/// Validated lower-case hexadecimal SHA-256 digest.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Sha256Hex(String);

impl Sha256Hex {
    pub fn parse(value: impl Into<String>) -> Result<Self, ProtocolError> {
        let s = value.into();
        if is_valid_sha256_hex(&s) {
            Ok(Self(s))
        } else {
            Err(ProtocolError::InvalidSha256(s))
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    pub fn validate(&self) -> Result<(), ProtocolError> {
        if is_valid_sha256_hex(&self.0) {
            Ok(())
        } else {
            Err(ProtocolError::InvalidSha256(self.0.clone()))
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Product {
    Postgresql,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Major {
    #[serde(rename = "16")]
    V16,
    #[serde(rename = "17")]
    V17,
}

impl Major {
    pub fn as_str(self) -> &'static str {
        match self {
            Major::V16 => "16",
            Major::V17 => "17",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "16" => Some(Major::V16),
            "17" => Some(Major::V17),
            _ => None,
        }
    }
}

impl fmt::Display for Major {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scope {
    pub product: Product,
    pub major: Major,
    pub snapshot: SnapshotId,
}

impl Scope {
    pub fn validate(&self) -> Result<(), ProtocolError> {
        self.snapshot.validate()?;
        let expected_prefix = format!("pg{}-", self.major.as_str());
        if !self.snapshot.as_str().starts_with(&expected_prefix) {
            return Err(ProtocolError::InvalidResults(format!(
                "snapshot '{}' must start with '{}'",
                self.snapshot, expected_prefix
            )));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SnapshotState {
    Ready,
    Stale,
    Retired,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CatalogEntry {
    pub scope: Scope,
    pub captured_at: String,
    pub state: SnapshotState,
    pub coverage: String,
    pub manifest_sha256: Sha256Hex,
}

impl CatalogEntry {
    pub fn validate(&self) -> Result<(), ProtocolError> {
        self.scope.validate()?;
        if !is_valid_utc_rfc3339(&self.captured_at) {
            return Err(ProtocolError::InvalidTimestamp(self.captured_at.clone()));
        }
        if self.coverage.is_empty() || self.coverage.len() > 256 {
            return Err(ProtocolError::InvalidCatalog(
                "coverage length must be 1..=256".to_string(),
            ));
        }
        self.manifest_sha256.validate()?;
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Catalog {
    pub entries: Vec<CatalogEntry>,
}

impl Catalog {
    pub fn validate(&self) -> Result<(), ProtocolError> {
        if self.entries.len() > 32 {
            return Err(ProtocolError::InvalidCatalog(
                "catalog entries exceed 32".to_string(),
            ));
        }
        for entry in &self.entries {
            entry.validate()?;
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QueryMode {
    Text,
    Sqlstate,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Query {
    pub scope: Scope,
    pub mode: QueryMode,
    pub text: String,
    pub limit: u8,
    pub trace: bool,
}

impl Query {
    pub fn validate(&self) -> Result<(), ProtocolError> {
        self.scope.validate()?;
        if self.text.is_empty() || self.text.len() > 512 {
            return Err(ProtocolError::InvalidQuery(
                "text length must be 1..=512".to_string(),
            ));
        }
        if self.text.trim().is_empty() || self.text.chars().all(char::is_control) {
            return Err(ProtocolError::InvalidQuery(
                "text cannot be blank or control-only".to_string(),
            ));
        }
        if self.limit == 0 || self.limit > 10 {
            return Err(ProtocolError::InvalidQuery(
                "limit must be within 1..=10".to_string(),
            ));
        }
        if self.mode == QueryMode::Sqlstate && !is_valid_sqlstate(&self.text) {
            return Err(ProtocolError::InvalidQuery(
                "sqlstate mode requires exactly 5 uppercase ASCII alphanumeric characters"
                    .to_string(),
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Trace {
    pub lexical_rank: Option<u32>,
    pub dense_rank: Option<u32>,
    pub k: u32,
    pub lexical_part: f64,
    pub dense_part: f64,
    pub rule: String,
}

impl Trace {
    pub fn validate(&self) -> Result<(), ProtocolError> {
        if self.k < 1 {
            return Err(ProtocolError::InvalidTrace("k must be >= 1".to_string()));
        }
        if !is_valid_identifier(&self.rule) {
            return Err(ProtocolError::InvalidIdentifier(self.rule.clone()));
        }
        if !self.lexical_part.is_finite()
            || !self.dense_part.is_finite()
            || self.lexical_part < 0.0
            || self.dense_part < 0.0
        {
            return Err(ProtocolError::InvalidTrace(
                "trace parts must be finite and non-negative".to_string(),
            ));
        }
        let expected_lex = match self.lexical_rank {
            None => 0.0,
            Some(0) => {
                return Err(ProtocolError::InvalidTrace(
                    "ranks must be one-based".to_string(),
                ))
            }
            Some(r) => 1.0 / f64::from(self.k + r),
        };
        let expected_dense = match self.dense_rank {
            None => 0.0,
            Some(0) => {
                return Err(ProtocolError::InvalidTrace(
                    "ranks must be one-based".to_string(),
                ))
            }
            Some(r) => 1.0 / f64::from(self.k + r),
        };
        if (expected_lex - self.lexical_part).abs() > 1e-12
            || (expected_dense - self.dense_part).abs() > 1e-12
        {
            return Err(ProtocolError::InvalidTrace(
                "rank contribution does not match 1 / (k + rank)".to_string(),
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Hit {
    pub chunk_id: ChunkId,
    pub rank: u32,
    pub heading: String,
    pub url: String,
    pub excerpt: String,
    pub start_byte: usize,
    pub end_byte: usize,
    pub chunk_sha256: Sha256Hex,
    pub trace: Option<Trace>,
}

impl Hit {
    pub fn validate(&self, expected_major: Major, expected_rank: u32) -> Result<(), ProtocolError> {
        self.chunk_id.validate()?;
        if self.rank != expected_rank {
            return Err(ProtocolError::InvalidResults(format!(
                "expected hit rank {expected_rank}, got {}",
                self.rank
            )));
        }
        if self.heading.is_empty() || self.heading.len() > 512 {
            return Err(ProtocolError::InvalidResults(
                "heading length must be 1..=512".to_string(),
            ));
        }
        if !is_valid_pg_doc_url(&self.url, Some(expected_major)) {
            return Err(ProtocolError::InvalidUrl(self.url.clone()));
        }
        if self.excerpt.is_empty() || self.excerpt.len() > 4096 {
            return Err(ProtocolError::InvalidResults(
                "excerpt length must be 1..=4096".to_string(),
            ));
        }
        if self.end_byte == 0 || self.start_byte >= self.end_byte {
            return Err(ProtocolError::InvalidResults(
                "invalid half-open byte range".to_string(),
            ));
        }
        self.chunk_sha256.validate()?;
        if let Some(trace) = &self.trace {
            trace.validate()?;
        }
        Ok(())
    }

    /// Verifies that `excerpt` equals the exact full-chunk slice and matches `chunk_sha256`
    /// when `start_byte == 0 && end_byte == excerpt.len()`, or against supplied canonical bytes.
    pub fn validate_against_canonical_chunk(&self, chunk_bytes: &[u8]) -> Result<(), ProtocolError> {
        if sha256_hex(chunk_bytes) != self.chunk_sha256.as_str() {
            return Err(ProtocolError::InvalidResults(
                "chunk_sha256 does not match canonical chunk bytes".to_string(),
            ));
        }
        if self.end_byte > chunk_bytes.len() || self.start_byte >= self.end_byte {
            return Err(ProtocolError::InvalidResults(
                "byte range out of bounds for canonical chunk".to_string(),
            ));
        }
        let slice = &chunk_bytes[self.start_byte..self.end_byte];
        if std::str::from_utf8(slice).is_err() || slice != self.excerpt.as_bytes() {
            return Err(ProtocolError::InvalidResults(
                "excerpt does not match canonical UTF-8 byte range".to_string(),
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Timing {
    pub lexical_ms: Option<u64>,
    pub dense_ms: Option<u64>,
    pub fusion_ms: u64,
    pub retrieval_ms: u64,
    pub generation_ms: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FindingValue {
    Supported,
    Unsupported,
    Defined,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Finding {
    pub predicate: String,
    pub value: FindingValue,
    pub label: String,
    pub evidence: Vec<ChunkId>,
}

impl Finding {
    pub fn validate(&self, visible_ids: &HashSet<&str>) -> Result<(), ProtocolError> {
        if !is_valid_identifier(&self.predicate) {
            return Err(ProtocolError::InvalidIdentifier(self.predicate.clone()));
        }
        if self.label.is_empty() || self.label.len() > 256 {
            return Err(ProtocolError::InvalidResults(
                "finding label length must be 1..=256".to_string(),
            ));
        }
        if self.evidence.is_empty() || self.evidence.len() > 5 {
            return Err(ProtocolError::InvalidResults(
                "finding evidence count must be 1..=5".to_string(),
            ));
        }
        let mut seen = HashSet::new();
        for id in &self.evidence {
            id.validate()?;
            if !seen.insert(id.as_str()) {
                return Err(ProtocolError::InvalidResults(
                    "duplicate chunk_id in finding evidence".to_string(),
                ));
            }
            if !visible_ids.contains(id.as_str()) {
                return Err(ProtocolError::InvalidResults(format!(
                    "finding references unknown chunk '{}'",
                    id
                )));
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RetrievalMethod {
    Lexical,
    Dense,
    Rrf,
    Direct,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ResultOutcome {
    Matches,
    Insufficient,
    Conflict,
    Clarify,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ResultWarning {
    LexicalOnly,
    DenseOnly,
    Stale,
    EmptyIndex,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Results {
    pub request_id: RequestId,
    pub scope: Scope,
    pub captured_at: String,
    pub method: RetrievalMethod,
    pub outcome: ResultOutcome,
    pub warning: Option<ResultWarning>,
    pub hits: Vec<Hit>,
    pub finding: Option<Finding>,
    pub timing: Timing,
}

impl Results {
    pub fn validate(&self) -> Result<(), ProtocolError> {
        self.request_id.validate()?;
        self.scope.validate()?;
        if !is_valid_utc_rfc3339(&self.captured_at) {
            return Err(ProtocolError::InvalidTimestamp(self.captured_at.clone()));
        }
        if self.hits.len() > 10 {
            return Err(ProtocolError::InvalidResults(
                "hits count cannot exceed 10".to_string(),
            ));
        }
        let mut seen = HashSet::with_capacity(self.hits.len());
        for (idx, hit) in self.hits.iter().enumerate() {
            let expected_rank = (idx + 1) as u32;
            hit.validate(self.scope.major, expected_rank)?;
            if self.method == RetrievalMethod::Direct && hit.trace.is_some() {
                return Err(ProtocolError::InvalidResults(
                    "direct lookup hits must have null trace".to_string(),
                ));
            }
            if !seen.insert(hit.chunk_id.as_str()) {
                return Err(ProtocolError::InvalidResults(format!(
                    "duplicate chunk_id '{}'",
                    hit.chunk_id
                )));
            }
        }
        if let Some(finding) = &self.finding {
            finding.validate(&seen)?;
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Claim {
    pub text: String,
    pub evidence: Vec<ChunkId>,
}

impl Claim {
    pub fn validate(&self, visible_ids: &HashSet<&str>) -> Result<(), ProtocolError> {
        if self.text.is_empty() || self.text.len() > 600 {
            return Err(ProtocolError::InvalidAnswer(
                "claim text length must be 1..=600".to_string(),
            ));
        }
        if self.evidence.is_empty() || self.evidence.len() > 5 {
            return Err(ProtocolError::InvalidAnswer(
                "claim evidence count must be 1..=5".to_string(),
            ));
        }
        let mut seen = HashSet::new();
        for id in &self.evidence {
            id.validate()?;
            if !seen.insert(id.as_str()) {
                return Err(ProtocolError::InvalidAnswer(
                    "duplicate chunk_id in claim evidence".to_string(),
                ));
            }
            if !visible_ids.contains(id.as_str()) {
                return Err(ProtocolError::InvalidAnswer(format!(
                    "claim references unknown chunk '{}'",
                    id
                )));
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AnswerStatus {
    Grounded,
    Abstained,
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Answer {
    pub results: Results,
    pub status: AnswerStatus,
    pub claims: Vec<Claim>,
}

impl Answer {
    pub fn validate(&self) -> Result<(), ProtocolError> {
        self.results.validate()?;
        if self.claims.len() > 6 {
            return Err(ProtocolError::InvalidAnswer(
                "claims count cannot exceed 6".to_string(),
            ));
        }
        match self.status {
            AnswerStatus::Grounded => {
                if self.claims.is_empty() {
                    return Err(ProtocolError::InvalidAnswer(
                        "grounded answer requires at least 1 claim".to_string(),
                    ));
                }
            }
            AnswerStatus::Abstained | AnswerStatus::Unavailable => {
                if !self.claims.is_empty() {
                    return Err(ProtocolError::InvalidAnswer(
                        "abstained or unavailable answer must have 0 claims".to_string(),
                    ));
                }
            }
        }
        let visible_ids: HashSet<&str> = self
            .results
            .hits
            .iter()
            .map(|h| h.chunk_id.as_str())
            .collect();
        for claim in &self.claims {
            claim.validate(&visible_ids)?;
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    InvalidInput,
    ScopeRequired,
    ScopeConflict,
    UnknownRelease,
    SnapshotRetired,
    RateLimited,
    Unavailable,
    Forbidden,
    Unauthorized,
    Internal,
    TooLarge,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ErrorResponse {
    pub request_id: RequestId,
    pub code: ErrorCode,
    pub message: String,
    pub retryable: bool,
}

impl ErrorResponse {
    pub fn validate(&self) -> Result<(), ProtocolError> {
        self.request_id.validate()?;
        if self.message.is_empty() || self.message.len() > 256 {
            return Err(ProtocolError::InvalidErrorPayload(
                "error message length must be 1..=256".to_string(),
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Evaluation {
    pub manifest_id: SnapshotId,
    pub judgments_id: SnapshotId,
    pub configuration_id: SnapshotId,
}

impl Evaluation {
    pub fn validate(&self) -> Result<(), ProtocolError> {
        self.manifest_id.validate()?;
        self.judgments_id.validate()?;
        self.configuration_id.validate()?;
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum JobState {
    Queued,
    Running,
    Complete,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Job {
    pub job_id: RequestId,
    pub state: JobState,
}

impl Job {
    pub fn validate(&self) -> Result<(), ProtocolError> {
        self.job_id.validate()
    }
}
