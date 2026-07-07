use intent_base_types::{
    BundleExportOptions, BundleProfileEntry, ProfileBundleV1, ProxyConfigRequest,
};

use crate::error::ServiceError;
use crate::fs::profile_dirs;
use crate::persona::writer::read_persona_snapshot;
use crate::state::AppState;
use crate::storage::profiles::ProfileRepository;
use crate::storage::proxy_configs::ProxyConfigRepository;
use crate::time::now_rfc3339;

/// Build a v1 bundle for the given profile ids (empty = all profiles).
pub async fn export_profiles(
    state: &AppState,
    ids: Option<Vec<String>>,
) -> Result<ProfileBundleV1, ServiceError> {
    let profiles = ProfileRepository::new(state.db.clone());
    let proxy_repo = ProxyConfigRepository::new(state.db.clone());
    let all = profiles.list().await?;

    let selected: Vec<_> = match ids {
        Some(ids) if !ids.is_empty() => all.into_iter().filter(|p| ids.contains(&p.id)).collect(),
        _ => all,
    };

    let mut entries = Vec::with_capacity(selected.len());
    for summary in selected {
        let detail = profiles
            .get(&summary.id)
            .await?
            .ok_or_else(|| ServiceError::ProfileNotFound(summary.id.clone()))?;
        let paths = profile_dirs::profile_paths(&state.config, &summary.id);
        let persona = read_persona_snapshot(&paths.persona)?;
        let proxy = proxy_repo
            .get_proxy_detail(&summary.id)
            .await?
            .map(|detail| ProxyConfigRequest {
                proxy_type: detail.proxy_type,
                host: detail.host,
                port: detail.port,
                username: detail.username,
                password: None,
                bypass_list: detail.bypass_list,
            });

        entries.push(BundleProfileEntry {
            id: summary.id,
            name: detail.name,
            seed: detail.seed,
            remark: Some(detail.remark).filter(|r| !r.is_empty()),
            tags: detail.tags,
            persona,
            proxy,
        });
    }

    Ok(ProfileBundleV1 {
        schema_version: 1,
        exported_at: now_rfc3339(),
        profiles: entries,
        options: BundleExportOptions::default(),
    })
}
