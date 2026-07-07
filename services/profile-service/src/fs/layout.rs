use std::path::{Path, PathBuf};

use crate::config::Config;
use crate::error::ServiceError;

/// Stage 0 runtime subdirectories, created on first launch.
const RUNTIME_SUBDIRS: &[&str] = &["db", "profiles", "logs", "reports", "bin"];

/// Ensure the runtime directory tree exists. Idempotent: safe to call on every
/// startup.
pub fn ensure_runtime_dirs(config: &Config) -> Result<(), ServiceError> {
    create_dir(&config.data_dir)?;

    for sub in RUNTIME_SUBDIRS {
        create_dir(&config.data_dir.join(sub))?;
    }

    // Reserve the Chromium binary directory for stage 2.
    create_dir(&config.data_dir.join("bin").join("chromium"))?;
    create_dir(&templates_dir(config))?;

    Ok(())
}

/// User-defined profile templates: `runtime/templates`.
pub fn templates_dir(config: &Config) -> PathBuf {
    config.data_dir.join("templates")
}

/// Path to the rolling service log file under `runtime/logs`.
pub fn service_log_path(config: &Config) -> PathBuf {
    config.data_dir.join("logs").join("profile-service.log")
}

/// Root directory holding every Profile's data: `runtime/profiles`.
pub fn profiles_root(config: &Config) -> PathBuf {
    config.data_dir.join("profiles")
}

/// Per-Profile root directory: `runtime/profiles/<profile_id>`.
pub fn profile_root(config: &Config, profile_id: &str) -> PathBuf {
    profiles_root(config).join(profile_id)
}

/// Chromium user-data directory for a Profile.
pub fn profile_user_data_path(config: &Config, profile_id: &str) -> PathBuf {
    profile_root(config, profile_id).join("user_data")
}

/// Persona JSON file for a Profile.
pub fn profile_persona_path(config: &Config, profile_id: &str) -> PathBuf {
    profile_root(config, profile_id).join("persona.json")
}

/// Detection report directory for a Profile.
pub fn profile_report_dir(config: &Config, profile_id: &str) -> PathBuf {
    profile_root(config, profile_id).join("reports")
}

/// Per-Profile log directory.
pub fn profile_log_dir(config: &Config, profile_id: &str) -> PathBuf {
    profile_root(config, profile_id).join("logs")
}

/// Lock file path for a Profile.
pub fn profile_lock_path(config: &Config, profile_id: &str) -> PathBuf {
    profile_root(config, profile_id).join("profile.lock")
}

fn create_dir(path: &Path) -> Result<(), ServiceError> {
    std::fs::create_dir_all(path).map_err(|err| {
        ServiceError::DataDirInit(format!("{}: {err}", path.display()))
    })
}
