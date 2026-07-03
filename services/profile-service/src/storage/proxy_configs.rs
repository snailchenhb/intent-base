use intent_base_types::{
    ProxyCheckResult, ProxyCheckStatus, ProxyConfigDetail, ProxyConfigSummary, ProxyErrorCode,
    ProxyGeo, ProxyType,
};
use sqlx::{Row, SqlitePool};
use uuid::Uuid;

use crate::crypto::secret_store::SecretStore;
use crate::error::ServiceError;
use crate::proxy::model::{ResolvedProxyConfig, Secret};
use crate::storage::db_err;
use crate::time::now_rfc3339;

/// Input for upserting a proxy config. The password itself is never stored;
/// `password_ref` points at an encrypted secret.
pub struct ProxyConfigInput {
    pub proxy_type: ProxyType,
    pub host: String,
    pub port: u16,
    pub username: Option<String>,
    pub password_ref: Option<String>,
    pub bypass_list: Vec<String>,
}

/// Read/write access to the `proxy_configs` table and the `proxy_check_results`
/// history table.
#[derive(Clone)]
pub struct ProxyConfigRepository {
    pool: SqlitePool,
}

impl ProxyConfigRepository {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn upsert_proxy_config(
        &self,
        profile_id: &str,
        input: ProxyConfigInput,
    ) -> Result<(), ServiceError> {
        let now = now_rfc3339();
        let bypass_json =
            serde_json::to_string(&input.bypass_list).unwrap_or_else(|_| "[]".to_string());

        sqlx::query(
            "INSERT INTO proxy_configs \
                (id, profile_id, proxy_type, host, port, username, password_ref, \
                 bypass_list_json, created_at, updated_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) \
             ON CONFLICT(profile_id) DO UPDATE SET \
                proxy_type = excluded.proxy_type, \
                host = excluded.host, \
                port = excluded.port, \
                username = excluded.username, \
                password_ref = excluded.password_ref, \
                bypass_list_json = excluded.bypass_list_json, \
                updated_at = excluded.updated_at",
        )
        .bind(format!("proxy_{}", Uuid::new_v4().simple()))
        .bind(profile_id)
        .bind(input.proxy_type.as_db())
        .bind(&input.host)
        .bind(input.port as i64)
        .bind(&input.username)
        .bind(&input.password_ref)
        .bind(&bypass_json)
        .bind(&now)
        .bind(&now)
        .execute(&self.pool)
        .await
        .map_err(db_err)?;
        Ok(())
    }

