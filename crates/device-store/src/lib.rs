//! Local-only SQLite persistence (`contracts/device.sql`), volatile SQLSTATE parsing, and public Markdown handoffs.

use depth_protocol::{
    is_valid_pg_doc_url, is_valid_sha256_hex, is_valid_sqlstate, is_valid_utc_rfc3339, Major,
};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::Path;
use thiserror::Error;

pub const DEVICE_SCHEMA_SQL: &str = include_str!("../../../contracts/device.sql");
pub const DEVICE_MIGRATION_V2_SQL: &str = "
BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS review_run(
 id TEXT PRIMARY KEY NOT NULL,
 target_major TEXT NOT NULL CHECK(target_major IN ('16','17')),
 target_snapshot TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('preview','running','paused','completed','cancelled')),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS review_row(
 run_id TEXT NOT NULL REFERENCES review_run(id) ON DELETE CASCADE,
 decision_id TEXT NOT NULL REFERENCES decision(id) ON DELETE CASCADE,
 ord INTEGER NOT NULL CHECK(ord >= 0),
 question TEXT NOT NULL CHECK(length(question) BETWEEN 1 AND 512),
 mode TEXT NOT NULL CHECK(mode IN ('text','sqlstate')),
 prior_major TEXT NOT NULL CHECK(prior_major IN ('16','17')),
 prior_snapshot TEXT NOT NULL,
 prior_finding TEXT NOT NULL,
 prior_verdict TEXT NOT NULL CHECK(prior_verdict IN ('supported','unsupported','defined','unknown')),
 machine_label TEXT NOT NULL CHECK(machine_label IN ('pending','matching','contradictory','missing','failed')),
 human_status TEXT NOT NULL CHECK(human_status IN ('open','reviewed')),
 new_snapshot TEXT,
 new_finding TEXT,
 new_verdict TEXT CHECK(new_verdict IS NULL OR new_verdict IN ('supported','unsupported','defined','unknown')),
 new_source_url TEXT,
 error_message TEXT,
 updated_at TEXT NOT NULL,
 PRIMARY KEY(run_id, decision_id)
);
PRAGMA user_version = 2;
COMMIT;
";
pub const MAX_LIBRARY_BYTES: u64 = 50 * 1024 * 1024;
pub const MAX_ERROR_PASTE_BYTES: usize = 8 * 1024;
pub const MAX_RECENT_ITEMS: usize = 30;
pub const MAX_REVIEW_BATCH: usize = 10;

