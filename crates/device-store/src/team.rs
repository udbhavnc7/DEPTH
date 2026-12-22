//! Isolated R3 Team Workspace store (`F40`, `T22`).
//! Kept strictly separate from anonymous R1 endpoints and from private device notes.
//! Enforces membership, consent, tenant isolation, revocation, audit logging, and deletion.

use depth_protocol::{is_valid_identifier, is_valid_pg_doc_url, is_valid_utc_rfc3339, Major};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use thiserror::Error;

const TEAM_SCHEMA_SQL: &str = "
BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS team_space(
 id TEXT PRIMARY KEY NOT NULL,
 tenant_id TEXT NOT NULL,
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 retention_days INTEGER NOT NULL CHECK(retention_days BETWEEN 1 AND 3650),
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS team_member(
 space_id TEXT NOT NULL REFERENCES team_space(id) ON DELETE CASCADE,
 member_id TEXT NOT NULL,
 tenant_id TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('owner','editor','viewer')),
 status TEXT NOT NULL CHECK(status IN ('active','revoked')),
 added_at TEXT NOT NULL,
 revoked_at TEXT,
 PRIMARY KEY(space_id, member_id)
);
CREATE TABLE IF NOT EXISTS team_consent(
 space_id TEXT NOT NULL REFERENCES team_space(id) ON DELETE CASCADE,
 member_id TEXT NOT NULL,
 policy_version TEXT NOT NULL,
 consented_at TEXT NOT NULL,
 PRIMARY KEY(space_id, member_id)
);
CREATE TABLE IF NOT EXISTS team_finding(
 record_id TEXT PRIMARY KEY NOT NULL,
 space_id TEXT NOT NULL REFERENCES team_space(id) ON DELETE CASCADE,
 tenant_id TEXT NOT NULL,
 author_member_id TEXT NOT NULL,
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
 major TEXT NOT NULL CHECK(major IN ('16','17')),
 snapshot TEXT NOT NULL,
 finding_label TEXT NOT NULL,
 excerpt TEXT NOT NULL,
 source_url TEXT NOT NULL,
 captured_at TEXT NOT NULL,
 published_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS team_audit(
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 space_id TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 action TEXT NOT NULL,
 target_id TEXT NOT NULL,
 outcome TEXT NOT NULL CHECK(outcome IN ('allowed','denied')),
 occurred_at TEXT NOT NULL
);
PRAGMA user_version = 1;
COMMIT;
";

#[derive(Debug, Error)]
pub enum TeamStoreError {
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("validation error: {0}")]
    Validation(String),
    #[error("access denied: {0}")]
    AccessDenied(String),
    #[error("team consent required before publishing")]
    ConsentRequired,
    #[error("team record not found")]
    NotFound,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TeamRole {
    Owner,
    Editor,
    Viewer,
}

impl TeamRole {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Editor => "editor",
            Self::Viewer => "viewer",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "owner" => Some(Self::Owner),
            "editor" => Some(Self::Editor),
            "viewer" => Some(Self::Viewer),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CreateSpaceInput {
    pub space_id: String,
    pub tenant_id: String,
    pub name: String,
    pub owner_member_id: String,
    pub retention_days: u32,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TeamSpaceRecord {
    pub space_id: String,
    pub tenant_id: String,
    pub name: String,
    pub retention_days: u32,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TeamMemberRecord {
    pub space_id: String,
    pub member_id: String,
    pub tenant_id: String,
    pub role: TeamRole,
    pub status: String,
    pub added_at: String,
    pub revoked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PublishTeamFindingInput {
    pub record_id: String,
    pub space_id: String,
    pub title: String,
    pub major: String,
    pub snapshot: String,
    pub finding_label: String,
    pub excerpt: String,
    pub source_url: String,
    pub captured_at: String,
    pub published_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TeamFindingRecord {
    pub record_id: String,
    pub space_id: String,
    pub tenant_id: String,
    pub author_member_id: String,
    pub title: String,
    pub major: String,
    pub snapshot: String,
    pub finding_label: String,
    pub excerpt: String,
    pub source_url: String,
    pub captured_at: String,
    pub published_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TeamAuditRecord {
    pub seq: i64,
    pub space_id: String,
    pub actor_id: String,
    pub action: String,
    pub target_id: String,
    pub outcome: String,
    pub occurred_at: String,
}

pub struct TeamStore {
    conn: Connection,
}

impl TeamStore {
    pub fn open_in_memory() -> Result<Self, TeamStoreError> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        conn.execute_batch(TEAM_SCHEMA_SQL)?;
        Ok(Self { conn })
    }

    pub fn open(path: &std::path::Path) -> Result<Self, TeamStoreError> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                let _ = std::fs::create_dir_all(parent);
            }
        }
        let conn = Connection::open(path)?;
        conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;")?;
        conn.execute_batch(TEAM_SCHEMA_SQL)?;
        Ok(Self { conn })
    }

    pub fn create_space(&mut self, input: &CreateSpaceInput) -> Result<TeamSpaceRecord, TeamStoreError> {
        if !is_valid_identifier(&input.space_id)
            || !is_valid_identifier(&input.tenant_id)
            || !is_valid_identifier(&input.owner_member_id)
        {
            return Err(TeamStoreError::Validation(
                "invalid space, tenant, or owner identifier".to_string(),
            ));
        }
        if input.name.trim().is_empty() || input.name.len() > 80 {
            return Err(TeamStoreError::Validation("invalid space name".to_string()));
        }
        if !(1..=3650).contains(&input.retention_days) {
            return Err(TeamStoreError::Validation(
                "retention_days must be between 1 and 3650".to_string(),
            ));
        }
        if !is_valid_utc_rfc3339(&input.created_at) {
            return Err(TeamStoreError::Validation("invalid created_at timestamp".to_string()));
        }
        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT INTO team_space (id, tenant_id, name, retention_days, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                input.space_id,
                input.tenant_id,
                input.name.trim(),
                input.retention_days,
                input.created_at
            ],
        )?;
        tx.execute(
            "INSERT INTO team_member (space_id, member_id, tenant_id, role, status, added_at, revoked_at)
             VALUES (?1, ?2, ?3, 'owner', 'active', ?4, NULL)",
            params![
                input.space_id,
                input.owner_member_id,
                input.tenant_id,
                input.created_at
            ],
        )?;
        tx.execute(
            "INSERT INTO team_audit (space_id, actor_id, action, target_id, outcome, occurred_at)
             VALUES (?1, ?2, 'space_created', ?1, 'allowed', ?3)",
            params![input.space_id, input.owner_member_id, input.created_at],
        )?;
        tx.commit()?;
        Ok(TeamSpaceRecord {
            space_id: input.space_id.clone(),
            tenant_id: input.tenant_id.clone(),
            name: input.name.trim().to_string(),
            retention_days: input.retention_days,
            created_at: input.created_at.clone(),
        })
    }

    pub fn record_consent(
        &mut self,
        tenant_id: &str,
        space_id: &str,
        member_id: &str,
        policy_version: &str,
        consented_at: &str,
    ) -> Result<(), TeamStoreError> {
        self.require_active_role(
            tenant_id,
            space_id,
            member_id,
            &[TeamRole::Owner, TeamRole::Editor, TeamRole::Viewer],
            "consent_record",
            member_id,
            consented_at,
        )?;
        if policy_version.trim().is_empty() || !is_valid_utc_rfc3339(consented_at) {
            return Err(TeamStoreError::Validation(
                "invalid consent policy or timestamp".to_string(),
            ));
        }
        self.conn.execute(
            "INSERT INTO team_consent (space_id, member_id, policy_version, consented_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(space_id, member_id) DO UPDATE SET
               policy_version = excluded.policy_version,
               consented_at = excluded.consented_at",
            params![space_id, member_id, policy_version.trim(), consented_at],
        )?;
        self.write_audit(space_id, member_id, "consent_record", member_id, "allowed", consented_at)?;
        Ok(())
    }

    pub fn add_member(
        &mut self,
        tenant_id: &str,
        actor_id: &str,
        space_id: &str,
        member_id: &str,
        role: TeamRole,
        added_at: &str,
    ) -> Result<TeamMemberRecord, TeamStoreError> {
        if !is_valid_identifier(member_id) || !is_valid_utc_rfc3339(added_at) {
            return Err(TeamStoreError::Validation("invalid member or timestamp".to_string()));
        }
        self.require_active_role(
            tenant_id,
            space_id,
            actor_id,
            &[TeamRole::Owner],
            "member_add",
            member_id,
            added_at,
        )?;
        self.conn.execute(
            "INSERT INTO team_member (space_id, member_id, tenant_id, role, status, added_at, revoked_at)
             VALUES (?1, ?2, ?3, ?4, 'active', ?5, NULL)
             ON CONFLICT(space_id, member_id) DO UPDATE SET
               tenant_id = excluded.tenant_id,
               role = excluded.role,
               status = 'active',
               added_at = excluded.added_at,
               revoked_at = NULL",
            params![space_id, member_id, tenant_id, role.as_str(), added_at],
        )?;
        self.write_audit(space_id, actor_id, "member_add", member_id, "allowed", added_at)?;
        Ok(TeamMemberRecord {
            space_id: space_id.to_string(),
            member_id: member_id.to_string(),
            tenant_id: tenant_id.to_string(),
            role,
            status: "active".to_string(),
            added_at: added_at.to_string(),
            revoked_at: None,
        })
    }

    pub fn remove_member(
        &mut self,
        tenant_id: &str,
        actor_id: &str,
        space_id: &str,
        member_id: &str,
        revoked_at: &str,
    ) -> Result<(), TeamStoreError> {
        if !is_valid_utc_rfc3339(revoked_at) {
            return Err(TeamStoreError::Validation("invalid revocation timestamp".to_string()));
        }
        self.require_active_role(
            tenant_id,
            space_id,
            actor_id,
            &[TeamRole::Owner],
            "member_revoke",
            member_id,
            revoked_at,
        )?;
        if actor_id == member_id {
            return Err(TeamStoreError::Validation(
                "space owner cannot revoke themselves directly".to_string(),
            ));
        }
        let changed = self.conn.execute(
            "UPDATE team_member SET status = 'revoked', revoked_at = ?3
             WHERE space_id = ?1 AND member_id = ?2 AND tenant_id = ?4",
            params![space_id, member_id, revoked_at, tenant_id],
        )?;
        if changed == 0 {
            return Err(TeamStoreError::NotFound);
        }
        self.write_audit(space_id, actor_id, "member_revoke", member_id, "allowed", revoked_at)?;
        Ok(())
    }

    pub fn list_members(
        &self,
        tenant_id: &str,
        actor_id: &str,
        space_id: &str,
        now: &str,
    ) -> Result<Vec<TeamMemberRecord>, TeamStoreError> {
        self.require_active_role(
            tenant_id,
            space_id,
            actor_id,
            &[TeamRole::Owner, TeamRole::Editor, TeamRole::Viewer],
            "member_list",
            space_id,
            now,
        )?;
        let mut stmt = self.conn.prepare(
            "SELECT space_id, member_id, tenant_id, role, status, added_at, revoked_at
             FROM team_member WHERE space_id = ?1 AND tenant_id = ?2 ORDER BY added_at ASC, member_id ASC",
        )?;
        let rows = stmt
            .query_map(params![space_id, tenant_id], |r| {
                let role_str: String = r.get(3)?;
                Ok(TeamMemberRecord {
                    space_id: r.get(0)?,
                    member_id: r.get(1)?,
                    tenant_id: r.get(2)?,
                    role: TeamRole::parse(&role_str).unwrap_or(TeamRole::Viewer),
                    status: r.get(4)?,
                    added_at: r.get(5)?,
                    revoked_at: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn publish_finding(
        &mut self,
        tenant_id: &str,
        actor_id: &str,
        input: &PublishTeamFindingInput,
    ) -> Result<TeamFindingRecord, TeamStoreError> {
        if !is_valid_identifier(&input.record_id)
            || !is_valid_identifier(&input.space_id)
            || input.title.trim().is_empty()
            || input.title.len() > 120
        {
            return Err(TeamStoreError::Validation(
                "invalid finding identifier or title".to_string(),
            ));
        }
        let major = Major::parse(&input.major)
            .ok_or_else(|| TeamStoreError::Validation("invalid finding major".to_string()))?;
        if !is_valid_pg_doc_url(&input.source_url, Some(major)) {
            return Err(TeamStoreError::Validation(
                "source_url must be an official PostgreSQL doc URL matching major".to_string(),
            ));
        }
        if !is_valid_utc_rfc3339(&input.captured_at) || !is_valid_utc_rfc3339(&input.published_at) {
            return Err(TeamStoreError::Validation("invalid timestamps".to_string()));
        }
        self.require_active_role(
            tenant_id,
            &input.space_id,
            actor_id,
            &[TeamRole::Owner, TeamRole::Editor],
            "finding_publish",
            &input.record_id,
            &input.published_at,
        )?;
        let consented: Option<String> = self
            .conn
            .query_row(
                "SELECT consented_at FROM team_consent WHERE space_id = ?1 AND member_id = ?2",
                params![input.space_id, actor_id],
                |r| r.get(0),
            )
            .optional()?;
        if consented.is_none() {
            let _ = self.write_audit(
                &input.space_id,
                actor_id,
                "finding_publish",
                &input.record_id,
                "denied",
                &input.published_at,
            );
            return Err(TeamStoreError::ConsentRequired);
        }

        self.conn.execute(
            "INSERT INTO team_finding
             (record_id, space_id, tenant_id, author_member_id, title, major, snapshot, finding_label, excerpt, source_url, captured_at, published_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                input.record_id,
                input.space_id,
                tenant_id,
                actor_id,
                input.title.trim(),
                input.major,
                input.snapshot,
                input.finding_label,
                input.excerpt,
                input.source_url,
                input.captured_at,
                input.published_at
            ],
        )?;
        self.write_audit(
            &input.space_id,
            actor_id,
            "finding_publish",
            &input.record_id,
            "allowed",
            &input.published_at,
        )?;
        Ok(TeamFindingRecord {
            record_id: input.record_id.clone(),
            space_id: input.space_id.clone(),
            tenant_id: tenant_id.to_string(),
            author_member_id: actor_id.to_string(),
            title: input.title.trim().to_string(),
            major: input.major.clone(),
            snapshot: input.snapshot.clone(),
            finding_label: input.finding_label.clone(),
            excerpt: input.excerpt.clone(),
            source_url: input.source_url.clone(),
            captured_at: input.captured_at.clone(),
            published_at: input.published_at.clone(),
        })
    }

    /// Retrieves a published finding using strict membership, revocation, and cross-tenant guards (`AT-F40`).
    /// Fails even when the caller supplies a previously known `record_id`.
    pub fn get_finding(
        &self,
        tenant_id: &str,
        caller_id: &str,
        space_id: &str,
        record_id: &str,
        now: &str,
    ) -> Result<TeamFindingRecord, TeamStoreError> {
        self.require_active_role(
            tenant_id,
            space_id,
            caller_id,
            &[TeamRole::Owner, TeamRole::Editor, TeamRole::Viewer],
            "finding_read",
            record_id,
            now,
        )?;
        let rec = self
            .conn
            .query_row(
                "SELECT record_id, space_id, tenant_id, author_member_id, title, major, snapshot, finding_label, excerpt, source_url, captured_at, published_at
                 FROM team_finding WHERE space_id = ?1 AND tenant_id = ?2 AND record_id = ?3",
                params![space_id, tenant_id, record_id],
                |r| {
                    Ok(TeamFindingRecord {
                        record_id: r.get(0)?,
                        space_id: r.get(1)?,
                        tenant_id: r.get(2)?,
                        author_member_id: r.get(3)?,
                        title: r.get(4)?,
                        major: r.get(5)?,
                        snapshot: r.get(6)?,
                        finding_label: r.get(7)?,
                        excerpt: r.get(8)?,
                        source_url: r.get(9)?,
                        captured_at: r.get(10)?,
                        published_at: r.get(11)?,
                    })
                },
            )
            .optional()?
            .ok_or(TeamStoreError::NotFound)?;
        let _ = self.write_audit(space_id, caller_id, "finding_read", record_id, "allowed", now);
        Ok(rec)
    }

    pub fn list_findings(
        &self,
        tenant_id: &str,
        caller_id: &str,
        space_id: &str,
        now: &str,
    ) -> Result<Vec<TeamFindingRecord>, TeamStoreError> {
        self.require_active_role(
            tenant_id,
            space_id,
            caller_id,
            &[TeamRole::Owner, TeamRole::Editor, TeamRole::Viewer],
            "finding_list",
            space_id,
            now,
        )?;
        let mut stmt = self.conn.prepare(
            "SELECT record_id, space_id, tenant_id, author_member_id, title, major, snapshot, finding_label, excerpt, source_url, captured_at, published_at
             FROM team_finding WHERE space_id = ?1 AND tenant_id = ?2 ORDER BY published_at DESC, record_id ASC",
        )?;
        let rows = stmt
            .query_map(params![space_id, tenant_id], |r| {
                Ok(TeamFindingRecord {
                    record_id: r.get(0)?,
                    space_id: r.get(1)?,
                    tenant_id: r.get(2)?,
                    author_member_id: r.get(3)?,
                    title: r.get(4)?,
                    major: r.get(5)?,
                    snapshot: r.get(6)?,
                    finding_label: r.get(7)?,
                    excerpt: r.get(8)?,
                    source_url: r.get(9)?,
                    captured_at: r.get(10)?,
                    published_at: r.get(11)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let _ = self.write_audit(space_id, caller_id, "finding_list", space_id, "allowed", now);
        Ok(rows)
    }

    pub fn delete_finding(
        &mut self,
        tenant_id: &str,
        caller_id: &str,
        space_id: &str,
        record_id: &str,
        deleted_at: &str,
    ) -> Result<(), TeamStoreError> {
        self.require_active_role(
            tenant_id,
            space_id,
            caller_id,
            &[TeamRole::Owner, TeamRole::Editor],
            "finding_delete",
            record_id,
            deleted_at,
        )?;
        let changed = self.conn.execute(
            "DELETE FROM team_finding WHERE space_id = ?1 AND tenant_id = ?2 AND record_id = ?3",
            params![space_id, tenant_id, record_id],
        )?;
        if changed == 0 {
            return Err(TeamStoreError::NotFound);
        }
        self.write_audit(space_id, caller_id, "finding_delete", record_id, "allowed", deleted_at)?;
        Ok(())
    }

    pub fn list_audit(
        &self,
        tenant_id: &str,
        caller_id: &str,
        space_id: &str,
        now: &str,
    ) -> Result<Vec<TeamAuditRecord>, TeamStoreError> {
        self.require_active_role(
            tenant_id,
            space_id,
            caller_id,
            &[TeamRole::Owner],
            "audit_list",
            space_id,
            now,
        )?;
        let mut stmt = self.conn.prepare(
            "SELECT seq, space_id, actor_id, action, target_id, outcome, occurred_at
             FROM team_audit WHERE space_id = ?1 ORDER BY seq DESC LIMIT 100",
        )?;
        let rows = stmt
            .query_map(params![space_id], |r| {
                Ok(TeamAuditRecord {
                    seq: r.get(0)?,
                    space_id: r.get(1)?,
                    actor_id: r.get(2)?,
                    action: r.get(3)?,
                    target_id: r.get(4)?,
                    outcome: r.get(5)?,
                    occurred_at: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    #[allow(clippy::too_many_arguments)]
    fn require_active_role(
        &self,
        tenant_id: &str,
        space_id: &str,
        member_id: &str,
        allowed_roles: &[TeamRole],
        audit_action: &str,
        target_id: &str,
        now: &str,
    ) -> Result<TeamRole, TeamStoreError> {
        let space_tenant: Option<String> = self
            .conn
            .query_row(
                "SELECT tenant_id FROM team_space WHERE id = ?1",
                params![space_id],
                |r| r.get(0),
            )
            .optional()?;
        if space_tenant.as_deref() != Some(tenant_id) {
            let _ = self.write_audit(space_id, member_id, audit_action, target_id, "denied", now);
            return Err(TeamStoreError::AccessDenied(
                "cross-tenant or unknown team space access denied".to_string(),
            ));
        }
        let row: Option<(String, String)> = self
            .conn
            .query_row(
                "SELECT role, status FROM team_member
                 WHERE space_id = ?1 AND member_id = ?2 AND tenant_id = ?3",
                params![space_id, member_id, tenant_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        match row {
            Some((role_str, status)) if status == "active" => {
                if let Some(role) = TeamRole::parse(&role_str) {
                    if allowed_roles.contains(&role) {
                        return Ok(role);
                    }
                }
                let _ = self.write_audit(space_id, member_id, audit_action, target_id, "denied", now);
                Err(TeamStoreError::AccessDenied(format!(
                    "role lacks permission for {audit_action}"
                )))
            }
            _ => {
                let _ = self.write_audit(space_id, member_id, audit_action, target_id, "denied", now);
                Err(TeamStoreError::AccessDenied(
                    "member is not active or has been revoked".to_string(),
                ))
            }
        }
    }

    fn write_audit(
        &self,
        space_id: &str,
        actor_id: &str,
        action: &str,
        target_id: &str,
        outcome: &str,
        occurred_at: &str,
    ) -> Result<(), TeamStoreError> {
        let ts = if is_valid_utc_rfc3339(occurred_at) {
            occurred_at
        } else {
            "2026-12-19T00:00:00Z"
        };
        self.conn.execute(
            "INSERT INTO team_audit (space_id, actor_id, action, target_id, outcome, occurred_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![space_id, actor_id, action, target_id, outcome, ts],
        )?;
        Ok(())
    }
}
