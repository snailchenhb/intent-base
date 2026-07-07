//! Read and write user-defined templates on disk.

use std::path::{Path, PathBuf};

use intent_base_types::ProfileTemplateV1;

use crate::config::Config;
use crate::error::ServiceError;
use crate::fs::layout;

fn template_path(config: &Config, id: &str) -> PathBuf {
    layout::templates_dir(config).join(format!("{id}.json"))
}

pub(crate) fn validate_template_id(id: &str) -> Result<(), ServiceError> {
    if id.is_empty() || id.len() > 64 {
        return Err(ServiceError::ProfileValidation {
            code: "TEMPLATE_ID_INVALID",
            message: "template id must be 1-64 characters".to_string(),
        });
    }
    if !id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(ServiceError::ProfileValidation {
            code: "TEMPLATE_ID_INVALID",
            message: "template id may only contain letters, digits, - and _".to_string(),
        });
    }
    Ok(())
}

pub fn list_user_templates(config: &Config) -> Result<Vec<ProfileTemplateV1>, ServiceError> {
    let dir = layout::templates_dir(config);
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return Ok(Vec::new());
    };

    let mut items = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if let Ok(template) = read_template_file(&path) {
            items.push(template);
        }
    }
    items.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(items)
}

pub fn get_user_template(config: &Config, id: &str) -> Result<Option<ProfileTemplateV1>, ServiceError> {
    validate_template_id(id)?;
    let path = template_path(config, id);
    if !path.is_file() {
        return Ok(None);
    }
    Ok(Some(read_template_file(&path)?))
}

pub fn save_user_template(config: &Config, template: &ProfileTemplateV1) -> Result<(), ServiceError> {
    validate_template_id(&template.id)?;
    let path = template_path(config, &template.id);
    let json = serde_json::to_string_pretty(template).map_err(|err| {
        ServiceError::ProfileValidation {
            code: "TEMPLATE_SERIALIZE_FAILED",
            message: err.to_string(),
        }
    })?;
    std::fs::write(&path, json).map_err(|err| {
        ServiceError::FileSystem(format!("write {}: {err}", path.display()))
    })
}

pub fn delete_user_template(config: &Config, id: &str) -> Result<bool, ServiceError> {
    validate_template_id(id)?;
    let path = template_path(config, id);
    if !path.is_file() {
        return Ok(false);
    }
    std::fs::remove_file(&path).map_err(|err| {
        ServiceError::FileSystem(format!("delete {}: {err}", path.display()))
    })?;
    Ok(true)
}

fn read_template_file(path: &Path) -> Result<ProfileTemplateV1, ServiceError> {
    let raw = std::fs::read_to_string(path).map_err(|err| {
        ServiceError::FileSystem(format!("read {}: {err}", path.display()))
    })?;
    let template: ProfileTemplateV1 = serde_json::from_str(&raw).map_err(|err| {
        ServiceError::ProfileValidation {
            code: "TEMPLATE_PARSE_FAILED",
            message: err.to_string(),
        }
    })?;
    if template.schema_version != 1 {
        return Err(ServiceError::ProfileValidation {
            code: "TEMPLATE_SCHEMA_UNSUPPORTED",
            message: format!("unsupported template schemaVersion {}", template.schema_version),
        });
    }
    Ok(template)
}

pub fn slugify_template_id(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut prev_hyphen = false;
    for ch in input.trim().to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_hyphen = false;
        } else if !prev_hyphen {
            out.push('-');
            prev_hyphen = true;
        }
    }
    let trimmed = out.trim_matches('-');
    if trimmed.is_empty() {
        "template".to_string()
    } else {
        trimmed.chars().take(64).collect()
    }
}
