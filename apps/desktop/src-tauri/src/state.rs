//! Managed application state shared across Tauri commands.

use std::sync::Mutex;

use crate::settings::DesktopSettings;
use crate::sidecar::ServiceProcess;

pub struct AppState {
    pub settings: Mutex<DesktopSettings>,
    pub service: Mutex<ServiceProcess>,
}

impl AppState {
    pub fn new(settings: DesktopSettings) -> Self {
        Self {
            settings: Mutex::new(settings),
            service: Mutex::new(ServiceProcess::default()),
        }
    }

    /// Clone the current settings without holding the lock across the caller.
    pub fn settings_snapshot(&self) -> DesktopSettings {
        self.settings.lock().expect("settings lock poisoned").clone()
    }
}
