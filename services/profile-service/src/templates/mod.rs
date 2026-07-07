//! Profile template list, save, and create-from-template.

use intent_base_types::{
    BundleProfileEntry, CreateFromTemplateRequest, ProfileDetail, ProfileTemplateV1,
    SaveTemplateRequest, SaveTemplateResponse, TemplateListResponse, TemplateSummary,
};
use uuid::Uuid;

use crate::error::ServiceError;
use crate::fs::profile_dirs;
use crate::import_export::create_profile_from_bundle_entry;
use crate::persona::writer::read_persona_snapshot;
use crate::state::AppState;
use crate::storage::profiles::ProfileRepository;
use crate::storage::proxy_configs::ProxyConfigRepository;
use crate::time::now_rfc3339;

mod builtin;
mod store;

pub use builtin::builtin_templates;

pub fn list_templates(state: &AppState) -> Result<TemplateListResponse, ServiceError> {
    let mut items: Vec<TemplateSummary> = builtin::builtin_templates()?
        .into_iter()
        .map(to_summary)
        .collect();

    for template in store::list_user_templates(&state.config)? {
        items.push(to_summary(template));
    }

    items.sort_by(|a, b| {
        b.builtin
            .cmp(&a.builtin)
            .then_with(|| a.name.cmp(&b.name))
    });

    Ok(TemplateListResponse { items })
}

pub fn get_template(state: &AppState, id: &str) -> Result<ProfileTemplateV1, ServiceError> {
    if let Some(template) = builtin::builtin_templates()?
        .into_iter()
        .find(|t| t.id == id)
    {
        return Ok(template);
    }
    store::get_user_template(&state.config, id)?.ok_or_else(|| {
        ServiceError::ProfileValidation {
            code: "TEMPLATE_NOT_FOUND",
            message: format!("template not found: {id}"),
        }
    })
}

pub async fn create_from_template(
    state: &AppState,
    body: CreateFromTemplateRequest,
) -> Result<ProfileDetail, ServiceError> {
    let template = get_template(state, &body.template_id)?;
    let name = body
        .name
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| template.name.clone());
    let mut tags = body.tags.unwrap_or_else(|| template.tags.clone());
    if !tags.iter().any(|t| t.starts_with("template:")) {
        tags.push(format!("template:{}", template.id));
    }

    let entry = BundleProfileEntry {
        id: format!("profile_{}", Uuid::new_v4().simple()),
        name,
        seed: template.seed.clone(),
        remark: body.remark,
        tags,
        persona: template.persona.clone(),
        proxy: template.proxy.clone(),
    };

    create_profile_from_bundle_entry(state, &entry, None).await
}

pub async fn save_template_from_profile(
    state: &AppState,
    body: SaveTemplateRequest,
) -> Result<SaveTemplateResponse, ServiceError> {
    let profiles = ProfileRepository::new(state.db.clone());
    let detail = profiles
        .get(&body.profile_id)
        .await?
        .ok_or_else(|| ServiceError::ProfileNotFound(body.profile_id.clone()))?;

    let paths = profile_dirs::profile_paths(&state.config, &detail.id);
    let persona = read_persona_snapshot(&paths.persona)?;
    let proxy = ProxyConfigRepository::new(state.db.clone())
        .get_proxy_detail(&detail.id)
        .await?
        .map(|p| intent_base_types::ProxyConfigRequest {
            proxy_type: p.proxy_type,
            host: p.host,
            port: p.port,
            username: p.username,
            password: None,
            bypass_list: p.bypass_list,
        });

    let id = body
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| store::slugify_template_id(&detail.name));

    store::validate_template_id(&id)?;

    if builtin::builtin_templates()?
        .iter()
        .any(|t| t.id == id)
    {
        return Err(ServiceError::ProfileValidation {
            code: "TEMPLATE_ID_RESERVED",
            message: format!("template id reserved by built-in template: {id}"),
        });
    }

    let template = ProfileTemplateV1 {
        schema_version: 1,
        id: id.clone(),
        name: body.name.unwrap_or_else(|| detail.name.clone()),
        description: body.description.unwrap_or_else(|| {
            format!("Saved from profile {}", detail.id)
        }),
        seed: detail.seed.clone(),
        tags: {
            let mut tags = detail.tags.clone();
            let marker = format!("template:{id}");
            if !tags.iter().any(|t| t == &marker) {
                tags.push(marker);
            }
            tags
        },
        persona,
        proxy,
        builtin: false,
        updated_at: Some(now_rfc3339()),
    };

    store::save_user_template(&state.config, &template)?;

    Ok(SaveTemplateResponse { template })
}

fn to_summary(template: ProfileTemplateV1) -> TemplateSummary {
    TemplateSummary {
        id: template.id,
        name: template.name,
        description: template.description,
        seed: template.seed,
        tags: template.tags,
        builtin: template.builtin,
        updated_at: template.updated_at,
    }
}

#[cfg(test)]
mod tests {
    use super::store::slugify_template_id;

    #[test]
    fn slugify_normalizes_name() {
        assert_eq!(slugify_template_id("  My Profile!  "), "my-profile");
        assert_eq!(slugify_template_id("   "), "template");
    }
}
