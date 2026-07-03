//! Window lifecycle behavior: close-to-tray.

use tauri::{Manager, Window, WindowEvent};

use crate::state::AppState;

/// When `closeToTray` is enabled, intercept the window close and hide the
/// window instead of exiting; the tray "退出" menu performs the real exit.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        let app = window.app_handle();
        let close_to_tray = app.state::<AppState>().settings_snapshot().close_to_tray;
        if close_to_tray {
            api.prevent_close();
            let _ = window.hide();
        }
    }
}
