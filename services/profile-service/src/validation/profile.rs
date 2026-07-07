use intent_base_types::{CreateProfileRequest, UpdateProfileRequest};

use crate::error::ServiceError;

const NAME_MAX: usize = 64;
const REMARK_MAX: usize = 512;
const TAGS_MAX: usize = 20;
const TAG_MAX: usize = 32;
const SEED_MAX: usize = 128;

/// Sanitized create input ready for persistence.
#[derive(Debug)]
pub struct ValidatedCreate {
    pub name: String,
    pub remark: String,
    pub tags: Vec<String>,
    pub seed: Option<String>,
}

/// Sanitized update input; `None` means "leave unchanged".
#[derive(Debug)]
pub struct ValidatedUpdate {
    pub name: Option<String>,
    pub remark: Option<String>,
    pub tags: Option<Vec<String>>,
}

fn invalid(code: &'static str, message: impl Into<String>) -> ServiceError {
    ServiceError::ProfileValidation {
        code,
        message: message.into(),
    }
}

pub fn validate_create(req: CreateProfileRequest) -> Result<ValidatedCreate, ServiceError> {
    let name = validate_name(Some(req.name))?
        .ok_or_else(|| invalid("PROFILE_NAME_REQUIRED", "name is required"))?;
    let remark = validate_remark(req.remark)?.unwrap_or_default();
    let tags = validate_tags(req.tags)?;
    let seed = validate_seed(req.seed)?;

    Ok(ValidatedCreate {
        name,
        remark,
        tags,
        seed,
    })
}

pub fn validate_update(req: UpdateProfileRequest) -> Result<ValidatedUpdate, ServiceError> {
    let name = match req.name {
        Some(_) => validate_name(req.name)?,
        None => None,
    };
    let remark = match req.remark {
        Some(_) => validate_remark(req.remark)?,
        None => None,
    };
    let tags = match req.tags {
        Some(tags) => Some(validate_tags(tags)?),
        None => None,
    };

    Ok(ValidatedUpdate { name, remark, tags })
}

fn validate_name(name: Option<String>) -> Result<Option<String>, ServiceError> {
    let Some(raw) = name else {
        return Ok(None);
    };
    let trimmed = raw.trim().to_string();
    if trimmed.is_empty() {
        return Err(invalid("PROFILE_NAME_REQUIRED", "name is required"));
    }
    if trimmed.chars().count() > NAME_MAX {
        return Err(invalid(
            "PROFILE_NAME_TOO_LONG",
            format!("name must be at most {NAME_MAX} characters"),
        ));
    }
    Ok(Some(trimmed))
}

fn validate_remark(remark: Option<String>) -> Result<Option<String>, ServiceError> {
    let Some(raw) = remark else {
        return Ok(None);
    };
    let trimmed = raw.trim().to_string();
    if trimmed.chars().count() > REMARK_MAX {
        return Err(invalid(
            "PROFILE_REMARK_TOO_LONG",
            format!("remark must be at most {REMARK_MAX} characters"),
        ));
    }
    Ok(Some(trimmed))
}

fn validate_tags(tags: Vec<String>) -> Result<Vec<String>, ServiceError> {
    if tags.len() > TAGS_MAX {
        return Err(invalid(
            "PROFILE_TAGS_TOO_MANY",
            format!("at most {TAGS_MAX} tags are allowed"),
        ));
    }
    let mut out = Vec::with_capacity(tags.len());
    for tag in tags {
        let trimmed = tag.trim().to_string();
        if trimmed.is_empty() || trimmed.chars().count() > TAG_MAX {
            return Err(invalid(
                "PROFILE_TAG_INVALID",
                format!("each tag must be 1-{TAG_MAX} characters"),
            ));
        }
        out.push(trimmed);
    }
    Ok(out)
}

fn validate_seed(seed: Option<String>) -> Result<Option<String>, ServiceError> {
    let Some(raw) = seed else {
        return Ok(None);
    };
    let trimmed = raw.trim().to_string();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.chars().count() > SEED_MAX {
        return Err(invalid(
            "PROFILE_SEED_TOO_LONG",
            format!("seed must be at most {SEED_MAX} characters"),
        ));
    }
    Ok(Some(trimmed))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create(name: &str) -> CreateProfileRequest {
        CreateProfileRequest {
            name: name.to_string(),
            remark: None,
            tags: vec![],
            seed: None,
        }
    }

    #[test]
    fn rejects_empty_name() {
        let err = validate_create(create("   ")).unwrap_err();
        assert_eq!(err.code(), "PROFILE_NAME_REQUIRED");
    }

    #[test]
    fn trims_name() {
        let ok = validate_create(create("  Amazon US  ")).unwrap();
        assert_eq!(ok.name, "Amazon US");
    }

    #[test]
    fn rejects_long_name() {
        let long = "x".repeat(NAME_MAX + 1);
        let err = validate_create(create(&long)).unwrap_err();
        assert_eq!(err.code(), "PROFILE_NAME_TOO_LONG");
    }

    #[test]
    fn rejects_too_many_tags() {
        let mut req = create("ok");
        req.tags = (0..TAGS_MAX + 1).map(|i| format!("t{i}")).collect();
        let err = validate_create(req).unwrap_err();
        assert_eq!(err.code(), "PROFILE_TAGS_TOO_MANY");
    }

    #[test]
    fn rejects_blank_tag() {
        let mut req = create("ok");
        req.tags = vec!["good".to_string(), "  ".to_string()];
        let err = validate_create(req).unwrap_err();
        assert_eq!(err.code(), "PROFILE_TAG_INVALID");
    }

    #[test]
    fn update_leaves_unset_fields_none() {
        let validated = validate_update(UpdateProfileRequest {
            name: None,
            remark: None,
            tags: None,
        })
        .unwrap();
        assert!(validated.name.is_none());
        assert!(validated.remark.is_none());
        assert!(validated.tags.is_none());
    }
}
