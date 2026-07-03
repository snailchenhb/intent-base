//! API DTOs for stage 2 browser lifecycle: launch, stop, and status.

use serde::{Deserialize, Serialize};

use crate::runtime::ProfileStatus;

/// Request body for `POST /api/v1/profiles/:profile_id/launch`.
///
/// `extra_args` is an allow-listed escape hatch only; the service rejects any
/// argument that would override isolation-critical flags (`--user-data-dir`,
/// `--remote-debugging-port`, `--headless`, ...).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchProfileRequest {
    #[serde(default)]
    pub extra_args: Option<Vec<String>>,

    /// Debug-only escape hatch. When `true`, the pre-launch proxy connectivity
    /// check is skipped. The UI and SDK never set this; skips are logged.
    #[serde(default)]
    pub skip_proxy_check: Option<bool>,
}

/// Response body for a successful launch.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchProfileResponse {
    pub profile_id: String,
    pub status: ProfileStatus,
    pub pid: i64,
    pub cdp_endpoint: String,
    pub devtools_port: u16,
    pub user_data_path: String,
    pub browser_log_path: String,
}

/// Response body for `POST /api/v1/profiles/:profile_id/stop`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StopProfileResponse {
    pub profile_id: String,
    pub status: ProfileStatus,
    pub exit_code: Option<i32>,
}

/// Response body for `GET /api/v1/profiles/:profile_id/status`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileStatusResponse {
    pub profile_id: String,
    pub status: ProfileStatus,
    pub pid: Option<i64>,
    pub cdp_endpoint: Option<String>,
    pub started_at: Option<String>,
    pub stopped_at: Option<String>,
    pub last_error: Option<String>,
}
