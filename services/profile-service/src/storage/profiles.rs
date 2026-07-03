use intent_base_types::{ProfileDetail, ProfileStatus, ProfileSummary};
use sqlx::{Row, SqlitePool};

use crate::error::ServiceError;
use crate::storage::db_err;

/// Fields needed to insert a new Profile row. Paths and timestamps are computed
/// by the caller; `status` is always `stopped` at creation.
pub struct NewProfileRecord {
    pub id: String,
    pub name: String,
    pub remark: String,
    pub tags: Vec<String>,
    pub seed: String,
    pub fingerprint_schema_version: i64,
    pub user_data_path: String,
    pub persona_path: String,
    pub report_dir: String,
    pub log_dir: String,
    pub persona_hash: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// Mutable subset of a Profile. `None` fields are left untouched.
pub struct UpdateProfileRecord {
    pub name: Option<String>,
    pub remark: Option<String>,
    pub tags: Option<Vec<String>>,
    pub updated_at: String,
}

/// Read/write access to the `profiles` table. Does not touch the filesystem or
/// locks; that orchestration lives in the route handlers.
#[derive(Clone)]
pub struct ProfileRepository {
    pool: SqlitePool,
}

impl ProfileRepository {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn list(&self) -> Result<Vec<ProfileSummary>, ServiceError> {
        let rows = sqlx::query(
            "SELECT p.id, p.name, p.remark, p.tags_json, p.status, p.updated_at, \
                    p.last_launched_at, pc.host AS proxy_host, pc.port AS proxy_port \
             FROM profiles p \
             LEFT JOIN proxy_configs pc ON pc.profile_id = p.id \
             ORDER BY p.updated_at DESC, p.id DESC",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(db_err)?;

        let mut items = Vec::with_capacity(rows.len());
        for row in rows {
            let tags_json: String = row.try_get("tags_json").map_err(db_err)?;
            let status: String = row.try_get("status").map_err(db_err)?;
            let host: Option<String> = row.try_get("proxy_host").map_err(db_err)?;
            let port: Option<i64> = row.try_get("proxy_port").map_err(db_err)?;
            let proxy_label = match (host, port) {
                (Some(h), Some(p)) => Some(format!("{h}:{p}")),
                _ => None,
            };

            items.push(ProfileSummary {
                id: row.try_get("id").map_err(db_err)?,
                name: row.try_get("name").map_err(db_err)?,
                remark: row.try_get("remark").map_err(db_err)?,
                tags: parse_tags(&tags_json),
                status: ProfileStatus::from_db(&status),
                proxy_label,
                updated_at: row.try_get("updated_at").map_err(db_err)?,
                last_launched_at: row.try_get("last_launched_at").map_err(db_err)?,
            });
        }
        Ok(items)
    }

    pub async fn create(&self, input: NewProfileRecord) -> Result<ProfileDetail, ServiceError> {
        let tags_json = serde_json::to_string(&input.tags).unwrap_or_else(|_| "[]".to_string());

        sqlx::query(
            "INSERT INTO profiles \
                (id, name, status, user_data_path, persona_path, report_dir, log_dir, \
                 created_at, updated_at, remark, tags_json, seed, \
                 fingerprint_schema_version, persona_hash, last_launched_at) \
             VALUES (?, ?, 'stopped', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)",
        )
        .bind(&input.id)
        .bind(&input.name)
        .bind(&input.user_data_path)
        .bind(&input.persona_path)
        .bind(&input.report_dir)
        .bind(&input.log_dir)
        .bind(&input.created_at)
        .bind(&input.updated_at)
        .bind(&input.remark)
        .bind(&tags_json)
        .bind(&input.seed)
        .bind(input.fingerprint_schema_version)
        .bind(&input.persona_hash)
        .execute(&self.pool)
        .await
        .map_err(create_err)?;

        self.get(&input.id)
            .await?
            .ok_or_else(|| ServiceError::Internal("profile missing after insert".to_string()))
    }

