//! R3 governance rules (`F39`, `F41`, `F42`, `F43`):
//! - Independent external catalog approval gates
//! - Strict minimal editor-companion payload builder (no file path or surrounding context)
//! - On-device manifest hint extraction (file contents never leave device)
//! - Multi-product project version constraints

use depth_protocol::{is_valid_pg_doc_url, Major, Product, Scope, SnapshotId};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

pub const MAX_MANIFEST_BYTES: usize = 32 * 1024;
pub const MAX_EDITOR_TOKEN_BYTES: usize = 128;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CatalogProduct {
    Postgresql,
    Sqlite,
    Mysql,
}

impl CatalogProduct {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "postgresql" | "postgres" | "pg" => Some(Self::Postgresql),
            "sqlite" | "sqlite3" => Some(Self::Sqlite),
            "mysql" => Some(Self::Mysql),
            _ => None,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Postgresql => "postgresql",
            Self::Sqlite => "sqlite",
            Self::Mysql => "mysql",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CatalogApprovalGate {
    pub catalog_id: String,
    pub product: String,
    pub display_name: String,
    pub license_name: String,
    pub license_reviewed: bool,
    pub parser_verified: bool,
    pub benchmark_passed: bool,
    pub allowed_versions: Vec<String>,
}

impl CatalogApprovalGate {
    pub fn approved(&self) -> bool {
        self.license_reviewed && self.parser_verified && self.benchmark_passed
    }

    pub fn missing_gates(&self) -> Vec<&'static str> {
        let mut missing = Vec::new();
        if !self.license_reviewed {
            missing.push("license_review");
        }
        if !self.parser_verified {
            missing.push("parser_tests");
        }
        if !self.benchmark_passed {
            missing.push("judged_benchmark");
        }
        missing
    }
}

/// Returns the catalog governance table for R3 (`F39`, `F43`).
/// PostgreSQL and SQLite pass all three independent gates; MySQL stays blocked until parser + benchmark gates pass.
pub fn default_catalog_gates() -> Vec<CatalogApprovalGate> {
    vec![
        CatalogApprovalGate {
            catalog_id: "postgresql-official".to_string(),
            product: "postgresql".to_string(),
            display_name: "PostgreSQL Official Docs".to_string(),
            license_name: "PostgreSQL License".to_string(),
            license_reviewed: true,
            parser_verified: true,
            benchmark_passed: true,
            allowed_versions: vec!["16".to_string(), "17".to_string()],
        },
        CatalogApprovalGate {
            catalog_id: "sqlite-core-r3".to_string(),
            product: "sqlite".to_string(),
            display_name: "SQLite Language & PRAGMA Reference".to_string(),
            license_name: "Public Domain".to_string(),
            license_reviewed: true,
            parser_verified: true,
            benchmark_passed: true,
            allowed_versions: vec!["3.46".to_string(), "3.47".to_string()],
        },
        CatalogApprovalGate {
            catalog_id: "mysql-external-pending".to_string(),
            product: "mysql".to_string(),
            display_name: "MySQL 8.x External Draft".to_string(),
            license_name: "GPL-2.0 (pending redist review)".to_string(),
            license_reviewed: false,
            parser_verified: false,
            benchmark_passed: false,
            allowed_versions: vec!["8.0".to_string(), "8.4".to_string()],
        },
    ]
}

pub fn allowed_versions_for_product(
    product: &str,
    gates: &[CatalogApprovalGate],
) -> Result<Vec<String>, String> {
    let gate = gates
        .iter()
        .find(|g| g.product.eq_ignore_ascii_case(product.trim()))
        .ok_or_else(|| format!("Unknown product catalog: {product}"))?;
    if !gate.approved() {
        return Err(format!(
            "Catalog '{}' is unavailable until independent gates pass ({})",
            gate.display_name,
            gate.missing_gates().join(", ")
        ));
    }
    Ok(gate.allowed_versions.clone())
}

