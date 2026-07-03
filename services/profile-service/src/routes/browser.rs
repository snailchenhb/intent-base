use axum::extract::{Path, State};
use axum::Json;
use intent_base_types::{
    LaunchProfileRequest, LaunchProfileResponse, ProfileStatusResponse, StopProfileResponse,
};

use crate::browser::process_manager::BrowserProcessManager;
use crate::error::ServiceError;
use crate::state::AppState;

fn manager(state: &AppState) -> BrowserProcessManager {
    BrowserProcessManager::new(
        state.config.clone(),
        state.db.clone(),
        state.browser_registry.clone(),
        state.secret_store.clone(),
    )
}

/// `POST /api/v1/profiles/:profile_id/launch`
///
/// The body is optional in spirit (`{}` is valid), but callers always send a
/// JSON object, so a plain `Json` extractor keeps the contract simple.
pub async fn launch_profile(
    State(state): State<AppState>,
    Path(profile_id): Path<String>,
    Json(request): Json<LaunchProfileRequest>,
) -> Result<Json<LaunchProfileResponse>, ServiceError> {
    let response = manager(&state).launch_profile(&profile_id, request).await?;
    Ok(Json(response))
}

/// `POST /api/v1/profiles/:profile_id/stop`
pub async fn stop_profile(
    State(state): State<AppState>,
    Path(profile_id): Path<String>,
) -> Result<Json<StopProfileResponse>, ServiceError> {
    let response = manager(&state).stop_profile(&profile_id).await?;
    Ok(Json(response))
}

/// `GET /api/v1/profiles/:profile_id/status`
pub async fn profile_status(
    State(state): State<AppState>,
    Path(profile_id): Path<String>,
) -> Result<Json<ProfileStatusResponse>, ServiceError> {
    let response = manager(&state).status(&profile_id).await?;
    Ok(Json(response))
}
