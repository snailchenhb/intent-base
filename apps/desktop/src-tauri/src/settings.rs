//! Local desktop UI settings, persisted to the app config directory.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

const DEFAULT_SERVICE_URL: &str = "http://127.0.0.1:17390";
const DEFAULT_LOG_TAIL_BYTES: u64 = 128 * 1024;
const SETTINGS_FILE: &str = "desktop-settings.json";

/// Settings shape shared with the React UI (camelCase on the wire).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopSettings {
    pub service_url: String,
    pub data_dir: PathBuf,
    pub chromium_path: Option<PathBuf>,
    pub reports_dir: PathBuf,
    pub close_to_tray: bool,
    pub auto_start_service: bool,
    pub detection_runner_command: Option<String>,
    pub log_tail_bytes: u64,
}

impl DesktopSettings {
    /// Build defaults rooted under the app data directory.
    pub fn defaults(app: &AppHandle) -> Self {
        let data_dir = app
            .path()
            .app_data_dir()
            .map(|d| d.join("runtime"))
            .unwrap_or_else(|_| PathBuf::from("./runtime"));
        let reports_dir = data_dir.join("reports");
        Self {
            service_url: DEFAULT_SERVICE_URL.to_string(),
            data_dir,
            chromium_path: None,
            reports_dir,
            close_to_tray: true,
            auto_start_service: true,
            detection_runner_command: None,
            log_tail_bytes: DEFAULT_LOG_TAIL_BYTES,
        }
    }

    /// Profile Service base URL without a trailing `/api/v1` or slashes; this is
    /// the root the Node SDK / detection-runner expect.
    pub fn service_root(&self) -> String {
        let trimmed = self.service_url.trim_end_matches('/');
        trimmed
            .strip_suffix("/api/v1")
            .unwrap_or(trimmed)
            .trim_end_matches('/')
            .to_string()
    }
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("CONFIG_DIR_FAILED: {e}"))?;
    Ok(dir.join(SETTINGS_FILE))
}

/// Load settings from disk, falling back to defaults for missing/invalid files.
pub fn load(app: &AppHandle) -> DesktopSettings {
    let defaults = DesktopSettings::defaults(app);
    let path = match settings_path(app) {
        Ok(p) => p,
        Err(_) => return defaults,
    };
    match std::fs::read_to_string(&path) {
        Ok(raw) => serde_json::from_str::<DesktopSettings>(&raw).unwrap_or(defaults),
        Err(_) => defaults,
    }
}

/// Persist settings to the app config directory, creating it if needed.
pub fn save(app: &AppHandle, settings: &DesktopSettings) -> Result<(), String> {
    let path = settings_path(app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("CONFIG_DIR_FAILED: {e}"))?;
    }
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("SERIALIZE_FAILED: {e}"))?;
    std::fs::write(&path, json).map_err(|e| format!("WRITE_FAILED: {e}"))
}
