use serde::{Deserialize, Serialize};

/// Lifecycle state of a Profile. Serialized in lowercase to match the API and
/// the `profiles.status` text column.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProfileStatus {
    Stopped,
    Starting,
    Running,
    Stopping,
    Failed,
}

impl ProfileStatus {
    /// Value stored in the `profiles.status` column.
    pub fn as_db(&self) -> &'static str {
        match self {
            ProfileStatus::Stopped => "stopped",
            ProfileStatus::Starting => "starting",
            ProfileStatus::Running => "running",
            ProfileStatus::Stopping => "stopping",
            ProfileStatus::Failed => "failed",
        }
    }

    /// Parse a status from its stored text. Unknown values fall back to
    /// `Stopped` so a corrupted row never crashes a read.
    pub fn from_db(raw: &str) -> Self {
        match raw {
            "starting" => ProfileStatus::Starting,
            "running" => ProfileStatus::Running,
            "stopping" => ProfileStatus::Stopping,
            "failed" => ProfileStatus::Failed,
            _ => ProfileStatus::Stopped,
        }
    }

    /// True while the Profile is mid-lifecycle and must not be deleted.
    pub fn is_active(&self) -> bool {
        matches!(
            self,
            ProfileStatus::Starting | ProfileStatus::Running | ProfileStatus::Stopping
        )
    }
}

impl Default for ProfileStatus {
    fn default() -> Self {
        ProfileStatus::Stopped
    }
}

/// Runtime details for a launched Profile. Populated from `profile_runtime`.
/// Stage 1 only ever produces `None` (stopped) Profiles; stage 2 fills these in.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileRuntime {
    pub pid: Option<i64>,
    pub cdp_endpoint: Option<String>,
    pub devtools_port: Option<u16>,
    pub browser_log_path: Option<String>,
    pub started_at: Option<String>,
    pub stopped_at: Option<String>,
    pub last_error: Option<String>,
}
