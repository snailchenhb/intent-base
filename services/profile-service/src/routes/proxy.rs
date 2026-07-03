use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use intent_base_types::{ProxyCheckRequest, ProxyCheckResult, ProxyConfigDetail, ProxyConfigRequest};

use crate::error::ServiceError;
use crate::state::AppState;
use crate::storage::profiles::ProfileRepository;
use crate::storage::proxy_configs::{ProxyConfigInput, ProxyConfigRepository};
use crate::storage::runtime::RuntimeRepository;

/// `GET /api/v1/profiles/:profile_id/proxy`
pub async fn get_proxy_config(
    State(state): State<AppState>,
    Path(profile_id): Path<String>,
) -> Result<Json<Option<ProxyConfigDetail>>, ServiceError> {
    ensure_profile_exists(&state, &profile_id).await?;
    let repo = ProxyConfigRepository::new(state.db.clone());
    let detail = repo.get_proxy_detail(&profile_id).await?;
    Ok(Json(detail))
}

/// `PUT /api/v1/profiles/:profile_id/proxy`
pub async fn upsert_proxy_config(
    State(state): State<AppState>,
    Path(profile_id): Path<String>,
    Json(body): Json<ProxyConfigRequest>,
) -> Result<Json<ProxyConfigDetail>, ServiceError> {
    ensure_profile_exists(&state, &profile_id).await?;

    // Proxy config is part of the Profile's identity; refuse to mutate it while
    // the browser is live.
    let runtime = RuntimeRepository::new(state.db.clone());
    runtime.assert_not_running(&profile_id).await?;

    validate_request(&body)?;

    let repo = ProxyConfigRepository::new(state.db.clone());

    // Encrypt a new password, or preserve the existing secret when omitted.
    let password_ref = match body.password.as_deref() {
        Some(password) if !password.is_empty() => Some(state.secret_store.protect(password)?),
        _ => repo.current_password_ref(&profile_id).await?,
    };

    let username = body
        .username
        .as_deref()
        .map(str::trim)
        .filter(|u| !u.is_empty())
        .map(str::to_string);

    let bypass_list = body
        .bypass_list
        .iter()
        .map(|rule| rule.trim().to_string())
        .filter(|rule| !rule.is_empty())
        .collect();

    repo.upsert_proxy_config(
        &profile_id,
        ProxyConfigInput {
            proxy_type: body.proxy_type,
            host: body.host.trim().to_string(),
            port: body.port,
            username,
            password_ref,
            bypass_list,
        },
    )
    .await?;

    let detail = repo
        .get_proxy_detail(&profile_id)
        .await?
        .ok_or_else(|| ServiceError::Internal("proxy config missing after upsert".to_string()))?;
    Ok(Json(detail))
}

/// `DELETE /api/v1/profiles/:profile_id/proxy`
pub async fn delete_proxy_config(
    State(state): State<AppState>,
    Path(profile_id): Path<String>,
) -> Result<StatusCode, ServiceError> {
    ensure_profile_exists(&state, &profile_id).await?;

    let runtime = RuntimeRepository::new(state.db.clone());
    runtime.assert_not_running(&profile_id).await?;

    let repo = ProxyConfigRepository::new(state.db.clone());
    repo.delete_proxy_config(&profile_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// `POST /api/v1/profiles/:profile_id/proxy/check`
pub async fn check_proxy(
    State(state): State<AppState>,
    Path(profile_id): Path<String>,
    Json(_body): Json<ProxyCheckRequest>,
) -> Result<Json<ProxyCheckResult>, ServiceError> {
    ensure_profile_exists(&state, &profile_id).await?;

    let repo = ProxyConfigRepository::new(state.db.clone());
    let resolved = repo
        .resolve_proxy_config(&profile_id, state.secret_store.as_ref())
        .await?
        .ok_or_else(|| ServiceError::ProxyConfigMissing(profile_id.clone()))?;

    let result = state.config.proxy_checker().check(&resolved).await;
    repo.save_check_result(&profile_id, &result).await?;
    Ok(Json(result))
}

async fn ensure_profile_exists(state: &AppState, profile_id: &str) -> Result<(), ServiceError> {
    let profiles = ProfileRepository::new(state.db.clone());
    profiles
        .get(profile_id)
        .await?
        .ok_or_else(|| ServiceError::ProfileNotFound(profile_id.to_string()))?;
    Ok(())
}

fn validate_request(body: &ProxyConfigRequest) -> Result<(), ServiceError> {
    if body.host.trim().is_empty() {
        return Err(ServiceError::ProfileValidation {
            code: "PROXY_INVALID_CONFIG",
            message: "proxy host is required".to_string(),
        });
    }
    if body.port == 0 {
        return Err(ServiceError::ProfileValidation {
            code: "PROXY_INVALID_CONFIG",
            message: "proxy port must be non-zero".to_string(),
        });
    }
    Ok(())
}