    /// Stage 1 summary read, retained for compatibility.
    pub async fn get_proxy_config(
        &self,
        profile_id: &str,
    ) -> Result<Option<ProxyConfigSummary>, ServiceError> {
        let row = sqlx::query(
            "SELECT proxy_type, host, port, username, last_check_status, last_check_error \
             FROM proxy_configs WHERE profile_id = ?",
        )
        .bind(profile_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(db_err)?;

        let Some(row) = row else {
            return Ok(None);
        };

        let proxy_type: String = row.try_get("proxy_type").map_err(db_err)?;
        let port: i64 = row.try_get("port").map_err(db_err)?;

        Ok(Some(ProxyConfigSummary {
            proxy_type: ProxyType::from_db(&proxy_type),
            host: row.try_get("host").map_err(db_err)?,
            port: port as u16,
            username: row.try_get("username").map_err(db_err)?,
            last_check_status: row.try_get("last_check_status").map_err(db_err)?,
            last_check_error: row.try_get("last_check_error").map_err(db_err)?,
        }))
    }

    /// Full proxy view for the UI, including `hasPassword` and the most recent
    /// connectivity check. Never returns the password or its reference.
    pub async fn get_proxy_detail(
        &self,
        profile_id: &str,
    ) -> Result<Option<ProxyConfigDetail>, ServiceError> {
        let row = sqlx::query(
            "SELECT proxy_type, host, port, username, password_ref, bypass_list_json \
             FROM proxy_configs WHERE profile_id = ?",
        )
        .bind(profile_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(db_err)?;

        let Some(row) = row else {
            return Ok(None);
        };

        let proxy_type: String = row.try_get("proxy_type").map_err(db_err)?;
        let port: i64 = row.try_get("port").map_err(db_err)?;
        let password_ref: Option<String> = row.try_get("password_ref").map_err(db_err)?;
        let bypass_json: String = row.try_get("bypass_list_json").map_err(db_err)?;

        let last_check = self.latest_check_result(profile_id).await?;

        Ok(Some(ProxyConfigDetail {
            proxy_type: ProxyType::from_db(&proxy_type),
            host: row.try_get("host").map_err(db_err)?,
            port: port as u16,
            username: row.try_get("username").map_err(db_err)?,
            has_password: password_ref.as_deref().map(|s| !s.is_empty()).unwrap_or(false),
            bypass_list: parse_bypass(&bypass_json),
            last_check,
        }))
    }

    /// Current encrypted `password_ref`, used to preserve the secret across an
    /// update that omits a new password.
    pub async fn current_password_ref(
        &self,
        profile_id: &str,
    ) -> Result<Option<String>, ServiceError> {
        let row = sqlx::query("SELECT password_ref FROM proxy_configs WHERE profile_id = ?")
            .bind(profile_id)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_err)?;
        match row {
            Some(row) => Ok(row.try_get("password_ref").map_err(db_err)?),
            None => Ok(None),
        }
    }

    /// Resolve the stored config into an in-memory config with the password
    /// decrypted, for the checker and the launch path.
    pub async fn resolve_proxy_config(
        &self,
        profile_id: &str,
        secret_store: &dyn SecretStore,
    ) -> Result<Option<ResolvedProxyConfig>, ServiceError> {
        let row = sqlx::query(
            "SELECT proxy_type, host, port, username, password_ref, bypass_list_json \
             FROM proxy_configs WHERE profile_id = ?",
        )
        .bind(profile_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(db_err)?;

        let Some(row) = row else {
            return Ok(None);
        };

        let proxy_type: String = row.try_get("proxy_type").map_err(db_err)?;
        let port: i64 = row.try_get("port").map_err(db_err)?;
        let password_ref: Option<String> = row.try_get("password_ref").map_err(db_err)?;
        let bypass_json: String = row.try_get("bypass_list_json").map_err(db_err)?;

        let password = match password_ref.as_deref().filter(|s| !s.is_empty()) {
            Some(reference) => Some(Secret::new(secret_store.unprotect(reference)?)),
            None => None,
        };

        Ok(Some(ResolvedProxyConfig {
            proxy_type: ProxyType::from_db(&proxy_type),
            host: row.try_get("host").map_err(db_err)?,
            port: port as u16,
            username: row.try_get("username").map_err(db_err)?,
            password,
            bypass_list: parse_bypass(&bypass_json),
        }))
    }

    pub async fn delete_proxy_config(&self, profile_id: &str) -> Result<(), ServiceError> {
        sqlx::query("DELETE FROM proxy_configs WHERE profile_id = ?")
            .bind(profile_id)
            .execute(&self.pool)
            .await
            .map_err(db_err)?;
        Ok(())
    }

    /// Persist a check result: append history and refresh the summary columns on
    /// `proxy_configs`.
    pub async fn save_check_result(
        &self,
        profile_id: &str,
        result: &ProxyCheckResult,
    ) -> Result<(), ServiceError> {
        let id_row = sqlx::query("SELECT id FROM proxy_configs WHERE profile_id = ?")
            .bind(profile_id)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_err)?;
        let proxy_config_id: Option<String> = match id_row {
            Some(row) => Some(row.try_get("id").map_err(db_err)?),
            None => None,
        };

        let geo_json = match &result.geo {
            Some(geo) => Some(serde_json::to_string(geo).unwrap_or_else(|_| "null".to_string())),
            None => None,
        };
        let error_code = result.error_code.map(|c| c.as_db().to_string());
        let latency = result.latency_ms.map(|ms| ms as i64);

        let mut tx = self.pool.begin().await.map_err(db_err)?;

        sqlx::query(
            "INSERT INTO proxy_check_results \
                (id, profile_id, proxy_config_id, status, error_code, error_message, \
                 exit_ip, geo_json, latency_ms, checked_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(format!("pchk_{}", Uuid::new_v4().simple()))
        .bind(profile_id)
        .bind(&proxy_config_id)
        .bind(result.status.as_db())
        .bind(&error_code)
        .bind(&result.error_message)
        .bind(&result.exit_ip)
        .bind(&geo_json)
        .bind(latency)
        .bind(&result.checked_at)
        .execute(&mut *tx)
        .await
        .map_err(db_err)?;

        sqlx::query(
            "UPDATE proxy_configs SET \
                last_check_status = ?, last_check_error = ?, exit_ip = ?, geo_json = ?, \
                last_check_at = ?, last_check_latency_ms = ? \
             WHERE profile_id = ?",
        )
        .bind(result.status.as_db())
        .bind(&result.error_message)
        .bind(&result.exit_ip)
        .bind(&geo_json)
        .bind(&result.checked_at)
        .bind(latency)
        .bind(profile_id)
        .execute(&mut *tx)
        .await
        .map_err(db_err)?;

        tx.commit().await.map_err(db_err)?;
        Ok(())
    }

    /// Most recent connectivity check for a Profile, if any.
    pub async fn latest_check_result(
        &self,
        profile_id: &str,
    ) -> Result<Option<ProxyCheckResult>, ServiceError> {
        let row = sqlx::query(
            "SELECT status, error_code, error_message, exit_ip, geo_json, latency_ms, checked_at \
             FROM proxy_check_results WHERE profile_id = ? \
             ORDER BY checked_at DESC, id DESC LIMIT 1",
        )
        .bind(profile_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(db_err)?;

        let Some(row) = row else {
            return Ok(None);
        };

        let status: String = row.try_get("status").map_err(db_err)?;
        let error_code: Option<String> = row.try_get("error_code").map_err(db_err)?;
        let geo_json: Option<String> = row.try_get("geo_json").map_err(db_err)?;
        let latency: Option<i64> = row.try_get("latency_ms").map_err(db_err)?;

        let geo = geo_json
            .as_deref()
            .and_then(|json| serde_json::from_str::<ProxyGeo>(json).ok());

        Ok(Some(ProxyCheckResult {
            status: ProxyCheckStatus::from_db(&status),
            error_code: error_code.as_deref().map(ProxyErrorCode::from_db),
            error_message: row.try_get("error_message").map_err(db_err)?,
            exit_ip: row.try_get("exit_ip").map_err(db_err)?,
            geo,
            latency_ms: latency.map(|ms| ms as u64),
            checked_at: row.try_get("checked_at").map_err(db_err)?,
        }))
    }
}

fn parse_bypass(json: &str) -> Vec<String> {
    serde_json::from_str(json).unwrap_or_default()
}
