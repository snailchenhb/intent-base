//! Safe log enumeration and tail-reading under the data directory.

use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::time::SystemTime;

use serde::Serialize;
use tauri::State;

use crate::paths::ensure_allowed;
use crate::settings::DesktopSettings;
use crate::state::AppState;

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LogKind {
    Service,
    Browser,
    #[allow(dead_code)]
    Detection,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogFileSummary {
    pub id: String,
    pub profile_id: Option<String>,
    pub kind: LogKind,
    pub path: String,
    pub size_bytes: u64,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogReadResponse {
    pub path: String,
    pub content: String,
    pub truncated: bool,
    pub total_bytes: u64,
}

fn system_time_iso(t: SystemTime) -> String {
    let dt: chrono::DateTime<chrono::Utc> = t.into();
    dt.to_rfc3339()
}

fn summarize(path: &Path, profile_id: Option<String>, kind: LogKind) -> Option<LogFileSummary> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    let updated_at = meta
        .modified()
        .ok()
        .map(system_time_iso)
        .unwrap_or_default();
    let path_str = path.to_string_lossy().to_string();
    Some(LogFileSummary {
        id: path_str.clone(),
        profile_id,
        kind,
        path: path_str,
        size_bytes: meta.len(),
        updated_at,
    })
}

fn collect_dir(dir: &Path, profile_id: Option<&str>, kind: LogKind, out: &mut Vec<LogFileSummary>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            if let Some(s) = summarize(&path, profile_id.map(str::to_string), kind) {
                out.push(s);
            }
        }
    }
}

fn collect_profile_logs(data_dir: &Path, profile_id: &str, out: &mut Vec<LogFileSummary>) {
    let log_dir = data_dir
        .join("profiles")
        .join(profile_id)
        .join("logs");
    collect_dir(&log_dir, Some(profile_id), LogKind::Browser, out);
}

#[tauri::command]
pub async fn list_logs(
    profile_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<LogFileSummary>, String> {
    let settings = state.settings_snapshot();
    let data_dir = settings.data_dir.clone();
    let mut out: Vec<LogFileSummary> = Vec::new();

    // Service log (always relevant).
    let service_log = data_dir.join("logs").join("profile-service.log");
    if let Some(s) = summarize(&service_log, None, LogKind::Service) {
        out.push(s);
    }

    match profile_id {
        Some(id) => collect_profile_logs(&data_dir, &id, &mut out),
        None => {
            let profiles_root = data_dir.join("profiles");
            if let Ok(entries) = std::fs::read_dir(&profiles_root) {
                for entry in entries.flatten() {
                    if entry.path().is_dir() {
                        let id = entry.file_name().to_string_lossy().to_string();
                        collect_profile_logs(&data_dir, &id, &mut out);
                    }
                }
            }
        }
    }

    out.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(out)
}

#[tauri::command]
pub async fn read_log(
    path: String,
    tail_bytes: Option<u64>,
    state: State<'_, AppState>,
) -> Result<LogReadResponse, String> {
    let settings: DesktopSettings = state.settings_snapshot();
    let canonical = ensure_allowed(&settings, &path)?;

    let tail = tail_bytes.unwrap_or(settings.log_tail_bytes).max(1);
    let mut file = std::fs::File::open(&canonical)
        .map_err(|e| format!("READ_FAILED: {e}"))?;
    let total_bytes = file
        .metadata()
        .map_err(|e| format!("READ_FAILED: {e}"))?
        .len();

    let mut truncated = false;
    if total_bytes > tail {
        truncated = true;
        file.seek(SeekFrom::Start(total_bytes - tail))
            .map_err(|e| format!("READ_FAILED: {e}"))?;
    }

    let mut buf = Vec::new();
    file.read_to_end(&mut buf)
        .map_err(|e| format!("READ_FAILED: {e}"))?;

    // When truncated mid-line, drop the partial leading line for cleaner output.
    if truncated {
        if let Some(pos) = buf.iter().position(|&b| b == b'\n') {
            buf.drain(..=pos);
        }
    }

    Ok(LogReadResponse {
        path: canonical.to_string_lossy().to_string(),
        content: String::from_utf8_lossy(&buf).to_string(),
        truncated,
        total_bytes,
    })
}
