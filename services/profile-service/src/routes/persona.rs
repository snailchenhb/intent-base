use std::path::Path;

use axum::extract::{Path as AxumPath, State};
use axum::Json;
use intent_base_types::PersonaV1;

use crate::error::ServiceError;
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
    let profiles = ProfileRepository::new(state.db.clone());
    let profile = profiles
        .get(&profile_id)
        .await?
        .ok_or_else(|| ServiceError::ProfileNotFound(profile_id.clone()))?;

    let persona_path = Path::new(&profile.persona_path);
    if let Ok(existing) = writer::read_persona_snapshot(persona_path) {
        if existing.schema_version == persona::schema::PERSONA_SCHEMA_VERSION
            && validator::validate_persona(&existing).is_ok()
        {
            return Ok(Json(existing));
        }
    }

    let hints = persona_hints(&state, &profile_id).await?;
    let persona = PersonaGenerator::generate(&profile.seed, &hints)?;
    validator::validate_persona(&persona)?;
    Ok(Json(persona))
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

/// Build persona generation hints from the latest proxy check geo, if any.
async fn persona_hints(state: &AppState, profile_id: &str) -> Result<PersonaHints, ServiceError> {
    let proxies = ProxyConfigRepository::new(state.db.clone());
    let proxy_geo = proxies
        .latest_check_result(profile_id)
        .await?
        .and_then(|result| result.geo);
    Ok(PersonaHints { proxy_geo })
}
