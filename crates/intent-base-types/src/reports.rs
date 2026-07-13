//! Detection report index types (v1.0.0).

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ReportStatus {
    Success,
    Partial,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportIndexEntry {
    pub id: String,
    pub profile_id: String,
    pub created_at: String,
    pub suite: String,
    pub status: ReportStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub canvas_hash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_hash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub webrtc_local_ip_leak: Option<bool>,
    pub error_count: u32,
    pub target_ok: u32,
    pub target_total: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timezone_aligned: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportListResponse {
    pub items: Vec<ReportIndexEntry>,
    pub total: u32,
    pub limit: u32,
    pub offset: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportListQuery {
    pub limit: Option<u32>,
    pub offset: Option<u32>,
    #[serde(default)]
    pub profile_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportCompareQuery {
    pub profile_id: String,
    pub run_a: String,
    pub run_b: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportChange {
    pub path: String,
    pub before: Value,
    pub after: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportCompareResponse {
    pub baseline: String,
    pub current: String,
    pub changed: bool,
    pub changes: Vec<ReportChange>,
}
