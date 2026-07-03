//! Tauri commands for settings and Profile Service lifecycle. Filesystem
//! commands live in their own modules (logs / reports / detection / paths).

use tauri::{AppHandle, State};

use crate::settings::{self, DesktopSettings};
use crate::sidecar::{self, ServiceHealth};
use crate::state::AppState;

#[tauri::command]
pub fn get_desktop_settings(state: State<'_, AppState>) -> Result<DesktopSettings, String> {
    Ok(state.settings_snapshot())
}

#[tauri::command]
pub fn save_desktop_settings(
    settings: DesktopSettings,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DesktopSettings, String> {
    settings::save(&app, &settings)?;
    {
        let mut guard = state.settings.lock().expect("settings lock");
        *guard = settings.clone();
    }
    Ok(settings)
}

#[tauri::command]
pub fn get_service_status(state: State<'_, AppState>) -> Result<ServiceHealth, String> {
    Ok(sidecar::status(&state))
}

#[tauri::command]
pub fn ensure_profile_service(state: State<'_, AppState>) -> Result<ServiceHealth, String> {
    sidecar::ensure(&state)
}

#[tauri::command]
pub fn stop_profile_service(state: State<'_, AppState>) -> Result<(), String> {
    sidecar::stop(&state)
}
