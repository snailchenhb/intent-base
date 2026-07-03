//! Detection trigger: shells out to the stage 8 detection-runner and returns a
//! report summary. P0 supports the development invocation (`node <runner>`);
//! a packaged sidecar is deferred to the release checklist.

use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::paths::ensure_allowed_lexical;
use crate::settings::DesktopSettings;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectionRunInput {
    pub profile_id: String,
    pub suite: String,
    #[serde(default)]
    pub urls: Vec<String>,
    #[serde(default)]
    pub diff_against: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectionRunResponse {
    pub profile_id: String,
    pub report_id: String,
    pub report_path: String,
    pub summary_path: String,
    pub screenshot_paths: Vec<String>,
    pub created_at: String,
}

fn reject_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.contains('/') || id.contains('\\') || id.contains("..") {
        return Err(format!("INVALID_ID: {id}"));
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn no_window(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(target_os = "windows"))]
fn no_window(_cmd: &mut Command) {}

/// Resolve the detection-runner invocation as (program, leading args).
/// Prefers the configured command; otherwise looks for the built runner under
/// `tools/detection-runner/dist/src/index.js` by walking up from the cwd.
fn resolve_runner(settings: &DesktopSettings) -> Result<(String, Vec<String>), String> {
    if let Some(cmd) = settings
        .detection_runner_command
        .as_ref()
        .filter(|c| !c.trim().is_empty())
    {
        let mut parts = cmd.split_whitespace().map(str::to_string);
        let program = parts
            .next()
            .ok_or_else(|| "DETECTION_RUNNER_INVALID: 命令为空".to_string())?;
        return Ok((program, parts.collect()));
    }

    if let Some(index) = find_runner_index() {
        return Ok(("node".to_string(), vec![index.to_string_lossy().to_string()]));
    }

    Err("DETECTION_RUNNER_NOT_CONFIGURED: 请在设置中配置检测运行器命令，或先构建 tools/detection-runner".to_string())
}

fn find_runner_index() -> Option<PathBuf> {
    let start = std::env::current_dir().ok()?;
    for ancestor in start.ancestors() {
        let candidate = ancestor
            .join("tools")
            .join("detection-runner")
            .join("dist")
            .join("src")
            .join("index.js");
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn run_id_now() -> String {
    chrono::Utc::now()
        .format("%Y-%m-%dT%H-%M-%S-%3fZ")
        .to_string()
}

fn list_screenshots(dir: &Path) -> Vec<String> {
    let mut out = Vec::new();
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                out.push(p.to_string_lossy().to_string());
            }
        }
    }
    out.sort();
    out
}

fn run_blocking(
    input: DetectionRunInput,
    settings: DesktopSettings,
) -> Result<DetectionRunResponse, String> {
    reject_id(&input.profile_id)?;

    let run_id = run_id_now();
    let out_dir = settings
        .data_dir
        .join("profiles")
        .join(&input.profile_id)
        .join("reports")
        .join(&run_id);

    ensure_allowed_lexical(&settings, &out_dir)?;
    std::fs::create_dir_all(&out_dir).map_err(|e| format!("MKDIR_FAILED: {e}"))?;

    let (program, base_args) = resolve_runner(&settings)?;
    let root_url = settings.service_root();

    let mut cmd = Command::new(&program);
    no_window(&mut cmd);
    cmd.args(&base_args);
    cmd.arg("run")
        .arg("--profile")
        .arg(&input.profile_id)
        .arg("--suite")
        .arg(&input.suite)
        .arg("--output")
        .arg(&out_dir)
        .arg("--service-url")
        .arg(&root_url)
        .arg("--json");
    for url in &input.urls {
        cmd.arg("--url").arg(url);
    }
    if let Some(diff) = input.diff_against.as_ref().filter(|d| !d.is_empty()) {
        cmd.arg("--diff-against").arg(diff);
    }
    cmd.env("INTENT_BASE_SERVICE_URL", &root_url);
    if let Some(chromium) = settings.chromium_path.as_ref() {
        cmd.env("INTENT_BASE_CHROMIUM_PATH", chromium);
    }

    let output = cmd
        .output()
        .map_err(|e| format!("DETECTION_SPAWN_FAILED: {program}: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let tail = stderr.lines().rev().take(8).collect::<Vec<_>>();
        let msg = tail.into_iter().rev().collect::<Vec<_>>().join("\n");
        return Err(format!("DETECTION_FAILED: {msg}"));
    }

    let report_path = out_dir.join("report.json");
    if !report_path.is_file() {
        return Err("DETECTION_NO_REPORT: 运行结束但未生成 report.json".to_string());
    }

    // Persist run metadata so the report list can show suite + creation time.
    let created_at = chrono::Utc::now().to_rfc3339();
    let meta = serde_json::json!({ "suite": input.suite, "createdAt": created_at });
    let _ = std::fs::write(
        out_dir.join("meta.json"),
        serde_json::to_string_pretty(&meta).unwrap_or_default(),
    );

    Ok(DetectionRunResponse {
        profile_id: input.profile_id,
        report_id: run_id,
        report_path: report_path.to_string_lossy().to_string(),
        summary_path: out_dir.join("summary.json").to_string_lossy().to_string(),
        screenshot_paths: list_screenshots(&out_dir.join("screenshots")),
        created_at,
    })
}

#[tauri::command]
pub async fn run_detection(
    input: DetectionRunInput,
    state: State<'_, AppState>,
) -> Result<DetectionRunResponse, String> {
    let settings = state.settings_snapshot();
    tauri::async_runtime::spawn_blocking(move || run_blocking(input, settings))
        .await
        .map_err(|e| format!("INTERNAL: {e}"))?
}
