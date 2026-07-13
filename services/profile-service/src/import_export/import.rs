use intent_base_types::{
    BundleProfileEntry, ImportConflict, ImportConflictStrategy, ImportPreviewResponse,
    ImportProfilesResponse, PersonaV1, ProfileDetail, ProfileBundleV1, ProxyConfigRequest,
};
use uuid::Uuid;

use crate::error::ServiceError;
use crate::fs::profile_dirs;
use crate::persona::{self, validator, writer, GeneratedPersona};
use crate::state::AppState;
use crate::storage::persona_snapshots::PersonaSnapshotRepository;
use crate::storage::profiles::{NewProfileRecord, ProfileRepository};
use crate::storage::proxy_configs::{ProxyConfigInput, ProxyConfigRepository};
use crate::storage::runtime::RuntimeRepository;
use crate::time::now_rfc3339;
use crate::validation::profile as profile_validation;

fn validate_bundle(bundle: &ProfileBundleV1) -> Result<(), ServiceError> {
    if bundle.schema_version != 1 {
        return Err(ServiceError::ProfileValidation {
            code: "BUNDLE_SCHEMA_UNSUPPORTED",
            message: format!("unsupported bundle schemaVersion {}", bundle.schema_version),
        });
    }
    if bundle.profiles.is_empty() {
        return Err(ServiceError::ProfileValidation {
            code: "BUNDLE_EMPTY",
            message: "bundle contains no profiles".to_string(),
        });
    }
    Ok(())
}

fn entry_needs_regeneration(entry: &BundleProfileEntry) -> bool {
    entry.persona.fonts_seed.is_empty()
}

pub async fn preview_import(
    state: &AppState,
    bundle: ProfileBundleV1,
    strategy: ImportConflictStrategy,
) -> Result<ImportPreviewResponse, ServiceError> {
    validate_bundle(&bundle)?;
    let profiles = ProfileRepository::new(state.db.clone());
    let existing: std::collections::HashSet<String> = profiles
        .list()
        .await?
        .into_iter()
        .map(|p| p.id)
        .collect();

    let mut to_create = 0u32;
    let mut to_skip = 0u32;
    let mut to_replace = 0u32;
    let mut conflicts = Vec::new();
    let mut needs_regeneration = Vec::new();

    for entry in &bundle.profiles {
        if entry_needs_regeneration(entry) {
            needs_regeneration.push(entry.id.clone());
        }
        if existing.contains(&entry.id) {
            conflicts.push(ImportConflict {
                source_id: entry.id.clone(),
                reason: "profile id already exists".to_string(),
            });
            match strategy {
                ImportConflictStrategy::Skip => to_skip += 1,
                ImportConflictStrategy::Rename => to_create += 1,
                ImportConflictStrategy::Replace => to_replace += 1,
            }
        } else {
            to_create += 1;
        }
    }

    Ok(ImportPreviewResponse {
        to_create,
        to_skip,
        to_replace,
        conflicts,
        needs_regeneration,
    })
}

pub async fn import_profiles(
    state: &AppState,
    bundle: ProfileBundleV1,
    strategy: ImportConflictStrategy,
) -> Result<ImportProfilesResponse, ServiceError> {
    validate_bundle(&bundle)?;
    let mut created = Vec::new();
    let mut skipped = Vec::new();
    let mut replaced = Vec::new();
    let mut needs_regeneration = Vec::new();

    for entry in bundle.profiles {
        if entry_needs_regeneration(&entry) {
            needs_regeneration.push(entry.id.clone());
        }

        let profiles = ProfileRepository::new(state.db.clone());
        let exists = profiles.get(&entry.id).await?.is_some();

        if exists {
            match strategy {
                ImportConflictStrategy::Skip => {
                    skipped.push(entry.id);
                    continue;
                }
                ImportConflictStrategy::Replace => {
                    replace_profile(state, &entry).await?;
                    let detail = profiles
                        .get(&entry.id)
                        .await?
                        .ok_or_else(|| ServiceError::ProfileNotFound(entry.id.clone()))?;
                    replaced.push(entry.id);
                    created.push(detail);
                    continue;
                }
                ImportConflictStrategy::Rename => {
                    let detail = create_from_entry(state, &entry, None).await?;
                    created.push(detail);
                    continue;
                }
            }
        }

        let detail = create_from_entry(state, &entry, Some(entry.id.clone())).await?;
        created.push(detail);
    }

    Ok(ImportProfilesResponse {
        created,
        skipped,
        replaced,
        needs_regeneration,
    })
}