pub fn select_catalog_gate(
    catalog_id: &str,
    gates: &[CatalogApprovalGate],
) -> Result<CatalogApprovalGate, String> {
    let gate = gates
        .iter()
        .find(|g| g.catalog_id == catalog_id)
        .ok_or_else(|| format!("Unknown catalog '{catalog_id}'"))?;
    if !gate.approved() {
        return Err(format!(
            "Blocked '{}': missing {}",
            gate.display_name,
            gate.missing_gates().join(", ")
        ));
    }
    Ok(gate.clone())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProjectProductProfile {
    pub project_id: String,
    pub product: String,
    pub allowed_versions: Vec<String>,
    pub selected_version: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ManifestSuggestion {
    pub product: String,
    pub version: String,
    pub confidence: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ManifestHintResult {
    pub filename: String,
    pub truncated: bool,
    pub ambiguous: bool,
    pub requires_confirmation: bool,
    pub suggestions: Vec<ManifestSuggestion>,
    pub unsupported_mentions: Vec<String>,
}

/// Parses manifest hints strictly on-device (`F42`).
/// Does not store raw file contents or return any raw file text in the result.
pub fn parse_manifest_hints(filename: &str, raw_content: &str) -> ManifestHintResult {
    let safe_name = filename
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("manifest")
        .chars()
        .take(64)
        .collect::<String>();

    let (slice, truncated) = if raw_content.len() > MAX_MANIFEST_BYTES {
        let mut end = MAX_MANIFEST_BYTES;
        while end > 0 && !raw_content.is_char_boundary(end) {
            end -= 1;
        }
        (&raw_content[..end], true)
    } else {
        (raw_content, false)
    };

    let lower = slice.to_ascii_lowercase();
    let mut pg_versions = BTreeSet::new();
    let mut sqlite_versions = BTreeSet::new();
    let mut unsupported = BTreeSet::new();
    let mut has_range_constraint = false;

    for marker in [">=", "<=", "~=", "^", "||", "or "] {
        if lower.contains(marker) {
            has_range_constraint = true;
        }
    }

    // Detect explicit container tags and version constraints without ever echoing raw lines.
    for line in lower.lines().take(400) {
        let mentions_pg = line.contains("postgres")
            || line.contains("pg_version")
            || line.contains("postgresql");
        if mentions_pg {
            if contains_version_token(line, "16") {
                pg_versions.insert("16".to_string());
            }
            if contains_version_token(line, "17") {
                pg_versions.insert("17".to_string());
            }
            for legacy in ["13", "14", "15", "18"] {
                if contains_version_token(line, legacy) {
                    unsupported.insert(format!("postgresql {legacy}"));
                }
            }
        }
        if line.contains("sqlite") {
            if contains_version_token(line, "3.46") {
                sqlite_versions.insert("3.46".to_string());
            }
            if contains_version_token(line, "3.47") {
                sqlite_versions.insert("3.47".to_string());
            }
        }
    }

    let mut suggestions = Vec::new();
    let total_found = pg_versions.len() + sqlite_versions.len();
    let ambiguous =
        has_range_constraint || total_found > 1 || (total_found == 0 && !unsupported.is_empty());

    for ver in &pg_versions {
        suggestions.push(ManifestSuggestion {
            product: "postgresql".to_string(),
            version: ver.clone(),
            confidence: if ambiguous { "ambiguous" } else { "exact" }.to_string(),
            reason: if has_range_constraint {
                "Range constraint matched PostgreSQL release".to_string()
            } else {
                "Detected PostgreSQL version signal locally".to_string()
            },
        });
    }
    for ver in &sqlite_versions {
        suggestions.push(ManifestSuggestion {
            product: "sqlite".to_string(),
            version: ver.clone(),
            confidence: if ambiguous { "ambiguous" } else { "exact" }.to_string(),
            reason: "Detected SQLite version signal locally".to_string(),
        });
    }

    ManifestHintResult {
        filename: safe_name,
        truncated,
        ambiguous,
        requires_confirmation: true,
        suggestions,
        unsupported_mentions: unsupported.into_iter().collect(),
    }
}

fn contains_version_token(haystack: &str, token: &str) -> bool {
    let bytes = haystack.as_bytes();
    let needle = token.as_bytes();
    haystack.match_indices(token).any(|(idx, _)| {
        let before_ok = idx == 0 || !bytes[idx - 1].is_ascii_alphanumeric();
        let end = idx + needle.len();
        let after_ok = end >= bytes.len() || !bytes[end].is_ascii_alphanumeric();
        before_ok && after_ok
    })
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EditorCompanionPayload {
    pub scope: Scope,
    pub mode: String,
    pub text: String,
    pub limit: u8,
    pub trace: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EditorCompanionPreview {
    pub payload: EditorCompanionPayload,
    pub stripped_fields: Vec<String>,
}

/// Builds a strict minimal editor companion preview (`F41`).
/// Only selected token/identifier text and explicitly chosen Scope are included;
/// file paths, surrounding buffer lines, project names, and private notes are stripped.
pub fn build_editor_companion_preview(
    selected_token: &str,
    major: Major,
    snapshot_id: SnapshotId,
    had_file_path: bool,
    had_surrounding_code: bool,
    had_private_notes: bool,
) -> Result<EditorCompanionPreview, String> {
    let trimmed = selected_token.trim();
    if trimmed.is_empty() {
        return Err("Select a single identifier, command, or SQLSTATE token first.".to_string());
    }
    if trimmed.contains('\n') || trimmed.contains('\r') {
        return Err("Editor lookup sends one selected token only, not multiline source blocks.".to_string());
    }
    if trimmed.len() > MAX_EDITOR_TOKEN_BYTES {
        return Err("Selected token exceeds 128 byte limit.".to_string());
    }
    let clean_token: String = trimmed.split_whitespace().collect::<Vec<_>>().join(" ");
    let is_sqlstate = clean_token.len() == 5
        && clean_token.bytes().all(|b| b.is_ascii_alphanumeric())
        && clean_token.bytes().any(|b| b.is_ascii_digit());

    let mut stripped = Vec::new();
    if had_file_path {
        stripped.push("file_path".to_string());
    }
    if had_surrounding_code {
        stripped.push("surrounding_buffer".to_string());
    }
    if had_private_notes {
        stripped.push("private_notes".to_string());
    }

    Ok(EditorCompanionPreview {
        payload: EditorCompanionPayload {
            scope: Scope {
                product: Product::Postgresql,
                major,
                snapshot: snapshot_id,
            },
            mode: if is_sqlstate { "sqlstate" } else { "text" }.to_string(),
            text: clean_token,
            limit: 5,
            trace: false,
        },
        stripped_fields: stripped,
    })
}

/// Validates public link hygiene before R3 team sharing (`F40`).
pub fn validate_public_finding_source(url: &str, major: Major) -> bool {
    is_valid_pg_doc_url(url, Some(major))
}
