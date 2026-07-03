use axum::Json;
use intent_base_types::HealthResponse;

/// Service name reported by the health endpoint.
const SERVICE_NAME: &str = "intent-base-profile-service";

/// `GET /api/v1/health` — lets the UI know the service is reachable.
pub async fn health() -> Json<HealthResponse> {
    Json(HealthResponse {
        ok: true,
        service: SERVICE_NAME.to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
    })
}
