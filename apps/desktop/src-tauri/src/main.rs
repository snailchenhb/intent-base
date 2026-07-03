// Prevent a console window from appearing on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod detection;
mod logs;
mod paths;
mod reports;
mod settings;
mod sidecar;
mod state;
mod tray;
mod window;

use tauri::Manager;

use state::AppState;

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle();
            let loaded = settings::load(handle);
            let auto_start = loaded.auto_start_service;
            app.manage(AppState::new(loaded));

            if let Err(err) = tray::setup_tray(handle) {
                tracing::warn!("tray setup failed: {err}");
            }

            if auto_start {
                let state = app.state::<AppState>();
                if let Err(err) = sidecar::ensure(&state) {
                    tracing::warn!("auto-start Profile Service failed: {err}");
                }
            }

            Ok(())
        })
        .on_window_event(window::on_window_event)
        .invoke_handler(tauri::generate_handler![
            commands::get_desktop_settings,
            commands::save_desktop_settings,
            commands::get_service_status,
            commands::ensure_profile_service,
            commands::stop_profile_service,
            logs::list_logs,
            logs::read_log,
            reports::list_reports,
            reports::read_report,
            reports::delete_report,
            detection::run_detection,
            paths::reveal_path,
            paths::open_path,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
