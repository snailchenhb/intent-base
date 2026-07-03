use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use tokio::process::Child;

use crate::fs::profile_lock::ProfileLockGuard;

/// A Chromium child owned by the current service process, plus the resources
/// tied to its lifetime. Dropping the handle releases the Profile lock.
pub struct BrowserProcessHandle {
    pub profile_id: String,
    pub pid: i64,
    pub child: Child,
    pub lock_guard: ProfileLockGuard,
    pub cdp_endpoint: String,
    pub browser_log_path: PathBuf,
}

/// In-process map of running Chromium handles, keyed by Profile id.
///
/// Only browsers launched by *this* service process appear here. After a
/// service restart the map is empty and status must be recovered from SQLite +
/// pid liveness (see `status::is_pid_alive`).
#[derive(Clone, Default)]
pub struct BrowserProcessRegistry {
    inner: Arc<Mutex<HashMap<String, BrowserProcessHandle>>>,
}

impl BrowserProcessRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn insert(&self, handle: BrowserProcessHandle) {
        if let Ok(mut map) = self.inner.lock() {
            map.insert(handle.profile_id.clone(), handle);
        }
    }

    /// Remove and return the handle, transferring ownership of the `Child` so
    /// the caller can await its exit without holding the lock.
    pub fn remove(&self, profile_id: &str) -> Option<BrowserProcessHandle> {
        self.inner.lock().ok().and_then(|mut map| map.remove(profile_id))
    }

    pub fn contains(&self, profile_id: &str) -> bool {
        self.inner
            .lock()
            .map(|map| map.contains_key(profile_id))
            .unwrap_or(false)
    }

    pub fn pid_of(&self, profile_id: &str) -> Option<i64> {
        self.inner
            .lock()
            .ok()
            .and_then(|map| map.get(profile_id).map(|h| h.pid))
    }
}
