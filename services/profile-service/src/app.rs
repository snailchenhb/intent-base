use axum::routing::{get, post};
use axum::Router;
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;

use crate::routes::{browser, health, import_export, persona, profiles, proxy, reports, templates};
use crate::state::AppState;

/// Build the Axum router with stage 1/2 routes and middleware.
///
/// Routes:
/// - `GET    /api/v1/health`
/// - `GET    /api/v1/profiles`
/// - `POST   /api/v1/profiles`
/// - `GET    /api/v1/profiles/:profile_id`
/// - `PATCH  /api/v1/profiles/:profile_id`
/// - `DELETE /api/v1/profiles/:profile_id`
/// - `POST   /api/v1/profiles/:profile_id/launch`
/// - `POST   /api/v1/profiles/:profile_id/stop`
/// - `GET    /api/v1/profiles/:profile_id/status`
/// - `GET    /api/v1/profiles/:profile_id/persona`
/// - `POST   /api/v1/profiles/:profile_id/persona/regenerate`
/// - `GET    /api/v1/profiles/:profile_id/proxy`
/// - `PUT    /api/v1/profiles/:profile_id/proxy`
/// - `DELETE /api/v1/profiles/:profile_id/proxy`
/// - `POST   /api/v1/profiles/:profile_id/proxy/check`
pub fn build_router(state: AppState) -> Router {
    let api = Router::new()
        .route("/health", get(health::health))
        .route(
            "/profiles",
            get(profiles::list_profiles).post(profiles::create_profile),
        )
        .route("/profiles/export", get(import_export::export_profiles_handler))
        .route(
            "/profiles/import/preview",
            post(import_export::preview_import_handler),
        )
        .route("/profiles/import", post(import_export::import_profiles_handler))
        .route("/reports", get(reports::list_reports))
        .route("/reports/compare", get(reports::compare_reports))
        .route("/templates", get(templates::list_templates).post(templates::save_template))
        .route("/templates/:template_id", get(templates::get_template))
        .route(
            "/profiles/from-template",
            post(templates::create_from_template),
        )
        .route(
            "/profiles/:profile_id",
            get(profiles::get_profile)
                .patch(profiles::update_profile)
                .delete(profiles::delete_profile),
        )
        .route("/profiles/:profile_id/launch", post(browser::launch_profile))
        .route("/profiles/:profile_id/stop", post(browser::stop_profile))
        .route("/profiles/:profile_id/status", get(browser::profile_status))
        .route("/profiles/:profile_id/persona", get(persona::get_persona))
        .route(
            "/profiles/:profile_id/persona/preview",
            get(persona::get_persona_preview),
        )
        .route(
            "/profiles/:profile_id/persona/regenerate",
            post(persona::regenerate_persona),
        )
        .route(
            "/profiles/:profile_id/proxy",
            get(proxy::get_proxy_config)
                .put(proxy::upsert_proxy_config)
                .delete(proxy::delete_proxy_config),
        )
        .route("/profiles/:profile_id/proxy/check", post(proxy::check_proxy));

    Router::new()
        .nest("/api/v1", api)
        .layer(TraceLayer::new_for_http())
        // Stage 0: the desktop dev server (vite) runs on a different origin,
        // so allow permissive CORS locally.
        .layer(CorsLayer::permissive())
        .with_state(state)
}
