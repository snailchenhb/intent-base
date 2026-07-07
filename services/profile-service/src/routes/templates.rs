use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use intent_base_types::{
    CreateFromTemplateRequest, CreateFromTemplateResponse, ProfileTemplateV1, SaveTemplateRequest,
    SaveTemplateResponse, TemplateListResponse,
};

use crate::error::ServiceError;
use crate::state::AppState;
use crate::templates;

/// `GET /api/v1/templates`
pub async fn list_templates(
    State(state): State<AppState>,
) -> Result<Json<TemplateListResponse>, ServiceError> {
    Ok(Json(templates::list_templates(&state)?))
}

/// `GET /api/v1/templates/:template_id`
pub async fn get_template(
    State(state): State<AppState>,
    Path(template_id): Path<String>,
) -> Result<Json<ProfileTemplateV1>, ServiceError> {
    Ok(Json(templates::get_template(&state, &template_id)?))
}

/// `POST /api/v1/templates`
pub async fn save_template(
    State(state): State<AppState>,
    Json(body): Json<SaveTemplateRequest>,
) -> Result<(StatusCode, Json<SaveTemplateResponse>), ServiceError> {
    let response = templates::save_template_from_profile(&state, body).await?;
    Ok((StatusCode::CREATED, Json(response)))
}

/// `POST /api/v1/profiles/from-template`
pub async fn create_from_template(
    State(state): State<AppState>,
    Json(body): Json<CreateFromTemplateRequest>,
) -> Result<(StatusCode, Json<CreateFromTemplateResponse>), ServiceError> {
    let profile = templates::create_from_template(&state, body).await?;
    Ok((
        StatusCode::CREATED,
        Json(CreateFromTemplateResponse { profile }),
    ))
}
