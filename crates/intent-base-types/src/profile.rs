use serde::{Deserialize, Serialize};

use crate::runtime::{ProfileRuntime, ProfileStatus};

/// Compact Profile row for the list view.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileSummary {
    pub id: String,
    pub name: String,
    pub remark: String,
    pub tags: Vec<String>,
    pub status: ProfileStatus,
    pub proxy_label: Option<String>,
    pub updated_at: String,
    pub last_launched_at: Option<String>,
}

/// Full Profile detail for the detail view and create/update responses.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileDetail {
    pub id: String,
    pub name: String,
    pub remark: String,
    pub tags: Vec<String>,
    pub seed: String,
    pub fingerprint_schema_version: i64,
    pub user_data_path: String,
    pub persona_path: String,
    pub report_dir: String,
    pub log_dir: String,
    pub status: ProfileStatus,
    pub runtime: Option<ProfileRuntime>,
    pub created_at: String,
    pub updated_at: String,
}

/// Request body for `POST /api/v1/profiles`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProfileRequest {
    pub name: String,
    #[serde(default)]
    pub remark: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub seed: Option<String>,
}

/// Request body for `PATCH /api/v1/profiles/:profile_id`. Only mutable fields
/// are exposed; `seed`, paths, and schema version are immutable.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProfileRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub remark: Option<String>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
}

/// Response body for `GET /api/v1/profiles`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileListResponse {
    pub items: Vec<ProfileSummary>,
}
