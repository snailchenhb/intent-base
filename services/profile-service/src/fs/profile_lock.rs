use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::config::Config;
use crate::error::ServiceError;
use crate::fs::layout;
use crate::time::now_rfc3339;

/// On-disk contents of a `profile.lock` file.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LockFileContent {
    pub profile_id: String,
    pub pid: u32,
    pub created_at: String,
    pub owner: String,
}

/// RAII guard that removes the lock file on drop. Stage 1 only exercises this in
/// tests; stage 2 holds the guard for the lifetime of a launched Chromium.
pub struct ProfileLockGuard {
    lock_path: PathBuf,
}

impl ProfileLockGuard {
    pub fn path(&self) -> &Path {
        &self.lock_path
    }
}

impl Drop for ProfileLockGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.lock_path);
    }
}

/// Try to acquire the Profile lock. A stale lock (owner process no longer
/// alive) is cleared first; a live lock yields `ProfileLocked`.
pub fn try_acquire_profile_lock(
    config: &Config,
    profile_id: &str,
) -> Result<ProfileLockGuard, ServiceError> {
    let lock_path = layout::profile_lock_path(config, profile_id);
    if lock_path.exists() {
        clear_stale_lock(config, profile_id)?;
    }

    let content = LockFileContent {
        profile_id: profile_id.to_string(),
        pid: std::process::id(),
        created_at: now_rfc3339(),
        owner: "profile-service".to_string(),
    };
    let json =
        serde_json::to_vec_pretty(&content).map_err(|err| ServiceError::FileSystem(err.to_string()))?;

    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&lock_path)
        .map_err(|err| {
            if err.kind() == std::io::ErrorKind::AlreadyExists {
                ServiceError::ProfileLocked(profile_id.to_string())
            } else {
                ServiceError::FileSystem(format!("{}: {err}", lock_path.display()))
            }
        })?;
    file.write_all(&json)
        .map_err(|err| ServiceError::FileSystem(err.to_string()))?;

    Ok(ProfileLockGuard { lock_path })
}

/// Whether a Profile currently holds a live lock.
pub fn is_profile_locked(config: &Config, profile_id: &str) -> bool {
    let lock_path = layout::profile_lock_path(config, profile_id);
    match read_lock(&lock_path) {
        Some(content) => process_is_alive(content.pid),
        None => false,
    }
}

/// Remove the lock file when its owner process is gone. Returns `ProfileLocked`
/// when the owner is still alive, so callers never clobber a live lock.
pub fn clear_stale_lock(config: &Config, profile_id: &str) -> Result<(), ServiceError> {
    let lock_path = layout::profile_lock_path(config, profile_id);
    match read_lock(&lock_path) {
        Some(content) if process_is_alive(content.pid) => {
            Err(ServiceError::ProfileLocked(profile_id.to_string()))
        }
        Some(_) => remove_lock(&lock_path),
        None => {
            // Unreadable or absent lock content: treat any leftover file as
            // removable garbage.
            if lock_path.exists() {
                remove_lock(&lock_path)?;
            }
            Ok(())
        }
    }
}

fn remove_lock(lock_path: &Path) -> Result<(), ServiceError> {
    fs::remove_file(lock_path)
        .map_err(|err| ServiceError::FileSystem(format!("{}: {err}", lock_path.display())))
}

fn read_lock(path: &Path) -> Option<LockFileContent> {
    let bytes = fs::read(path).ok()?;
    serde_json::from_slice(&bytes).ok()
}

#[cfg(windows)]
fn process_is_alive(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};

    if pid == 0 {
        return false;
    }
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        // `as usize` is valid whether HANDLE is `isize` or a raw pointer; a null
        // / zero handle means the process could not be opened (treated as dead).
        if (handle as usize) == 0 {
            return false;
        }
        CloseHandle(handle);
        true
    }
}

#[cfg(not(windows))]
fn process_is_alive(_pid: u32) -> bool {
    // Conservative on non-Windows: assume alive so we never clear a lock we
    // cannot verify. Stage 1 targets Windows.
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_config() -> (Config, std::path::PathBuf) {
        let tmp =
            std::env::temp_dir().join(format!("ib-lock-{}", uuid::Uuid::new_v4().simple()));
        (Config::with_data_dir(tmp.clone()), tmp)
    }

    #[test]
    fn acquire_and_release() {
        let (config, tmp) = temp_config();
        crate::fs::profile_dirs::create_profile_dirs(&config, "p1").unwrap();
        {
            let guard = try_acquire_profile_lock(&config, "p1").unwrap();
            assert!(guard.path().exists());
            assert!(is_profile_locked(&config, "p1"));
        }
        // Dropped guard removes the lock.
        assert!(!layout::profile_lock_path(&config, "p1").exists());
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn clears_stale_lock_from_dead_pid() {
        let (config, tmp) = temp_config();
        crate::fs::profile_dirs::create_profile_dirs(&config, "p2").unwrap();
        let lock_path = layout::profile_lock_path(&config, "p2");

        let stale = LockFileContent {
            profile_id: "p2".to_string(),
            pid: u32::MAX, // implausible pid -> treated as dead
            created_at: now_rfc3339(),
            owner: "ghost".to_string(),
        };
        fs::write(&lock_path, serde_json::to_vec(&stale).unwrap()).unwrap();

        clear_stale_lock(&config, "p2").unwrap();
        assert!(!lock_path.exists());

        // After clearing, acquisition should succeed.
        let guard = try_acquire_profile_lock(&config, "p2").unwrap();
        assert!(guard.path().exists());
        drop(guard);
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
