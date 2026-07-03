use std::fs;
use std::path::PathBuf;

use crate::config::Config;
use crate::error::ServiceError;
use crate::fs::layout;

/// Resolved on-disk paths for a single Profile.
#[derive(Debug, Clone)]
pub struct ProfilePaths {
    pub root: PathBuf,
    pub user_data: PathBuf,
    pub persona: PathBuf,
    pub reports: PathBuf,
    pub logs: PathBuf,
    pub lock: PathBuf,
}

/// Compute (without creating) the path layout for a Profile.
pub fn profile_paths(config: &Config, profile_id: &str) -> ProfilePaths {
    ProfilePaths {
        root: layout::profile_root(config, profile_id),
        user_data: layout::profile_user_data_path(config, profile_id),
        persona: layout::profile_persona_path(config, profile_id),
        reports: layout::profile_report_dir(config, profile_id),
        logs: layout::profile_log_dir(config, profile_id),
        lock: layout::profile_lock_path(config, profile_id),
    }
}

/// Create the directory tree for a Profile. Idempotent.
pub fn create_profile_dirs(
    config: &Config,
    profile_id: &str,
) -> Result<ProfilePaths, ServiceError> {
    let paths = profile_paths(config, profile_id);
    for dir in [&paths.root, &paths.user_data, &paths.reports, &paths.logs] {
        fs::create_dir_all(dir)
            .map_err(|err| ServiceError::FileSystem(format!("{}: {err}", dir.display())))?;
    }
    Ok(paths)
}

/// Recursively remove a Profile's directory. No-op when it is already gone.
pub fn delete_profile_dirs(paths: &ProfilePaths) -> Result<(), ServiceError> {
    if paths.root.exists() {
        fs::remove_dir_all(&paths.root)
            .map_err(|err| ServiceError::FileSystem(format!("{}: {err}", paths.root.display())))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_are_rooted_under_profile_id() {
        let config = Config::with_data_dir(PathBuf::from("/tmp/intent-base"));
        let paths = profile_paths(&config, "profile_abc");
        assert!(paths.user_data.ends_with("profile_abc/user_data"));
        assert!(paths.persona.ends_with("profile_abc/persona.json"));
        assert!(paths.lock.ends_with("profile_abc/profile.lock"));
    }

    #[test]
    fn create_delete_roundtrip() {
        let tmp = std::env::temp_dir().join(format!("ib-test-{}", uuid::Uuid::new_v4().simple()));
        let config = Config::with_data_dir(tmp.clone());
        let paths = create_profile_dirs(&config, "profile_xyz").unwrap();
        assert!(paths.user_data.is_dir());

        delete_profile_dirs(&paths).unwrap();
        assert!(!paths.root.exists());
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