#[derive(Debug, Error)]
pub enum DeviceStoreError {
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("validation error: {0}")]
    Validation(String),
    #[error("local library exceeds 50 MB storage limit")]
    StorageLimitExceeded,
    #[error("decision not found")]
    NotFound,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProjectRecord {
    pub id: String,
    pub name: String,
    pub major: String,
    pub changed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EvidenceInput {
    pub chunk_id: String,
    pub heading: String,
    pub source_url: String,
    pub excerpt: String,
    pub start_byte: usize,
    pub end_byte: usize,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CaptureInput {
    pub side: u8,
    pub major: String,
    pub snapshot: String,
    pub captured_at: String,
    pub finding: String,
    pub predicate: Option<String>,
    pub verdict: String,
    pub evidence: Vec<EvidenceInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SaveDecisionInput {
    pub id: String,
    pub save_key: String,
    pub project_id: Option<String>,
    pub prior_id: Option<String>,
    pub title: String,
    pub question: String,
    pub mode: String,
    pub saved_at: String,
    pub captures: Vec<CaptureInput>,
    pub collection_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SavedDecision {
    pub id: String,
    pub save_key: String,
    pub project_id: Option<String>,
    pub prior_id: Option<String>,
    pub title: String,
    pub question: String,
    pub mode: String,
    pub saved_at: String,
    pub captures: Vec<CaptureInput>,
    pub note: Option<String>,
    pub collection_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CollectionRecord {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RecentRecord {
    pub id: String,
    pub query: String,
    pub major: String,
    pub snapshot: String,
    pub searched_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StorageUsage {
    pub used_bytes: u64,
    pub limit_bytes: u64,
    pub decision_count: usize,
    pub recent_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SqlstateExtraction {
    pub truncated: bool,
    pub candidates: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PublicHandoffCapture {
    pub major: String,
    pub heading: String,
    pub source_url: String,
    pub finding: String,
    pub captured_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PublicHandoffInput {
    pub summary_heading: String,
    pub captures: Vec<PublicHandoffCapture>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ReviewRowInput {
    pub decision_id: String,
    pub question: String,
    pub mode: String,
    pub prior_major: String,
    pub prior_snapshot: String,
    pub prior_finding: String,
    pub prior_verdict: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CreateReviewRunInput {
    pub id: String,
    pub target_major: String,
    pub target_snapshot: String,
    pub created_at: String,
    pub rows: Vec<ReviewRowInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ReviewRowRecord {
    pub run_id: String,
    pub decision_id: String,
    pub ord: i64,
    pub question: String,
    pub mode: String,
    pub prior_major: String,
    pub prior_snapshot: String,
    pub prior_finding: String,
    pub prior_verdict: String,
    pub machine_label: String,
    pub human_status: String,
    pub new_snapshot: Option<String>,
    pub new_finding: Option<String>,
    pub new_verdict: Option<String>,
    pub new_source_url: Option<String>,
    pub error_message: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ReviewRunRecord {
    pub id: String,
    pub target_major: String,
    pub target_snapshot: String,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
    pub rows: Vec<ReviewRowRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ReviewRowResultUpdate {
    pub run_id: String,
    pub decision_id: String,
    pub machine_label: String,
    pub new_snapshot: Option<String>,
    pub new_finding: Option<String>,
    pub new_verdict: Option<String>,
    pub new_source_url: Option<String>,
    pub error_message: Option<String>,
    pub updated_at: String,
}

pub struct DeviceStore {
    conn: Connection,
}

impl DeviceStore {
    pub fn open(path: &Path) -> Result<Self, DeviceStoreError> {
        let conn = Connection::open(path)?;
        let user_version: i64 = conn.query_row("PRAGMA user_version;", [], |r| r.get(0))?;
        let backup_path = if user_version == 1 && path.exists() {
            let bak = path.with_extension("v1.bak");
            let _ = std::fs::copy(path, &bak);
            Some(bak)
        } else {
            None
        };
        let store = Self::init_conn(conn)?;
        if let Some(bak) = backup_path {
            let _ = std::fs::remove_file(bak);
        }
        Ok(store)
    }

    pub fn open_in_memory() -> Result<Self, DeviceStoreError> {
        let conn = Connection::open_in_memory()?;
        Self::init_conn(conn)
    }

    fn init_conn(conn: Connection) -> Result<Self, DeviceStoreError> {
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        let mut user_version: i64 = conn.query_row("PRAGMA user_version;", [], |r| r.get(0))?;
        if user_version == 0 {
            conn.execute_batch(DEVICE_SCHEMA_SQL)?;
            user_version = 1;
        }
        if user_version < 2 {
            conn.execute_batch(DEVICE_MIGRATION_V2_SQL)?;
        }
        // Never resume background upload runs automatically after client restart (AT-F31)
        conn.execute(
            "UPDATE review_run SET status = 'paused' WHERE status = 'running'",
            [],
        )?;
        let fk_violations: Vec<String> = conn
            .prepare("PRAGMA foreign_key_check;")?
            .query_map([], |r| r.get::<_, String>(0))?
            .collect::<Result<_, _>>()?;
        if !fk_violations.is_empty() {
            return Err(DeviceStoreError::Validation(
                "device database failed foreign key check".to_string(),
            ));
        }
        Ok(Self { conn })
    }

    pub fn db_size_bytes(&self) -> Result<u64, DeviceStoreError> {
        let page_count: i64 = self.conn.query_row("PRAGMA page_count;", [], |r| r.get(0))?;
        let page_size: i64 = self.conn.query_row("PRAGMA page_size;", [], |r| r.get(0))?;
        Ok((page_count.max(0) as u64) * (page_size.max(0) as u64))
    }

    pub fn storage_usage(&self) -> Result<StorageUsage, DeviceStoreError> {
        let used_bytes = self.db_size_bytes()?;
        let decision_count: i64 =
            self.conn
                .query_row("SELECT COUNT(*) FROM decision", [], |r| r.get(0))?;
        let recent_count: i64 =
            self.conn
                .query_row("SELECT COUNT(*) FROM recent", [], |r| r.get(0))?;
        Ok(StorageUsage {
            used_bytes,
            limit_bytes: MAX_LIBRARY_BYTES,
            decision_count: decision_count.max(0) as usize,
            recent_count: recent_count.max(0) as usize,
        })
    }

    pub fn upsert_project(&mut self, project: &ProjectRecord) -> Result<(), DeviceStoreError> {
        if project.name.is_empty() || project.name.len() > 80 {
            return Err(DeviceStoreError::Validation("invalid project name".to_string()));
        }
        if Major::parse(&project.major).is_none() {
            return Err(DeviceStoreError::Validation("invalid project major".to_string()));
        }
        if !is_valid_utc_rfc3339(&project.changed_at) {
            return Err(DeviceStoreError::Validation("invalid timestamp".to_string()));
        }
        self.conn.execute(
            "INSERT INTO project (id, name, major, changed_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, major = excluded.major, changed_at = excluded.changed_at",
            params![project.id, project.name, project.major, project.changed_at],
        )?;
        Ok(())
    }

    pub fn list_projects(&self) -> Result<Vec<ProjectRecord>, DeviceStoreError> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, name, major, changed_at FROM project ORDER BY changed_at DESC, id ASC")?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ProjectRecord {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    major: r.get(2)?,
                    changed_at: r.get(3)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn delete_project(&mut self, project_id: &str) -> Result<(), DeviceStoreError> {
        self.conn
            .execute("DELETE FROM project WHERE id = ?1", params![project_id])?;
        Ok(())
    }

    pub fn create_collection(&mut self, id: &str, name: &str) -> Result<(), DeviceStoreError> {
        if name.is_empty() || name.len() > 80 {
            return Err(DeviceStoreError::Validation("invalid collection name".to_string()));
        }
        self.conn.execute(
            "INSERT OR IGNORE INTO collection (id, name) VALUES (?1, ?2)",
            params![id, name],
        )?;
        Ok(())
    }

    pub fn list_collections(&self) -> Result<Vec<CollectionRecord>, DeviceStoreError> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, name FROM collection ORDER BY name ASC, id ASC")?;
        let rows = stmt
            .query_map([], |r| {
                Ok(CollectionRecord {
                    id: r.get(0)?,
                    name: r.get(1)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Saves a decision, 1 or 2 captures, validated evidence, and collection memberships inside `BEGIN IMMEDIATE`.
    /// Retrying the same `save_key` returns the existing saved decision idempotently.
    pub fn save_decision(&mut self, input: &SaveDecisionInput) -> Result<SavedDecision, DeviceStoreError> {
        if self.db_size_bytes()? >= MAX_LIBRARY_BYTES {
            return Err(DeviceStoreError::StorageLimitExceeded);
        }

        if let Some(existing_id) = self
            .conn
            .query_row(
                "SELECT id FROM decision WHERE save_key = ?1",
                params![input.save_key],
                |r| r.get::<_, String>(0),
            )
            .optional()?
        {
            return self.get_decision(&existing_id);
        }

        if input.title.is_empty() || input.title.len() > 120 {
            return Err(DeviceStoreError::Validation("invalid decision title".to_string()));
        }
        if input.question.is_empty() || input.question.len() > 512 {
            return Err(DeviceStoreError::Validation("invalid decision question".to_string()));
        }
        if !matches!(input.mode.as_str(), "text" | "sqlstate") {
            return Err(DeviceStoreError::Validation("invalid mode".to_string()));
        }
        if input.mode == "sqlstate" && !is_valid_sqlstate(&input.question) {
            return Err(DeviceStoreError::Validation(
                "sqlstate decision requires 5 uppercase ASCII chars".to_string(),
            ));
        }
        if !is_valid_utc_rfc3339(&input.saved_at) {
            return Err(DeviceStoreError::Validation("invalid saved_at".to_string()));
        }
        if input.captures.is_empty() || input.captures.len() > 2 {
            return Err(DeviceStoreError::Validation(
                "decision must include 1 or 2 captures".to_string(),
            ));
        }

        for cap in &input.captures {
            let major = Major::parse(&cap.major)
                .ok_or_else(|| DeviceStoreError::Validation("invalid capture major".to_string()))?;
            if !is_valid_utc_rfc3339(&cap.captured_at) {
                return Err(DeviceStoreError::Validation("invalid capture timestamp".to_string()));
            }
            if cap.evidence.is_empty() {
                return Err(DeviceStoreError::Validation(
                    "capture requires at least one evidence passage".to_string(),
                ));
            }
            for ev in &cap.evidence {
                if !is_valid_pg_doc_url(&ev.source_url, Some(major)) {
                    return Err(DeviceStoreError::Validation(
                        "evidence source_url does not match capture major".to_string(),
                    ));
                }
                if ev.end_byte <= ev.start_byte || ev.excerpt.is_empty() || ev.excerpt.len() > 4096 {
                    return Err(DeviceStoreError::Validation("invalid evidence range or excerpt".to_string()));
                }
                if !is_valid_sha256_hex(&ev.sha256) {
                    return Err(DeviceStoreError::Validation("invalid evidence sha256".to_string()));
                }
            }
        }

        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;

        tx.execute(
            "INSERT INTO decision (id, save_key, project_id, prior_id, title, question, mode, saved_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                input.id,
                input.save_key,
                input.project_id,
                input.prior_id,
                input.title,
                input.question,
                input.mode,
                input.saved_at,
            ],
        )?;

        for cap in &input.captures {
            tx.execute(
                "INSERT INTO capture (decision_id, side, major, snapshot, captured_at, finding, predicate, verdict)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    input.id,
                    i64::from(cap.side),
                    cap.major,
                    cap.snapshot,
                    cap.captured_at,
                    cap.finding,
                    cap.predicate,
                    cap.verdict,
                ],
            )?;
            for ev in &cap.evidence {
                tx.execute(
                    "INSERT INTO evidence (decision_id, side, chunk_id, heading, source_url, excerpt, start_byte, end_byte, sha256)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                    params![
                        input.id,
                        i64::from(cap.side),
                        ev.chunk_id,
                        ev.heading,
                        ev.source_url,
                        ev.excerpt,
                        ev.start_byte as i64,
                        ev.end_byte as i64,
                        ev.sha256,
                    ],
                )?;
            }
        }

        for cid in &input.collection_ids {
            tx.execute(
                "INSERT OR IGNORE INTO membership (collection_id, decision_id) VALUES (?1, ?2)",
                params![cid, input.id],
            )?;
        }

        tx.commit()?;
        self.get_decision(&input.id)
    }

    pub fn get_decision(&self, decision_id: &str) -> Result<SavedDecision, DeviceStoreError> {
        let row = self
            .conn
            .query_row(
                "SELECT id, save_key, project_id, prior_id, title, question, mode, saved_at FROM decision WHERE id = ?1",
                params![decision_id],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, Option<String>>(2)?,
                        r.get::<_, Option<String>>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                        r.get::<_, String>(6)?,
                        r.get::<_, String>(7)?,
                    ))
                },
            )
            .optional()?
            .ok_or(DeviceStoreError::NotFound)?;

        let mut cap_stmt = self.conn.prepare(
            "SELECT side, major, snapshot, captured_at, finding, predicate, verdict
             FROM capture WHERE decision_id = ?1 ORDER BY side ASC",
        )?;
        let cap_rows = cap_stmt
            .query_map(params![decision_id], |r| {
                Ok((
                    r.get::<_, i64>(0)? as u8,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, String>(6)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut captures = Vec::with_capacity(cap_rows.len());
        for (side, major, snapshot, captured_at, finding, predicate, verdict) in cap_rows {
            let mut ev_stmt = self.conn.prepare(
                "SELECT chunk_id, heading, source_url, excerpt, start_byte, end_byte, sha256
                 FROM evidence WHERE decision_id = ?1 AND side = ?2 ORDER BY rowid ASC",
            )?;
            let evidence = ev_stmt
                .query_map(params![decision_id, i64::from(side)], |r| {
                    Ok(EvidenceInput {
                        chunk_id: r.get(0)?,
                        heading: r.get(1)?,
                        source_url: r.get(2)?,
                        excerpt: r.get(3)?,
                        start_byte: r.get::<_, i64>(4)? as usize,
                        end_byte: r.get::<_, i64>(5)? as usize,
                        sha256: r.get(6)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;

            captures.push(CaptureInput {
                side,
                major,
                snapshot,
                captured_at,
                finding,
                predicate,
                verdict,
                evidence,
            });
        }

        let note: Option<String> = self
            .conn
            .query_row(
                "SELECT body FROM note WHERE decision_id = ?1",
                params![decision_id],
                |r| r.get(0),
            )
            .optional()?;

        let mut mem_stmt = self
            .conn
            .prepare("SELECT collection_id FROM membership WHERE decision_id = ?1 ORDER BY collection_id ASC")?;
        let collection_ids = mem_stmt
            .query_map(params![decision_id], |r| r.get(0))?
            .collect::<Result<Vec<String>, _>>()?;

        Ok(SavedDecision {
            id: row.0,
            save_key: row.1,
            project_id: row.2,
            prior_id: row.3,
            title: row.4,
            question: row.5,
            mode: row.6,
            saved_at: row.7,
            captures,
            note,
            collection_ids,
        })
    }

    pub fn update_decision_title(
        &mut self,
        decision_id: &str,
        title: &str,
    ) -> Result<(), DeviceStoreError> {
        if title.is_empty() || title.len() > 120 {
            return Err(DeviceStoreError::Validation("invalid title".to_string()));
        }
        let updated = self.conn.execute(
            "UPDATE decision SET title = ?2 WHERE id = ?1",
            params![decision_id, title],
        )?;
        if updated == 0 {
            return Err(DeviceStoreError::NotFound);
        }
        Ok(())
    }

    pub fn set_note(
        &mut self,
        decision_id: &str,
        body: &str,
        updated_at: &str,
    ) -> Result<(), DeviceStoreError> {
        if body.len() > 4000 {
            return Err(DeviceStoreError::Validation("note exceeds 4000 chars".to_string()));
        }
        if !is_valid_utc_rfc3339(updated_at) {
            return Err(DeviceStoreError::Validation("invalid updated_at".to_string()));
        }
        self.conn.execute(
            "INSERT INTO note (decision_id, body, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(decision_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at",
            params![decision_id, body, updated_at],
        )?;
        Ok(())
    }

    pub fn set_membership(
        &mut self,
        collection_id: &str,
        decision_id: &str,
        member: bool,
    ) -> Result<(), DeviceStoreError> {
        if member {
            self.conn.execute(
                "INSERT OR IGNORE INTO membership (collection_id, decision_id) VALUES (?1, ?2)",
                params![collection_id, decision_id],
            )?;
        } else {
            self.conn.execute(
                "DELETE FROM membership WHERE collection_id = ?1 AND decision_id = ?2",
                params![collection_id, decision_id],
            )?;
        }
        Ok(())
    }

    pub fn delete_decision(&mut self, decision_id: &str) -> Result<(), DeviceStoreError> {
        self.conn
            .execute("DELETE FROM decision WHERE id = ?1", params![decision_id])?;
        Ok(())
    }

    /// Searches saved decisions locally using escaped LIKE predicates on title and evidence excerpts (`DATABASE.md`).
    pub fn search_decisions(
        &self,
        text_filter: Option<&str>,
        major_filter: Option<&str>,
        collection_id: Option<&str>,
        project_id: Option<&str>,
    ) -> Result<Vec<SavedDecision>, DeviceStoreError> {
        let escaped = text_filter
            .map(|t| t.trim())
            .filter(|t| !t.is_empty())
            .map(|t| {
                let esc = t
                    .replace('\\', "\\\\")
                    .replace('%', "\\%")
                    .replace('_', "\\_");
                format!("%{esc}%")
            });

        let mut stmt = self.conn.prepare(
            "SELECT d.id FROM decision d
             WHERE (?1 IS NULL OR d.title LIKE ?1 ESCAPE '\\' OR EXISTS (
                 SELECT 1 FROM evidence e WHERE e.decision_id = d.id AND e.excerpt LIKE ?1 ESCAPE '\\'
             ))
             AND (?2 IS NULL OR EXISTS (
                 SELECT 1 FROM capture c WHERE c.decision_id = d.id AND c.major = ?2
             ))
             AND (?3 IS NULL OR EXISTS (
                 SELECT 1 FROM membership m WHERE m.decision_id = d.id AND m.collection_id = ?3
             ))
             AND (?4 IS NULL OR d.project_id = ?4)
             ORDER BY d.saved_at DESC, d.id ASC",
        )?;

        let ids = stmt
            .query_map(params![escaped, major_filter, collection_id, project_id], |r| {
                r.get::<_, String>(0)
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut out = Vec::with_capacity(ids.len());
        for id in ids {
            out.push(self.get_decision(&id)?);
        }
        Ok(out)
    }

    pub fn record_recent(
        &mut self,
        recent: &RecentRecord,
        history_enabled: bool,
        private_mode: bool,
    ) -> Result<(), DeviceStoreError> {
        if !history_enabled || private_mode {
            return Ok(());
        }
        if recent.query.is_empty() || recent.query.len() > 512 {
            return Err(DeviceStoreError::Validation("invalid recent query".to_string()));
        }
        self.conn.execute(
            "INSERT OR REPLACE INTO recent (id, query, major, snapshot, searched_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                recent.id,
                recent.query,
                recent.major,
                recent.snapshot,
                recent.searched_at,
            ],
        )?;
        self.conn.execute(
            "DELETE FROM recent WHERE id NOT IN (
                SELECT id FROM recent ORDER BY searched_at DESC, id ASC LIMIT ?1
             )",
            params![MAX_RECENT_ITEMS as i64],
        )?;
        Ok(())
    }

    pub fn list_recents(&self) -> Result<Vec<RecentRecord>, DeviceStoreError> {
        let mut stmt = self.conn.prepare(
            "SELECT id, query, major, snapshot, searched_at FROM recent ORDER BY searched_at DESC, id ASC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(RecentRecord {
                    id: r.get(0)?,
                    query: r.get(1)?,
                    major: r.get(2)?,
                    snapshot: r.get(3)?,
                    searched_at: r.get(4)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn clear_recents(&mut self) -> Result<(), DeviceStoreError> {
        self.conn.execute("DELETE FROM recent", [])?;
        Ok(())
    }

    pub fn set_preference(&mut self, key: &str, value: &str) -> Result<(), DeviceStoreError> {
        self.conn.execute(
            "INSERT INTO preference (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn get_preference(&self, key: &str) -> Result<Option<String>, DeviceStoreError> {
        Ok(self
            .conn
            .query_row(
                "SELECT value FROM preference WHERE key = ?1",
                params![key],
                |r| r.get(0),
            )
            .optional()?)
    }

    /// Erases all user records inside `BEGIN IMMEDIATE` leaving a clean schema (`F25`).
    pub fn erase_all(&mut self) -> Result<(), DeviceStoreError> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute_batch(
            "DELETE FROM review_row;
             DELETE FROM review_run;
             DELETE FROM membership;
             DELETE FROM collection;
             DELETE FROM note;
             DELETE FROM evidence;
             DELETE FROM capture;
             DELETE FROM decision;
             DELETE FROM project;
             DELETE FROM recent;
             DELETE FROM preference;",
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Creates a persisted R2 upgrade review batch capped at 10 rows (`F29`, `AT-F29`).
    pub fn create_review_run(
        &mut self,
        input: &CreateReviewRunInput,
    ) -> Result<ReviewRunRecord, DeviceStoreError> {
        if self.db_size_bytes()? >= MAX_LIBRARY_BYTES {
            return Err(DeviceStoreError::StorageLimitExceeded);
        }
        if Major::parse(&input.target_major).is_none() || input.target_snapshot.trim().is_empty() {
            return Err(DeviceStoreError::Validation("invalid review target scope".to_string()));
        }
        if !is_valid_utc_rfc3339(&input.created_at) {
            return Err(DeviceStoreError::Validation("invalid created_at".to_string()));
        }
        if input.rows.is_empty() || input.rows.len() > MAX_REVIEW_BATCH {
            return Err(DeviceStoreError::Validation(format!(
                "review batch must contain 1..={MAX_REVIEW_BATCH} items"
            )));
        }

        let mut seen_decisions = HashSet::new();
        for row in &input.rows {
            if Major::parse(&row.prior_major).is_none() {
                return Err(DeviceStoreError::Validation("invalid prior_major".to_string()));
            }
            if row.question.is_empty() || row.question.len() > 512 {
                return Err(DeviceStoreError::Validation("invalid review row question".to_string()));
            }
            if !matches!(row.mode.as_str(), "text" | "sqlstate") {
                return Err(DeviceStoreError::Validation("invalid review row mode".to_string()));
            }
            if !matches!(
                row.prior_verdict.as_str(),
                "supported" | "unsupported" | "defined" | "unknown"
            ) {
                return Err(DeviceStoreError::Validation("invalid prior_verdict".to_string()));
            }
            if !seen_decisions.insert(row.decision_id.as_str()) {
                return Err(DeviceStoreError::Validation("duplicate decision in review run".to_string()));
            }
        }

        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute(
            "INSERT INTO review_run (id, target_major, target_snapshot, status, created_at, updated_at)
             VALUES (?1, ?2, ?3, 'running', ?4, ?4)",
            params![input.id, input.target_major, input.target_snapshot, input.created_at],
        )?;
        for (ord, row) in input.rows.iter().enumerate() {
            tx.execute(
                "INSERT INTO review_row
                 (run_id, decision_id, ord, question, mode, prior_major, prior_snapshot, prior_finding, prior_verdict,
                  machine_label, human_status, new_snapshot, new_finding, new_verdict, new_source_url, error_message, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'pending', 'open', NULL, NULL, NULL, NULL, NULL, ?10)",
                params![
                    input.id,
                    row.decision_id,
                    ord as i64,
                    row.question,
                    row.mode,
                    row.prior_major,
                    row.prior_snapshot,
                    row.prior_finding,
                    row.prior_verdict,
                    input.created_at,
                ],
            )?;
        }
        tx.commit()?;
        self.get_review_run(&input.id)
    }

    pub fn get_review_run(&self, run_id: &str) -> Result<ReviewRunRecord, DeviceStoreError> {
        let mut run = self
            .conn
            .query_row(
                "SELECT id, target_major, target_snapshot, status, created_at, updated_at
                 FROM review_run WHERE id = ?1",
                params![run_id],
                |r| {
                    Ok(ReviewRunRecord {
                        id: r.get(0)?,
                        target_major: r.get(1)?,
                        target_snapshot: r.get(2)?,
                        status: r.get(3)?,
                        created_at: r.get(4)?,
                        updated_at: r.get(5)?,
                        rows: Vec::new(),
                    })
                },
            )
            .optional()?
            .ok_or(DeviceStoreError::NotFound)?;

        let mut stmt = self.conn.prepare(
            "SELECT run_id, decision_id, ord, question, mode, prior_major, prior_snapshot, prior_finding,
                    prior_verdict, machine_label, human_status, new_snapshot, new_finding, new_verdict,
                    new_source_url, error_message, updated_at
             FROM review_row WHERE run_id = ?1 ORDER BY ord ASC",
        )?;
        run.rows = stmt
            .query_map(params![run_id], |r| {
                Ok(ReviewRowRecord {
                    run_id: r.get(0)?,
                    decision_id: r.get(1)?,
                    ord: r.get(2)?,
                    question: r.get(3)?,
                    mode: r.get(4)?,
                    prior_major: r.get(5)?,
                    prior_snapshot: r.get(6)?,
                    prior_finding: r.get(7)?,
                    prior_verdict: r.get(8)?,
                    machine_label: r.get(9)?,
                    human_status: r.get(10)?,
                    new_snapshot: r.get(11)?,
                    new_finding: r.get(12)?,
                    new_verdict: r.get(13)?,
                    new_source_url: r.get(14)?,
                    error_message: r.get(15)?,
                    updated_at: r.get(16)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(run)
    }

    pub fn list_review_runs(&self) -> Result<Vec<ReviewRunRecord>, DeviceStoreError> {
        let mut stmt = self
            .conn
            .prepare("SELECT id FROM review_run ORDER BY updated_at DESC, id ASC")?;
        let ids = stmt
            .query_map([], |r| r.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?;
        let mut runs = Vec::with_capacity(ids.len());
        for id in ids {
            runs.push(self.get_review_run(&id)?);
        }
        Ok(runs)
    }

    pub fn update_review_row_result(
        &mut self,
        upd: &ReviewRowResultUpdate,
    ) -> Result<(), DeviceStoreError> {
        if !matches!(
            upd.machine_label.as_str(),
            "pending" | "matching" | "contradictory" | "missing" | "failed"
        ) {
            return Err(DeviceStoreError::Validation("invalid machine_label".to_string()));
        }
        if let Some(ref v) = upd.new_verdict {
            if !matches!(v.as_str(), "supported" | "unsupported" | "defined" | "unknown") {
                return Err(DeviceStoreError::Validation("invalid new_verdict".to_string()));
            }
        }
        if let Some(ref url) = upd.new_source_url {
            if !is_valid_pg_doc_url(url, None) {
                return Err(DeviceStoreError::Validation("invalid new_source_url".to_string()));
            }
        }
        if !is_valid_utc_rfc3339(&upd.updated_at) {
            return Err(DeviceStoreError::Validation("invalid updated_at".to_string()));
        }
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let changed = tx.execute(
            "UPDATE review_row
             SET machine_label = ?3, new_snapshot = ?4, new_finding = ?5, new_verdict = ?6,
                 new_source_url = ?7, error_message = ?8, updated_at = ?9
             WHERE run_id = ?1 AND decision_id = ?2",
            params![
                upd.run_id,
                upd.decision_id,
                upd.machine_label,
                upd.new_snapshot,
                upd.new_finding,
                upd.new_verdict,
                upd.new_source_url,
                upd.error_message,
                upd.updated_at,
            ],
        )?;
        if changed == 0 {
            return Err(DeviceStoreError::NotFound);
        }
        tx.execute(
            "UPDATE review_run SET updated_at = ?2 WHERE id = ?1",
            params![upd.run_id, upd.updated_at],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn set_review_row_human_status(
        &mut self,
        run_id: &str,
        decision_id: &str,
        human_status: &str,
        updated_at: &str,
    ) -> Result<(), DeviceStoreError> {
        if !matches!(human_status, "open" | "reviewed") {
            return Err(DeviceStoreError::Validation("invalid human_status".to_string()));
        }
        if !is_valid_utc_rfc3339(updated_at) {
            return Err(DeviceStoreError::Validation("invalid updated_at".to_string()));
        }
        let changed = self.conn.execute(
            "UPDATE review_row SET human_status = ?3, updated_at = ?4
             WHERE run_id = ?1 AND decision_id = ?2",
            params![run_id, decision_id, human_status, updated_at],
        )?;
        if changed == 0 {
            return Err(DeviceStoreError::NotFound);
        }
        Ok(())
    }

    pub fn set_review_run_status(
        &mut self,
        run_id: &str,
        status: &str,
        updated_at: &str,
    ) -> Result<(), DeviceStoreError> {
        if !matches!(status, "preview" | "running" | "paused" | "completed" | "cancelled") {
            return Err(DeviceStoreError::Validation("invalid review run status".to_string()));
        }
        if !is_valid_utc_rfc3339(updated_at) {
            return Err(DeviceStoreError::Validation("invalid updated_at".to_string()));
        }
        let changed = self.conn.execute(
            "UPDATE review_run SET status = ?2, updated_at = ?3 WHERE id = ?1",
            params![run_id, status, updated_at],
        )?;
        if changed == 0 {
            return Err(DeviceStoreError::NotFound);
        }
        Ok(())
    }
}

fn label_export_priority(label: &str) -> u8 {
    match label {
        "failed" => 0,
        "contradictory" => 1,
        "missing" => 2,
        "pending" => 3,
        "matching" => 4,
        _ => 5,
    }
}

/// Builds a public-only upgrade checklist Markdown export ordering open and failed rows first (`F32`, `AT-F32`).
pub fn build_public_upgrade_checklist_markdown(
    run: &ReviewRunRecord,
) -> Result<String, DeviceStoreError> {
    if Major::parse(&run.target_major).is_none() {
        return Err(DeviceStoreError::Validation("invalid target_major".to_string()));
    }
    let mut rows = run.rows.clone();
    rows.sort_by(|a, b| {
        let a_open = u8::from(a.human_status != "open");
        let b_open = u8::from(b.human_status != "open");
        a_open
            .cmp(&b_open)
            .then_with(|| label_export_priority(&a.machine_label).cmp(&label_export_priority(&b.machine_label)))
            .then_with(|| a.ord.cmp(&b.ord))
    });

    let need_review = rows
        .iter()
        .filter(|r| matches!(r.machine_label.as_str(), "contradictory" | "missing"))
        .count();
    let failed = rows.iter().filter(|r| r.machine_label == "failed").count();

    let mut md = format!(
        "## Upgrade checklist: PostgreSQL {} ({})\n\nStatus: {need_review} need review · {failed} lookup failed\n",
        run.target_major, run.target_snapshot
    );
    for row in rows {
        if let Some(ref url) = row.new_source_url {
            if !is_valid_pg_doc_url(url, None) {
                return Err(DeviceStoreError::Validation("invalid checklist URL".to_string()));
            }
        }
        let status_tag = format!("[{} · {}]", row.human_status, row.machine_label);
        let evidence_line = if let Some(ref err) = row.error_message {
            format!("Lookup error: {err}")
        } else if let (Some(ref finding), Some(ref url)) = (&row.new_finding, &row.new_source_url) {
            format!("{finding} — {url}")
        } else {
            format!("Prior PostgreSQL {} ({}): {}", row.prior_major, row.prior_snapshot, row.prior_finding)
        };
        md.push_str(&format!(
            "\n- {} **{}** ({} -> {})\n  {}\n",
            status_tag, row.question, row.prior_major, run.target_major, evidence_line
        ));
    }
    Ok(md)
}

/// Extracts candidate 5-character SQLSTATE codes locally from at most 8 KiB of volatile paste input (`F16`, `F17`).
/// Never logs or persists input.
pub fn extract_sqlstate_candidates(raw_paste: &str) -> SqlstateExtraction {
    let (slice, truncated) = if raw_paste.len() > MAX_ERROR_PASTE_BYTES {
        let mut end = MAX_ERROR_PASTE_BYTES;
        while end > 0 && !raw_paste.is_char_boundary(end) {
            end -= 1;
        }
        (&raw_paste[..end], true)
    } else {
        (raw_paste, false)
    };

    let mut seen = HashSet::new();
    let mut candidates = Vec::new();
    let tokens: Vec<&str> = slice
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|s| !s.is_empty())
        .collect();

    // Pass 1: SQLSTATE-prefixed tokens (prioritized order)
    for (idx, tok) in tokens.iter().enumerate() {
        if tok.eq_ignore_ascii_case("sqlstate") {
            if let Some(next) = tokens.get(idx + 1) {
                let upper = next.to_ascii_uppercase();
                if is_valid_sqlstate(&upper) && seen.insert(upper.clone()) {
                    candidates.push(upper);
                }
            }
        }
    }

    // Pass 2: Standalone 5-char tokens containing at least one digit (avoids ordinary English 5-letter words)
    for tok in &tokens {
        let upper = tok.to_ascii_uppercase();
        if is_valid_sqlstate(&upper)
            && upper.bytes().any(|b| b.is_ascii_digit())
            && seen.insert(upper.clone())
        {
            candidates.push(upper);
        }
    }

    SqlstateExtraction {
        truncated,
        candidates,
    }
}

/// Builds a public-only Markdown handoff from an explicit allowlist (`F19`).
/// Private titles, notes, project labels, and raw error pastes are structurally excluded.
pub fn build_public_handoff_markdown(input: &PublicHandoffInput) -> Result<String, DeviceStoreError> {
    if input.captures.is_empty() {
        return Err(DeviceStoreError::Validation(
            "handoff requires at least one capture".to_string(),
        ));
    }
    let mut lines = Vec::new();
    lines.push(format!("# Review note · {}", input.summary_heading.trim()));
    lines.push(String::new());
    for cap in &input.captures {
        let major = Major::parse(&cap.major)
            .ok_or_else(|| DeviceStoreError::Validation("invalid handoff major".to_string()))?;
        if !is_valid_pg_doc_url(&cap.source_url, Some(major)) {
            return Err(DeviceStoreError::Validation(
                "handoff URL failed PostgreSQL allowlist check".to_string(),
            ));
        }
        lines.push(format!(
            "- **PostgreSQL {}** · {} ([{}]({}))",
            cap.major, cap.finding, cap.heading, cap.source_url
        ));
    }
    if let Some(first) = input.captures.first() {
        lines.push(String::new());
        lines.push(format!(
            "Evidence captured {}. Public documentation excerpt only.",
            first.captured_at
        ));
    }
    Ok(lines.join("\n"))
}
