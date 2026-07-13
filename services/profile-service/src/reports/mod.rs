//! Scan detection report directories and compare summaries.

use std::path::{Path, PathBuf};

use intent_base_types::{
    ReportChange, ReportCompareResponse, ReportIndexEntry, ReportListResponse, ReportStatus,
};
use serde_json::Value;

use crate::config::Config;
use crate::error::ServiceError;
use crate::fs::layout;

const COMPARED_FIELDS: &[&str] = &[
    "webdriver",
    "userAgent",
    "languages",
    "timezone",
    "screen",
    "hardwareConcurrency",
    "deviceMemory",
    "canvasHash",
    "audioHash",
    "webrtcLocalIpLeak",
];

fn reject_id(id: &str) -> Result<(), ServiceError> {
    if id.is_empty() || id.contains('/') || id.contains('\\') || id.contains("..") {
        return Err(ServiceError::ProfileValidation {
            code: "INVALID_ID",
            message: format!("invalid id: {id}"),
        });
    }
    Ok(())
}

fn read_json(path: &Path) -> Option<Value> {
    let raw = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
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

fn summarize_run(profile_id: &str, run_dir: &Path) -> Option<ReportIndexEntry> {
    let run_id = run_dir.file_name()?.to_string_lossy().to_string();
    let report = read_json(&run_dir.join("report.json"));
    let summary_json = read_json(&run_dir.join("summary.json"));
    let meta = read_json(&run_dir.join("meta.json"));

    let summary_obj = summary_json.or_else(|| {
        report
            .as_ref()
            .and_then(|r| r.get("summary"))
            .cloned()
    })?;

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

    let (target_ok, target_total) = report
        .as_ref()
        .and_then(|r| r.get("targets"))
        .and_then(Value::as_array)
        .map(|targets| {
            let total = targets.len() as u32;
            let ok = targets
                .iter()
                .filter(|t| {
                    t.get("errors")
                        .and_then(Value::as_array)
                        .map(|e| e.is_empty())
                        .unwrap_or(true)
                })
                .count() as u32;
            (ok, total)
        })
        .unwrap_or((0, 0));

    let status = if report.is_none() {
        ReportStatus::Failed
    } else if error_count == 0 && (target_total == 0 || target_ok == target_total) {
        ReportStatus::Success
    } else if target_ok > 0 {
        ReportStatus::Partial
    } else {
        ReportStatus::Failed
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

    let preset = meta
        .as_ref()
        .and_then(|m| {
            m.get("preset")
                .and_then(Value::as_str)
                .map(str::to_string)
                .or_else(|| {
                    m.get("presets")
                        .and_then(Value::as_array)
                        .and_then(|arr| arr.first())
                        .and_then(Value::as_str)
                        .map(str::to_string)
                })
        });

    let timezone_aligned = meta
        .as_ref()
        .and_then(|m| m.get("timezoneAligned"))
        .and_then(Value::as_bool);

    Some(ReportIndexEntry {
        id: run_id,
        profile_id: profile_id.to_string(),
        created_at,
        suite,
        status,
        canvas_hash,
        audio_hash,
        webrtc_local_ip_leak,
        error_count,
        target_ok,
        target_total,
        preset,
        timezone_aligned,
    })
}

fn reports_root(config: &Config, profile_id: &str) -> PathBuf {
    layout::profile_report_dir(config, profile_id)
}

fn collect_profile_reports(config: &Config, profile_id: &str, out: &mut Vec<ReportIndexEntry>) {
    let root = reports_root(config, profile_id);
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

pub fn list_reports(
    config: &Config,
    profile_id: Option<&str>,
    limit: u32,
    offset: u32,
) -> Result<ReportListResponse, ServiceError> {
    let mut items = Vec::new();
    match profile_id {
        Some(id) => {
            reject_id(id)?;
            collect_profile_reports(config, id, &mut items);
        }
        None => {
            let profiles_root = layout::profiles_root(config);
            if let Ok(entries) = std::fs::read_dir(&profiles_root) {
                for entry in entries.flatten() {
                    if entry.path().is_dir() {
                        let id = entry.file_name().to_string_lossy().to_string();
                        collect_profile_reports(config, &id, &mut items);
                    }
                }
            }
        }
    }

    items.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    let total = items.len() as u32;
    let start = offset.min(total) as usize;
    let end = (offset.saturating_add(limit)).min(total) as usize;
    let page = items.get(start..end).unwrap_or(&[]).to_vec();

    Ok(ReportListResponse {
        items: page,
        total,
        limit,
        offset,
    })
}

fn load_summary(config: &Config, profile_id: &str, run_id: &str) -> Result<Value, ServiceError> {
    reject_id(profile_id)?;
    reject_id(run_id)?;
    let run_dir = reports_root(config, profile_id).join(run_id);
    if let Some(summary) = read_json(&run_dir.join("summary.json")) {
        return Ok(summary);
    }
    let report = read_json(&run_dir.join("report.json")).ok_or_else(|| {
        ServiceError::ProfileValidation {
            code: "REPORT_NOT_FOUND",
            message: format!("report not found: {profile_id}/{run_id}"),
        }
    })?;
    report
        .get("summary")
        .cloned()
        .ok_or_else(|| ServiceError::ProfileValidation {
            code: "REPORT_SUMMARY_MISSING",
            message: format!("summary missing: {profile_id}/{run_id}"),
        })
}

fn stable_equal(a: &Value, b: &Value) -> bool {
    serde_json::to_string(a).ok().as_deref()
        == serde_json::to_string(b).ok().as_deref()
}

pub fn compare_reports(
    config: &Config,
    profile_id: &str,
    run_a: &str,
    run_b: &str,
) -> Result<ReportCompareResponse, ServiceError> {
    let baseline = load_summary(config, profile_id, run_a)?;
    let current = load_summary(config, profile_id, run_b)?;

    let mut changes = Vec::new();
    for field in COMPARED_FIELDS {
        let before = baseline.get(*field).cloned().unwrap_or(Value::Null);
        let after = current.get(*field).cloned().unwrap_or(Value::Null);
        if !stable_equal(&before, &after) {
            changes.push(ReportChange {
                path: format!("summary.{field}"),
                before,
                after,
            });
        }
    }

    Ok(ReportCompareResponse {
        baseline: run_a.to_string(),
        current: run_b.to_string(),
        changed: !changes.is_empty(),
        changes,
    })
}
