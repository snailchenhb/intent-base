use intent_base_types::{ProfileRuntime, ProfileStatus, ProfileStatusResponse};
use sqlx::{Row, SqlitePool};

use crate::error::ServiceError;
use crate::storage::db_err;
use crate::time::now_rfc3339;

/// Fields written when a Profile transitions to `running`. Captured after the
/// CDP endpoint is known so the row never advertises a half-launched browser.
pub struct RunningRuntimeRecord {
    pub profile_id: String,
    pub pid: i64,
    pub cdp_endpoint: String,
    pub devtools_port: u16,
    pub browser_exe_path: String,
    pub command_line_hash: String,
    pub browser_log_path: String,
    pub started_at: String,
}

/// Read/write access to the `profile_runtime` table plus status guards on
/// `profiles`. Stage 2 drives the full lifecycle through the `mark_*` helpers,
/// always updating `profiles.status` and `profile_runtime` in one transaction.
#[derive(Clone)]
pub struct RuntimeRepository {
    pool: SqlitePool,
}

impl RuntimeRepository {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    /// Insert an empty (stopped) runtime row for a freshly created Profile.
    pub async fn init_stopped(&self, profile_id: &str) -> Result<(), ServiceError> {
        sqlx::query("INSERT OR IGNORE INTO profile_runtime (profile_id) VALUES (?)")
            .bind(profile_id)
            .execute(&self.pool)
            .await
            .map_err(db_err)?;
        Ok(())
    }

