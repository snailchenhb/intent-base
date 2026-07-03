use sqlx::{Row, SqlitePool};
use uuid::Uuid;

use crate::error::ServiceError;
use crate::storage::db_err;
use crate::time::now_rfc3339;

/// Latest persona snapshot summary.
pub struct PersonaSnapshotSummary {
    pub id: String,
    pub schema_version: i64,
    pub seed: String,
    pub persona_path: String,
    pub persona_hash: String,
    pub created_at: String,
}

/// Fields for a new persona snapshot row. The full persona lives in
/// `persona.json`; only the hash and a compact `summary_json` are stored here.
pub struct NewPersonaSnapshotRecord {
    pub profile_id: String,
    pub schema_version: i64,
    pub seed: String,
    pub persona_path: String,
    pub persona_hash: String,
    pub summary_json: String,
}

/// Read/write access to the `persona_snapshots` table. Stage 4 records the seed,
/// path, hash, and a compact summary of a fully generated persona.
#[derive(Clone)]
pub struct PersonaSnapshotRepository {
    pool: SqlitePool,
}

impl PersonaSnapshotRepository {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    /// Append a persona snapshot. Each (re)generation writes a new row so the
    /// history of a Profile's personas is preserved.
    pub async fn create_snapshot(
        &self,
        input: NewPersonaSnapshotRecord,
    ) -> Result<(), ServiceError> {
        let now = now_rfc3339();

        sqlx::query(
            "INSERT INTO persona_snapshots \
                (id, profile_id, schema_version, seed, persona_path, persona_hash, \
                 summary_json, created_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(format!("persona_{}", Uuid::new_v4().simple()))
        .bind(&input.profile_id)
        .bind(input.schema_version)
        .bind(&input.seed)
        .bind(&input.persona_path)
        .bind(&input.persona_hash)
        .bind(&input.summary_json)
        .bind(&now)
        .execute(&self.pool)
        .await
        .map_err(db_err)?;
        Ok(())
    }

    pub async fn latest_snapshot(
        &self,
        profile_id: &str,
    ) -> Result<Option<PersonaSnapshotSummary>, ServiceError> {
        let row = sqlx::query(
            "SELECT id, schema_version, seed, persona_path, persona_hash, created_at \
             FROM persona_snapshots WHERE profile_id = ? \
             ORDER BY created_at DESC, id DESC LIMIT 1",
        )
        .bind(profile_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(db_err)?;

        let Some(row) = row else {
            return Ok(None);
        };

        Ok(Some(PersonaSnapshotSummary {
            id: row.try_get("id").map_err(db_err)?,
            schema_version: row.try_get("schema_version").map_err(db_err)?,
            seed: row.try_get("seed").map_err(db_err)?,
            persona_path: row.try_get("persona_path").map_err(db_err)?,
            persona_hash: row.try_get("persona_hash").map_err(db_err)?,
            created_at: row.try_get("created_at").map_err(db_err)?,
        }))
    }
}