async fn replace_profile(state: &AppState, entry: &BundleProfileEntry) -> Result<(), ServiceError> {
    let profile_id = entry.id.clone();
    let runtime = RuntimeRepository::new(state.db.clone());
    runtime.assert_not_running(&profile_id).await?;

    let paths = profile_dirs::profile_paths(&state.config, &profile_id);
    profile_dirs::delete_profile_dirs(&paths)?;
    ProfileRepository::new(state.db.clone())
        .delete(&profile_id)
        .await?;

    create_from_entry(state, entry, Some(profile_id)).await?;
    Ok(())
}

pub async fn create_profile_from_bundle_entry(
    state: &AppState,
    entry: &BundleProfileEntry,
    forced_id: Option<String>,
) -> Result<ProfileDetail, ServiceError> {
    create_from_entry(state, entry, forced_id).await
}

async fn create_from_entry(
    state: &AppState,
    entry: &BundleProfileEntry,
    forced_id: Option<String>,
) -> Result<ProfileDetail, ServiceError> {
    let valid = profile_validation::validate_create(intent_base_types::CreateProfileRequest {
        name: entry.name.clone(),
        remark: entry.remark.clone(),
        tags: entry.tags.clone(),
        seed: Some(entry.seed.clone()),
    })?;

    let id = forced_id.unwrap_or_else(|| format!("profile_{}", Uuid::new_v4().simple()));
    let now = now_rfc3339();
    let paths = profile_dirs::create_profile_dirs(&state.config, &id)?;

    let persona_result = write_imported_persona(&paths.persona, &entry.persona);
    let (persona_hash, persona) = match persona_result {
        Ok(v) => v,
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
        seed: entry.seed.clone(),
        fingerprint_schema_version: persona.schema_version,
        user_data_path: paths.user_data.to_string_lossy().to_string(),
        persona_path: paths.persona.to_string_lossy().to_string(),
        report_dir: paths.reports.to_string_lossy().to_string(),
        log_dir: paths.logs.to_string_lossy().to_string(),
        persona_hash: Some(persona_hash.clone()),
        created_at: now.clone(),
        updated_at: now,
    };

    let result: Result<ProfileDetail, ServiceError> = async {
        let mut detail = profiles.create(record).await?;
        runtime.init_stopped(&detail.id).await?;
        let summary = persona::build_summary(&persona, &persona_hash, &[]);
        snapshots
            .create_snapshot(
                GeneratedPersona {
                    persona: persona.clone(),
                    persona_hash: persona_hash.clone(),
                    summary,
                    warnings: vec![],
                }
                .to_snapshot_record(&detail.id, &paths.persona),
            )
            .await?;

        if let Some(proxy) = &entry.proxy {
            upsert_proxy_from_request(state, &detail.id, proxy).await?;
        }

        detail.runtime = runtime.get_runtime(&detail.id).await?;
        Ok(detail)
    }
    .await;

    match result {
        Ok(detail) => Ok(detail),
        Err(err) => {
            let _ = profiles.delete(&id).await;
            let _ = profile_dirs::delete_profile_dirs(&paths);
            Err(err)
        }
    }
}

