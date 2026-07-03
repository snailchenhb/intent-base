//! Local path open/reveal commands plus the shared allow-list guard.
//!
//! Every filesystem-touching command funnels through [`ensure_allowed`], which
//! canonicalizes the target and verifies it lives under the configured data or
//! reports directory. This prevents the renderer from reading or revealing
//! arbitrary system files.

use std::path::{Path, PathBuf};

use tauri::State;

use crate::settings::DesktopSettings;
use crate::state::AppState;

/// Allowed roots for any local file access initiated from the UI. Includes both
/// the raw (lexical) and canonicalized forms so prefix checks succeed whether or
/// not the target has been canonicalized (Windows verbatim `\\?\` vs plain).
fn allowed_roots(settings: &DesktopSettings) -> Vec<PathBuf> {
    let mut roots = vec![settings.data_dir.clone(), settings.reports_dir.clone()];
    let mut canonical: Vec<PathBuf> = roots
        .iter()
        .filter_map(|r| std::fs::canonicalize(r).ok())
        .collect();
    roots.append(&mut canonical);
    roots
}

fn is_under_allowed(settings: &DesktopSettings, path: &Path) -> bool {
    allowed_roots(settings)
        .iter()
        .any(|root| path.starts_with(root))
}

/// Validate that `target` resolves to a path under one of the allowed roots.
/// Returns the canonicalized path on success.
pub fn ensure_allowed(settings: &DesktopSettings, target: &str) -> Result<PathBuf, String> {
    let raw = PathBuf::from(target);
    let canonical = std::fs::canonicalize(&raw)
        .map_err(|e| format!("PATH_NOT_FOUND: {target}: {e}"))?;
    // Check both the canonical and the raw form against the allowed roots.
    if !is_under_allowed(settings, &canonical) && !is_under_allowed(settings, &raw) {
        return Err(format!(
            "PATH_FORBIDDEN: {target} 不在允许的数据/报告目录范围内"
        ));
    }
    Ok(canonical)
}

/// Validate a path that may not yet exist (e.g. a directory about to be
/// created) by checking its lexical prefix against the allowed roots.
pub fn ensure_allowed_lexical(
    settings: &DesktopSettings,
    target: &Path,
) -> Result<(), String> {
    if !is_under_allowed(settings, target) {
        return Err(format!(
            "PATH_FORBIDDEN: {} 不在允许范围内",
            target.display()
        ));
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn reveal(path: &Path) -> Result<(), String> {
    // `explorer /select,<file>` highlights the entry in its parent folder.
    std::process::Command::new("explorer")
        .arg(format!("/select,{}", path.display()))
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("OPEN_FAILED: {e}"))
}

#[cfg(target_os = "windows")]
fn open(path: &Path) -> Result<(), String> {
    std::process::Command::new("explorer")
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("OPEN_FAILED: {e}"))
}

#[cfg(target_os = "macos")]
fn reveal(path: &Path) -> Result<(), String> {
    std::process::Command::new("open")
        .arg("-R")
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("OPEN_FAILED: {e}"))
}

#[cfg(target_os = "macos")]
fn open(path: &Path) -> Result<(), String> {
    std::process::Command::new("open")
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("OPEN_FAILED: {e}"))
}

#[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
fn reveal(path: &Path) -> Result<(), String> {
    let target = path.parent().unwrap_or(path);
    open(target)
}

#[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
fn open(path: &Path) -> Result<(), String> {
    std::process::Command::new("xdg-open")
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("OPEN_FAILED: {e}"))
}

#[tauri::command]
pub async fn reveal_path(path: String, state: State<'_, AppState>) -> Result<(), String> {
    let settings = state.settings_snapshot();
    let canonical = ensure_allowed(&settings, &path)?;
    reveal(&canonical)
}

#[tauri::command]
pub async fn open_path(path: String, state: State<'_, AppState>) -> Result<(), String> {
    let settings = state.settings_snapshot();
    let canonical = ensure_allowed(&settings, &path)?;
    open(&canonical)
}
