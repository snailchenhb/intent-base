//! Detection report enumeration and reading from the per-Profile report dirs.
//!
//! Layout written by the detection-runner (stage 8):
//!   data_dir/profiles/<profile_id>/reports/<run_id>/
//!     report.json  summary.json  diff.json  meta.json
//!     screenshots/<id>.png   html/<id>.html

use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;
use tauri::State;

use crate::paths::ensure_allowed;
use crate::state::AppState;

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ReportStatus {
    Success,
    Partial,
    Failed,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportSummary {
    pub id: String,
    pub profile_id: String,
    pub path: String,
    pub created_at: String,
    pub suite: String,
    pub status: ReportStatus,
    pub canvas_hash: Option<String>,
    pub audio_hash: Option<String>,
    pub webrtc_local_ip_leak: Option<bool>,
    pub error_count: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportChange {
    pub path: String,
    pub before: Value,
    pub after: Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportDiff {
    pub changed: bool,
    pub changes: Vec<ReportChange>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportDetail {
    pub summary: ReportSummary,
    pub report_json: Value,
    pub screenshots: Vec<String>,
    pub html_files: Vec<String>,
    pub diff: Option<ReportDiff>,
}

fn reject_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.contains('/') || id.contains('\\') || id.contains("..") {
        return Err(format!("INVALID_ID: {id}"));
    }
    Ok(())
}

fn read_json(path: &Path) -> Option<Value> {
    let raw = std::fs::read_to_string(path).ok()?;
    serde_json::from_str::<Value>(&raw).ok()
}

fn dir_mtime_iso(dir: &Path) -> String {
    std::fs::metadata(dir)
        .and_then(|m| m.modified())
        .map(|t| {
            let dt: chrono::DateTime<chrono::Utc> = t.into();
            dt.to_rfc3339()
        })
        .unwrap_or_default()
}

/// Build a summary for a single run directory, or `None` if it has no report.
fn summarize_run(profile_id: &str, run_dir: &Path) -> Option<ReportSummary> {
    let run_id = run_dir.file_name()?.to_string_lossy().to_string();
    let report = read_json(&run_dir.join("report.json"));
    let meta = read_json(&run_dir.join("meta.json"));

    // Pull summary fields from report.json -> summary.
    let summary_obj = report
        .as_ref()
        .and_then(|r| r.get("summary"))
        .cloned()
        .unwrap_or(Value::Null);

    let error_count = summary_obj
        .get("errors")
        .and_then(Value::as_array)
        .map(|a| a.len() as u32)
        .unwrap_or(0);

    let canvas_hash = summary_obj
        .get("canvasHash")
        .and_then(Value::as_str)
        .map(str::to_string);
    let audio_hash = summary_obj
        .get("audioHash")
        .and_then(Value::as_str)
        .map(str::to_string);
    let webrtc_local_ip_leak = summary_obj
        .get("webrtcLocalIpLeak")
        .and_then(Value::as_bool);

    let status = if report.is_none() {
        ReportStatus::Failed
    } else if error_count == 0 {
        ReportStatus::Success
    } else {
        ReportStatus::Partial
    };

    let suite = meta
        .as_ref()
        .and_then(|m| m.get("suite"))
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .to_string();

    let created_at = meta
        .as_ref()
        .and_then(|m| m.get("createdAt"))
        .and_then(Value::as_str)
        .map(str::to_string)
        .or_else(|| {
            report
                .as_ref()
                .and_then(|r| r.get("startedAt"))
                .and_then(Value::as_str)
                .map(str::to_string)
        })
        .unwrap_or_else(|| dir_mtime_iso(run_dir));

    Some(ReportSummary {
        id: run_id,
        profile_id: profile_id.to_string(),
        path: run_dir.to_string_lossy().to_string(),
        created_at,
        suite,
        status,
        canvas_hash,
        audio_hash,
        webrtc_local_ip_leak,
        error_count,
    })
}

fn reports_root(data_dir: &Path, profile_id: &str) -> PathBuf {
    data_dir
        .join("profiles")
        .join(profile_id)
        .join("reports")
}

fn collect_profile_reports(data_dir: &Path, profile_id: &str, out: &mut Vec<ReportSummary>) {
    let root = reports_root(data_dir, profile_id);
    let Ok(entries) = std::fs::read_dir(&root) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if let Some(s) = summarize_run(profile_id, &path) {
                out.push(s);
            }
        }
    }
}

#[tauri::command]
pub async fn list_reports(
    profile_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<ReportSummary>, String> {
    let settings = state.settings_snapshot();
    let data_dir = settings.data_dir.clone();
    let mut out = Vec::new();

    match profile_id {
        Some(id) => {
            reject_id(&id)?;
            collect_profile_reports(&data_dir, &id, &mut out);
        }
        None => {
            let profiles_root = data_dir.join("profiles");
            if let Ok(entries) = std::fs::read_dir(&profiles_root) {
                for entry in entries.flatten() {
                    if entry.path().is_dir() {
                        let id = entry.file_name().to_string_lossy().to_string();
                        collect_profile_reports(&data_dir, &id, &mut out);
                    }
                }
            }
        }
    }

    out.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(out)
}

fn list_files(dir: &Path) -> Vec<String> {
    let mut files = Vec::new();
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                files.push(path.to_string_lossy().to_string());
            }
        }
    }
    files.sort();
    files
}

fn parse_diff(path: &Path) -> Option<ReportDiff> {
    let value = read_json(path)?;
    let changed = value.get("changed").and_then(Value::as_bool).unwrap_or(false);
    let changes = value
        .get("changes")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .map(|c| ReportChange {
                    path: c
                        .get("path")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                    before: c.get("before").cloned().unwrap_or(Value::Null),
                    after: c.get("after").cloned().unwrap_or(Value::Null),
                })
                .collect()
        })
        .unwrap_or_default();
    Some(ReportDiff { changed, changes })
}

#[tauri::command]
pub async fn read_report(
    profile_id: String,
    report_id: String,
    state: State<'_, AppState>,
) -> Result<ReportDetail, String> {
    reject_id(&profile_id)?;
    reject_id(&report_id)?;
    let settings = state.settings_snapshot();
    let run_dir = reports_root(&settings.data_dir, &profile_id).join(&report_id);

    // Confirm the directory exists and stays within the allowed roots.
    ensure_allowed(&settings, &run_dir.to_string_lossy())?;

    let summary = summarize_run(&profile_id, &run_dir)
        .ok_or_else(|| format!("REPORT_NOT_FOUND: {profile_id}/{report_id}"))?;

    let report_json = read_json(&run_dir.join("report.json")).unwrap_or(Value::Null);
    let screenshots = list_files(&run_dir.join("screenshots"));
    let html_files = list_files(&run_dir.join("html"));
    let diff = parse_diff(&run_dir.join("diff.json"));

    Ok(ReportDetail {
        summary,
        report_json,
        screenshots,
        html_files,
        diff,
    })
}

#[tauri::command]
pub async fn delete_report(
    profile_id: String,
    report_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    reject_id(&profile_id)?;
    reject_id(&report_id)?;
    let settings = state.settings_snapshot();
    let run_dir = reports_root(&settings.data_dir, &profile_id).join(&report_id);
    let canonical = ensure_allowed(&settings, &run_dir.to_string_lossy())?;
    std::fs::remove_dir_all(&canonical).map_err(|e| format!("DELETE_FAILED: {e}"))
}