fn write_imported_persona(
    persona_path: &std::path::Path,
    persona: &PersonaV1,
) -> Result<(String, PersonaV1), ServiceError> {
    validator::validate_persona(persona)?;
    let hash = writer::write_persona_snapshot(persona_path, persona)?;
    Ok((hash, persona.clone()))
}

async fn upsert_proxy_from_request(
    state: &AppState,
    profile_id: &str,
    proxy: &ProxyConfigRequest,
) -> Result<(), ServiceError> {
    if proxy.host.trim().is_empty() {
        return Ok(());
    }
    let password_ref = proxy
        .password
        .as_deref()
        .filter(|p| !p.is_empty())
        .map(|password| state.secret_store.protect(password))
        .transpose()?;

    ProxyConfigRepository::new(state.db.clone())
        .upsert_proxy_config(
            profile_id,
            ProxyConfigInput {
                proxy_type: proxy.proxy_type,
                host: proxy.host.trim().to_string(),
                port: proxy.port,
                username: proxy
                    .username
                    .as_deref()
                    .map(str::trim)
                    .filter(|u| !u.is_empty())
                    .map(str::to_string),
                password_ref,
                bypass_list: proxy
                    .bypass_list
                    .iter()
                    .map(|r| r.trim().to_string())
                    .filter(|r| !r.is_empty())
                    .collect(),
            },
        )
        .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use intent_base_types::BundleExportOptions;

    #[test]
    fn bundle_schema_version_rejected() {
        let bundle = ProfileBundleV1 {
            schema_version: 2,
            exported_at: "2026-01-01T00:00:00Z".to_string(),
            profiles: vec![],
            options: Default::default(),
        };
        assert!(validate_bundle(&bundle).is_err());
    }

    #[test]
    fn bundle_empty_rejected() {
        let bundle = ProfileBundleV1 {
            schema_version: 1,
            exported_at: "2026-01-01T00:00:00Z".to_string(),
            profiles: vec![],
            options: BundleExportOptions::default(),
        };
        let err = validate_bundle(&bundle).unwrap_err();
        match err {
            ServiceError::ProfileValidation { code, .. } => assert_eq!(code, "BUNDLE_EMPTY"),
            other => panic!("unexpected error: {other:?}"),
        }
    }

    #[test]
    fn entry_needs_regeneration_when_fonts_seed_missing() {
        use intent_base_types::{BundleProfileEntry, PersonaV1, PersonaScreen, UserAgentMetadata, WebRtcPolicy};

        let entry = BundleProfileEntry {
            id: "profile_x".to_string(),
            name: "X".to_string(),
            seed: "seed".to_string(),
            remark: None,
            tags: vec![],
            persona: PersonaV1 {
                schema_version: 1,
                seed: "seed".to_string(),
                ua: String::new(),
                ua_metadata: UserAgentMetadata {
                    platform: String::new(),
                    platform_version: String::new(),
                    architecture: String::new(),
                    bitness: String::new(),
                    mobile: false,
                    brands: vec![],
                    full_version_list: vec![],
                    ua_full_version: None,
                },
                accept_language: String::new(),
                languages: vec![],
                timezone_id: String::new(),
                screen: PersonaScreen {
                    width: 1920,
                    height: 1080,
                    device_scale_factor: 1.0,
                    taskbar_reserved_height: 40,
                    taskbar_reserved_width: 0,
                    avail_top: 0,
                    avail_left: 0,
                },
                hardware_concurrency: 8,
                device_memory: 8,
                canvas_noise_seed: "canvas".to_string(),
                audio_noise_seed: "audio".to_string(),
                fonts_seed: String::new(),
                webgl_vendor: String::new(),
                webgl_renderer: String::new(),
                webgl_params_profile: None,
                canvas_dither_preset: None,
                font_profile_id: None,
                webrtc_policy: WebRtcPolicy::DisableNonProxiedUdp,
            },
            proxy: None,
        };
        assert!(entry_needs_regeneration(&entry));
    }
}
