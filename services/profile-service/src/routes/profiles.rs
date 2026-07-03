use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use intent_base_types::{
    CreateProfileRequest, ProfileDetail, ProfileListResponse, UpdateProfileRequest,
};
use uuid::Uuid;

use crate::error::ServiceError;
use crate::fs::profile_dirs;
use crate::persona::generator::PersonaHints;
use crate::persona;
use crate::state::AppState;
use crate::storage::persona_snapshots::PersonaSnapshotRepository;
use crate::storage::profiles::{NewProfileRecord, ProfileRepository, UpdateProfileRecord};
use crate::storage::runtime::RuntimeRepository;
use crate::time::now_rfc3339;
use crate::validation::profile as validation;

/// `GET /api/v1/profiles`
pub async fn list_profiles(
    State(state): State<AppState>,
) -> Result<Json<ProfileListResponse>, ServiceError> {
    let repo = ProfileRepository::new(state.db.clone());
    let items = repo.list().await?;
    Ok(Json(ProfileListResponse { items }))
}

/// `POST /api/v1/profiles`
pub async fn create_profile(
    State(state): State<AppState>,
    Json(body): Json<CreateProfileRequest>,
) -> Result<(StatusCode, Json<ProfileDetail>), ServiceError> {
    let valid = validation::validate_create(body)?;

    let id = format!("profile_{}", Uuid::new_v4().simple());
    let seed = valid
        .seed
        .unwrap_or_else(|| Uuid::new_v4().simple().to_string());
    let now = now_rfc3339();

    // Filesystem first, so a DB failure never strands an orphan record. Any
    // failure past this point removes the directory we just created.
    let paths = profile_dirs::create_profile_dirs(&state.config, &id)?;

    // Derive and persist the full persona. No proxy exists yet at creation, so
    // there is no geo hint; the launch gate cross-checks against the proxy later.
    let generated = match persona::generate_and_write(&seed, &paths.persona, &PersonaHints::default())
    {
        Ok(generated) => generated,
        Err(err) => {
            let _ = profile_dirs::delete_profile_dirs(&paths);
            return Err(err);
        }
    };

    let profiles = ProfileRepository::new(state.db.clone());
    let runtime = RuntimeRepository::new(state.db.clone());
    let snapshots = PersonaSnapshotRepository::new(state.db.clone());

    let record = NewProfileRecord {
        id: id.clone(),
        name: valid.name,
        remark: valid.remark,
        tags: valid.tags,
        seed: seed.clone(),
        fingerprint_schema_version: generated.persona.schema_version,
        user_data_path: paths.user_data.to_string_lossy().to_string(),
        persona_path: paths.persona.to_string_lossy().to_string(),
        report_dir: paths.reports.to_string_lossy().to_string(),
        log_dir: paths.logs.to_string_lossy().to_string(),
        persona_hash: Some(generated.persona_hash.clone()),
        created_at: now.clone(),
        updated_at: now,
    };

    let result: Result<ProfileDetail, ServiceError> = async {
        let detail = profiles.create(record).await?;
        runtime.init_stopped(&detail.id).await?;
        snapshots
            .create_snapshot(generated.to_snapshot_record(&detail.id, &paths.persona))
            .await?;
        Ok(detail)
    }
    .await;

    let detail = match result {
        Ok(detail) => detail,
        Err(err) => {
            // Cascade-delete any partial DB state, then the directory.
            let _ = profiles.delete(&id).await;
            let _ = profile_dirs::delete_profile_dirs(&paths);
            return Err(err);
        }
    };

    Ok((StatusCode::CREATED, Json(detail)))
}

/// `GET /api/v1/profiles/:profile_id`
pub async fn get_profile(
    State(state): State<AppState>,
    Path(profile_id): Path<String>,
) -> Result<Json<ProfileDetail>, ServiceError> {
    let profiles = ProfileRepository::new(state.db.clone());
    let runtime = RuntimeRepository::new(state.db.clone());

    let mut detail = profiles
        .get(&profile_id)
        .await?
        .ok_or_else(|| ServiceError::ProfileNotFound(profile_id.clone()))?;
    detail.runtime = runtime.get_runtime(&profile_id).await?;
    Ok(Json(detail))
}

/// `PATCH /api/v1/profiles/:profile_id`
pub async fn update_profile(
    State(state): State<AppState>,
    Path(profile_id): Path<String>,
    Json(body): Json<UpdateProfileRequest>,
) -> Result<Json<ProfileDetail>, ServiceError> {
    let valid = validation::validate_update(body)?;
    let profiles = ProfileRepository::new(state.db.clone());
    let runtime = RuntimeRepository::new(state.db.clone());

    profiles
        .get(&profile_id)
        .await?
        .ok_or_else(|| ServiceError::ProfileNotFound(profile_id.clone()))?;

    let record = UpdateProfileRecord {
        name: valid.name,
        remark: valid.remark,
        tags: valid.tags,
        updated_at: now_rfc3339(),
    };
    let mut detail = profiles.update(&profile_id, record).await?;
    detail.runtime = runtime.get_runtime(&profile_id).await?;
    Ok(Json(detail))
}

/// `DELETE /api/v1/profiles/:profile_id`
pub async fn delete_profile(
    State(state): State<AppState>,
    Path(profile_id): Path<String>,
) -> Result<StatusCode, ServiceError> {
    let profiles = ProfileRepository::new(state.db.clone());
    let runtime = RuntimeRepository::new(state.db.clone());

    profiles
        .get(&profile_id)
        .await?
        .ok_or_else(|| ServiceError::ProfileNotFound(profile_id.clone()))?;
    runtime.assert_not_running(&profile_id).await?;

    // Remove the directory first; a filesystem failure leaves the DB record
    // intact so the operation can be retried.
    let paths = profile_dirs::profile_paths(&state.config, &profile_id);
    profile_dirs::delete_profile_dirs(&paths)?;
    profiles.delete(&profile_id).await?;

    Ok(StatusCode::NO_CONTENT)
}