    pub async fn get(&self, profile_id: &str) -> Result<Option<ProfileDetail>, ServiceError> {
        let row = sqlx::query(
            "SELECT id, name, remark, tags_json, seed, fingerprint_schema_version, \
                    user_data_path, persona_path, report_dir, log_dir, status, \
                    created_at, updated_at \
             FROM profiles WHERE id = ?",
        )
        .bind(profile_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(db_err)?;

        let Some(row) = row else {
            return Ok(None);
        };

        let tags_json: String = row.try_get("tags_json").map_err(db_err)?;
        let status: String = row.try_get("status").map_err(db_err)?;

        Ok(Some(ProfileDetail {
            id: row.try_get("id").map_err(db_err)?,
            name: row.try_get("name").map_err(db_err)?,
            remark: row.try_get("remark").map_err(db_err)?,
            tags: parse_tags(&tags_json),
            seed: row.try_get("seed").map_err(db_err)?,
            fingerprint_schema_version: row
                .try_get("fingerprint_schema_version")
                .map_err(db_err)?,
            user_data_path: row.try_get("user_data_path").map_err(db_err)?,
            persona_path: row.try_get("persona_path").map_err(db_err)?,
            report_dir: row.try_get("report_dir").map_err(db_err)?,
            log_dir: row.try_get("log_dir").map_err(db_err)?,
            status: ProfileStatus::from_db(&status),
            runtime: None,
            created_at: row.try_get("created_at").map_err(db_err)?,
            updated_at: row.try_get("updated_at").map_err(db_err)?,
        }))
    }

    pub async fn update(
        &self,
        profile_id: &str,
        input: UpdateProfileRecord,
    ) -> Result<ProfileDetail, ServiceError> {
        let existing = self
            .get(profile_id)
            .await?
            .ok_or_else(|| ServiceError::ProfileNotFound(profile_id.to_string()))?;

        let name = input.name.unwrap_or(existing.name);
        let remark = input.remark.unwrap_or(existing.remark);
        let tags = input.tags.unwrap_or(existing.tags);
        let tags_json = serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_string());

        sqlx::query(
            "UPDATE profiles SET name = ?, remark = ?, tags_json = ?, updated_at = ? WHERE id = ?",
        )
        .bind(&name)
        .bind(&remark)
        .bind(&tags_json)
        .bind(&input.updated_at)
        .bind(profile_id)
        .execute(&self.pool)
        .await
        .map_err(db_err)?;

        self.get(profile_id)
            .await?
            .ok_or_else(|| ServiceError::ProfileNotFound(profile_id.to_string()))
    }

    /// Update only the stored `persona_hash` (and bump `updated_at`). Used after
    /// regenerating a persona so the row tracks the current `persona.json`.
    pub async fn update_persona_hash(
        &self,
        profile_id: &str,
        persona_hash: &str,
        updated_at: &str,
    ) -> Result<(), ServiceError> {
        sqlx::query("UPDATE profiles SET persona_hash = ?, updated_at = ? WHERE id = ?")
            .bind(persona_hash)
            .bind(updated_at)
            .bind(profile_id)
            .execute(&self.pool)
            .await
            .map_err(db_err)?;
        Ok(())
    }

    pub async fn delete(&self, profile_id: &str) -> Result<(), ServiceError> {
        let result = sqlx::query("DELETE FROM profiles WHERE id = ?")
            .bind(profile_id)
            .execute(&self.pool)
            .await
            .map_err(db_err)?;

        if result.rows_affected() == 0 {
            return Err(ServiceError::ProfileNotFound(profile_id.to_string()));
        }
        Ok(())
    }
}

fn parse_tags(json: &str) -> Vec<String> {
    serde_json::from_str(json).unwrap_or_default()
}

fn create_err(err: sqlx::Error) -> ServiceError {
    let message = err.to_string();
    let lowered = message.to_lowercase();
    if lowered.contains("unique") {
        ServiceError::ProfileAlreadyExists(message)
    } else {
        ServiceError::Database(message)
    }
}
