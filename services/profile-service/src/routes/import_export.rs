use axum::extract::{Query, State};
use axum::Json;
use intent_base_types::{
    ImportConflictStrategy, ImportPreviewResponse, ImportProfilesRequest, ImportProfilesResponse,
    ProfileBundleV1,
};

use crate::error::ServiceError;
use crate::import_export::{export_profiles, import_profiles, preview_import};
use crate::state::AppState;

#[derive(Debug, serde::Deserialize)]
pub struct ExportQuery {
    pub ids: Option<String>,
}

/// `GET /api/v1/profiles/export?ids=a,b`
pub async fn export_profiles_handler(
    State(state): State<AppState>,
    Query(query): Query<ExportQuery>,
) -> Result<Json<ProfileBundleV1>, ServiceError> {
    let ids = query.ids.map(|raw| {
        raw.split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .collect::<Vec<_>>()
    });
    let bundle = export_profiles(&state, ids).await?;
    Ok(Json(bundle))
}

/// `POST /api/v1/profiles/import/preview`
pub async fn preview_import_handler(
    State(state): State<AppState>,
    Json(body): Json<ProfileBundleV1>,
) -> Result<Json<ImportPreviewResponse>, ServiceError> {
    let preview = preview_import(&state, body, ImportConflictStrategy::Rename).await?;
    Ok(Json(preview))
}

/// `POST /api/v1/profiles/import`
pub async fn import_profiles_handler(
    State(state): State<AppState>,
    Json(body): Json<ImportProfilesRequest>,
) -> Result<Json<ImportProfilesResponse>, ServiceError> {
    let result = import_profiles(&state, body.bundle, body.strategy).await?;
    Ok(Json(result))
}
