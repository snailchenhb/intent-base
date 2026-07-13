use std::path::Path;

use axum::extract::{Path as AxumPath, State};
use axum::Json;
use intent_base_types::{PersonaPreviewResponse, PersonaV1};

use crate::error::ServiceError;
use crate::persona::consistency::{
    check_chromium_version_consistency, check_proxy_geo_consistency,
    suggested_timezone_from_geo, timezone_aligned,
};
use crate::persona::generator::{PersonaGenerator, PersonaHints};
use crate::persona::{self, validator, writer};
use crate::state::AppState;
use crate::storage::persona_snapshots::PersonaSnapshotRepository;
use crate::storage::profiles::ProfileRepository;
use crate::storage::proxy_configs::ProxyConfigRepository;
use crate::storage::runtime::RuntimeRepository;
use crate::time::now_rfc3339;

/// `GET /api/v1/profiles/:profile_id/persona`
///
/// Returns the full persona. Reads `persona.json` when it is a valid v1 persona;
/// otherwise derives it from the seed (the persona is deterministic) without
/// writing, leaving any healing to the launch gate or an explicit regenerate.
pub async fn get_persona(
    State(state): State<AppState>,
    AxumPath(profile_id): AxumPath<String>,
) -> Result<Json<PersonaV1>, ServiceError> {
    let (persona, _) = load_persona_view(&state, &profile_id).await?;
    Ok(Json(persona))
}

/// `GET /api/v1/profiles/:profile_id/persona/preview`
///
/// Returns the effective persona plus proxy-geo alignment hints (PR6).
pub async fn get_persona_preview(
    State(state): State<AppState>,
    AxumPath(profile_id): AxumPath<String>,
) -> Result<Json<PersonaPreviewResponse>, ServiceError> {
    let (persona, proxy_geo) = load_persona_view(&state, &profile_id).await?;
    let mut warnings =
        check_proxy_geo_consistency(&persona, proxy_geo.as_ref());
    warnings.extend(check_chromium_version_consistency(
        &persona,
        &state.config.chromium_exe_path,
    ));
    let suggested = suggested_timezone_from_geo(proxy_geo.as_ref());
    Ok(Json(PersonaPreviewResponse {
        timezone_aligned: timezone_aligned(&persona, proxy_geo.as_ref()),
        suggested_timezone_id: suggested,
        proxy_geo,
        warnings: warnings.iter().map(|w| w.to_dto()).collect(),
        persona,
    }))
}

/// `POST /api/v1/profiles/:profile_id/persona/regenerate`
///
/// Rebuilds the persona from the original seed, writes a new `persona.json`,
/// appends a snapshot row, and refreshes the stored hash. Refused while the
/// Profile is running; the seed is never changed.
pub async fn regenerate_persona(
    State(state): State<AppState>,
    AxumPath(profile_id): AxumPath<String>,
) -> Result<Json<PersonaV1>, ServiceError> {
    let profiles = ProfileRepository::new(state.db.clone());
    let profile = profiles
        .get(&profile_id)
        .await?
        .ok_or_else(|| ServiceError::ProfileNotFound(profile_id.clone()))?;

    let runtime = RuntimeRepository::new(state.db.clone());
    if runtime.get_status(&profile_id).await?.status.is_active()
        || state.browser_registry.contains(&profile_id)
    {
        return Err(ServiceError::PersonaRegenerateRunning(profile_id.clone()));
    }

    let hints = persona_hints(&state, &profile_id).await?;
    let persona_path = Path::new(&profile.persona_path);
    let generated = persona::generate_and_write(&profile.seed, persona_path, &hints)?;

    let snapshots = PersonaSnapshotRepository::new(state.db.clone());
    snapshots
        .create_snapshot(generated.to_snapshot_record(&profile_id, persona_path))
        .await?;
    profiles
        .update_persona_hash(&profile_id, &generated.persona_hash, &now_rfc3339())
        .await?;

    Ok(Json(generated.persona))
}

async fn load_persona_view(
    state: &AppState,
    profile_id: &str,
) -> Result<(PersonaV1, Option<intent_base_types::ProxyGeo>), ServiceError> {
    let profiles = ProfileRepository::new(state.db.clone());
    let profile = profiles
        .get(profile_id)
        .await?
        .ok_or_else(|| ServiceError::ProfileNotFound(profile_id.to_string()))?;

    let hints = persona_hints(state, profile_id).await?;
    let proxy_geo = hints.proxy_geo.clone();
    let persona_path = Path::new(&profile.persona_path);
    if let Ok(existing) = writer::read_persona_snapshot(persona_path) {
        if existing.schema_version == persona::schema::PERSONA_SCHEMA_VERSION
            && validator::validate_persona(&existing).is_ok()
        {
            return Ok((existing, proxy_geo));
        }
    }

    let persona = PersonaGenerator::generate(&profile.seed, &hints)?;
    validator::validate_persona(&persona)?;
    Ok((persona, proxy_geo))
}

/// Build persona generation hints from the latest proxy check geo, if any.
async fn persona_hints(state: &AppState, profile_id: &str) -> Result<PersonaHints, ServiceError> {
    let proxies = ProxyConfigRepository::new(state.db.clone());
    let proxy_geo = proxies
        .latest_check_result(profile_id)
        .await?
        .and_then(|result| result.geo);
    Ok(PersonaHints { proxy_geo })
}
