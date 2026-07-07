use axum::extract::{Query, State};
use axum::Json;
use intent_base_types::{ReportCompareQuery, ReportCompareResponse, ReportListQuery, ReportListResponse};

use crate::error::ServiceError;
use crate::reports;
use crate::state::AppState;

const DEFAULT_LIMIT: u32 = 50;
const MAX_LIMIT: u32 = 200;

/// `GET /api/v1/reports`
pub async fn list_reports(
    State(state): State<AppState>,
    Query(query): Query<ReportListQuery>,
) -> Result<Json<ReportListResponse>, ServiceError> {
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT).min(MAX_LIMIT);
    let offset = query.offset.unwrap_or(0);
    let response = reports::list_reports(
        &state.config,
        query.profile_id.as_deref(),
        limit,
        offset,
    )?;
    Ok(Json(response))
}

/// `GET /api/v1/reports/compare`
pub async fn compare_reports(
    State(state): State<AppState>,
    Query(query): Query<ReportCompareQuery>,
) -> Result<Json<ReportCompareResponse>, ServiceError> {
    let response = reports::compare_reports(
        &state.config,
        &query.profile_id,
        &query.run_a,
        &query.run_b,
    )?;
    Ok(Json(response))
}
