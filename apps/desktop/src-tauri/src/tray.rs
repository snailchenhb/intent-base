//! System tray icon, menu, and click handling.

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::sidecar;
use crate::state::AppState;

/// Bring the main window back to the foreground.
fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn handle_menu(app: &AppHandle, id: &str) {
    match id {
        "open" => show_main(app),
        "start" => {
            let state = app.state::<AppState>();
            if let Err(e) = sidecar::ensure(&state) {
                tracing::warn!("tray start service failed: {e}");
            }
        }
        "stop" => {
            let state = app.state::<AppState>();
            if let Err(e) = sidecar::stop(&state) {
                tracing::warn!("tray stop service failed: {e}");
            }
        }
        "data" => {
            let state = app.state::<AppState>();
            let dir = state.settings_snapshot().data_dir;
            let _ = std::fs::create_dir_all(&dir);
            #[cfg(target_os = "windows")]
            let _ = std::process::Command::new("explorer").arg(&dir).spawn();
            #[cfg(target_os = "macos")]
            let _ = std::process::Command::new("open").arg(&dir).spawn();
            #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
            let _ = std::process::Command::new("xdg-open").arg(&dir).spawn();
        }
        "quit" => app.exit(0),
        _ => {}
    }
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open_i = MenuItem::with_id(app, "open", "打开 intent-base", true, None::<&str>)?;
    let start_i =
        MenuItem::with_id(app, "start", "启动 Profile Service", true, None::<&str>)?;
    let stop_i = MenuItem::with_id(app, "stop", "停止 Profile Service", true, None::<&str>)?;
    let data_i = MenuItem::with_id(app, "data", "打开数据目录", true, None::<&str>)?;
    let quit_i = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open_i, &start_i, &stop_i, &data_i, &quit_i])?;

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .tooltip("intent-base")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| handle_menu(app, event.id.as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}