    /// Return runtime details, or `None` when the Profile has never launched
    /// (all runtime columns are empty).
    pub async fn get_runtime(
        &self,
        profile_id: &str,
    ) -> Result<Option<ProfileRuntime>, ServiceError> {
        let row = sqlx::query(
            "SELECT pid, cdp_endpoint, devtools_port, browser_log_path, \
                    started_at, stopped_at, last_error \
             FROM profile_runtime WHERE profile_id = ?",
        )
        .bind(profile_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(db_err)?;

        let Some(row) = row else {
            return Ok(None);
        };

        let pid: Option<i64> = row.try_get("pid").map_err(db_err)?;
        let cdp_endpoint: Option<String> = row.try_get("cdp_endpoint").map_err(db_err)?;
        let devtools_port: Option<i64> = row.try_get("devtools_port").map_err(db_err)?;
        let browser_log_path: Option<String> = row.try_get("browser_log_path").map_err(db_err)?;
        let started_at: Option<String> = row.try_get("started_at").map_err(db_err)?;
        let stopped_at: Option<String> = row.try_get("stopped_at").map_err(db_err)?;
        let last_error: Option<String> = row.try_get("last_error").map_err(db_err)?;

        if pid.is_none()
            && cdp_endpoint.is_none()
            && devtools_port.is_none()
            && browser_log_path.is_none()
            && started_at.is_none()
            && stopped_at.is_none()
            && last_error.is_none()
        {
            return Ok(None);
        }

        Ok(Some(ProfileRuntime {
            pid,
            cdp_endpoint,
            devtools_port: devtools_port.map(|p| p as u16),
            browser_log_path,
            started_at,
            stopped_at,
            last_error,
        }))
    }

    /// Current lifecycle snapshot used by the status endpoint and reconciler.
    pub async fn get_status(
        &self,
        profile_id: &str,
    ) -> Result<ProfileStatusResponse, ServiceError> {
        let row = sqlx::query(
            "SELECT p.status, r.pid, r.cdp_endpoint, r.started_at, r.stopped_at, r.last_error \
             FROM profiles p \
             LEFT JOIN profile_runtime r ON r.profile_id = p.id \
             WHERE p.id = ?",
        )
        .bind(profile_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(db_err)?;

        let Some(row) = row else {
            return Err(ServiceError::ProfileNotFound(profile_id.to_string()));
        };

        let status: String = row.try_get("status").map_err(db_err)?;
        Ok(ProfileStatusResponse {
            profile_id: profile_id.to_string(),
            status: ProfileStatus::from_db(&status),
            pid: row.try_get("pid").map_err(db_err)?,
            cdp_endpoint: row.try_get("cdp_endpoint").map_err(db_err)?,
            started_at: row.try_get("started_at").map_err(db_err)?,
            stopped_at: row.try_get("stopped_at").map_err(db_err)?,
            last_error: row.try_get("last_error").map_err(db_err)?,
        })
    }

    /// Transition to `starting`, clearing any prior error.
    pub async fn mark_starting(&self, profile_id: &str) -> Result<(), ServiceError> {
        let now = now_rfc3339();
        let mut tx = self.pool.begin().await.map_err(db_err)?;
        sqlx::query("UPDATE profiles SET status = 'starting', updated_at = ? WHERE id = ?")
            .bind(&now)
            .bind(profile_id)
            .execute(&mut *tx)
            .await
            .map_err(db_err)?;
        sqlx::query(
            "UPDATE profile_runtime \
             SET last_error = NULL, stopped_at = NULL, exit_code = NULL \
             WHERE profile_id = ?",
        )
        .bind(profile_id)
        .execute(&mut *tx)
        .await
        .map_err(db_err)?;
        tx.commit().await.map_err(db_err)?;
        Ok(())
    }

    /// Transition to `running`, recording the launched browser details.
    pub async fn mark_running(&self, input: RunningRuntimeRecord) -> Result<(), ServiceError> {
        let now = now_rfc3339();
        let mut tx = self.pool.begin().await.map_err(db_err)?;
        sqlx::query(
            "UPDATE profiles \
             SET status = 'running', last_launched_at = ?, updated_at = ? WHERE id = ?",
        )
        .bind(&input.started_at)
        .bind(&now)
        .bind(&input.profile_id)
        .execute(&mut *tx)
        .await
        .map_err(db_err)?;
        sqlx::query(
            "UPDATE profile_runtime SET \
                pid = ?, cdp_endpoint = ?, devtools_port = ?, browser_exe_path = ?, \
                command_line_hash = ?, browser_log_path = ?, started_at = ?, \
                stopped_at = NULL, exit_code = NULL, last_error = NULL, last_heartbeat_at = ? \
             WHERE profile_id = ?",
        )
        .bind(input.pid)
        .bind(&input.cdp_endpoint)
        .bind(input.devtools_port as i64)
        .bind(&input.browser_exe_path)
        .bind(&input.command_line_hash)
        .bind(&input.browser_log_path)
        .bind(&input.started_at)
        .bind(&now)
        .bind(&input.profile_id)
        .execute(&mut *tx)
        .await
        .map_err(db_err)?;
        tx.commit().await.map_err(db_err)?;
        Ok(())
    }

    /// Transition to `stopping`.
    pub async fn mark_stopping(&self, profile_id: &str) -> Result<(), ServiceError> {
        let now = now_rfc3339();
        sqlx::query("UPDATE profiles SET status = 'stopping', updated_at = ? WHERE id = ?")
            .bind(&now)
            .bind(profile_id)
            .execute(&self.pool)
            .await
            .map_err(db_err)?;
        Ok(())
    }

    /// Transition to `stopped`, clearing the live endpoint while keeping
    /// `stopped_at` and `exit_code` for diagnostics.
    pub async fn mark_stopped(
        &self,
        profile_id: &str,
        exit_code: Option<i32>,
    ) -> Result<(), ServiceError> {
        let now = now_rfc3339();
        let mut tx = self.pool.begin().await.map_err(db_err)?;
        sqlx::query("UPDATE profiles SET status = 'stopped', updated_at = ? WHERE id = ?")
            .bind(&now)
            .bind(profile_id)
            .execute(&mut *tx)
            .await
            .map_err(db_err)?;
        sqlx::query(
            "UPDATE profile_runtime SET \
                pid = NULL, cdp_endpoint = NULL, devtools_port = NULL, \
                stopped_at = ?, exit_code = ?, last_heartbeat_at = ? \
             WHERE profile_id = ?",
        )
        .bind(&now)
        .bind(exit_code.map(|c| c as i64))
        .bind(&now)
        .bind(profile_id)
        .execute(&mut *tx)
        .await
        .map_err(db_err)?;
        tx.commit().await.map_err(db_err)?;
        Ok(())
    }

    /// Transition to `failed`, recording the error and clearing the endpoint.
    pub async fn mark_failed(&self, profile_id: &str, error: &str) -> Result<(), ServiceError> {
        let now = now_rfc3339();
        let mut tx = self.pool.begin().await.map_err(db_err)?;
        sqlx::query("UPDATE profiles SET status = 'failed', updated_at = ? WHERE id = ?")
            .bind(&now)
            .bind(profile_id)
            .execute(&mut *tx)
            .await
            .map_err(db_err)?;
        sqlx::query(
            "UPDATE profile_runtime SET \
                pid = NULL, cdp_endpoint = NULL, devtools_port = NULL, \
                stopped_at = ?, last_error = ?, last_heartbeat_at = ? \
             WHERE profile_id = ?",
        )
        .bind(&now)
        .bind(error)
        .bind(&now)
        .bind(profile_id)
        .execute(&mut *tx)
        .await
        .map_err(db_err)?;
        tx.commit().await.map_err(db_err)?;
        Ok(())
    }

    /// Fail with `ProfileRunning` when the Profile is mid-lifecycle. Used to
    /// guard deletion.
    pub async fn assert_not_running(&self, profile_id: &str) -> Result<(), ServiceError> {
        let row = sqlx::query("SELECT status FROM profiles WHERE id = ?")
            .bind(profile_id)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_err)?;

        let Some(row) = row else {
            return Err(ServiceError::ProfileNotFound(profile_id.to_string()));
        };

        let status: String = row.try_get("status").map_err(db_err)?;
        if ProfileStatus::from_db(&status).is_active() {
            return Err(ServiceError::ProfileRunning(profile_id.to_string()));
        }
        Ok(())
    }
}
