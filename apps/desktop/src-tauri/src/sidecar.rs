//! Profile Service sidecar management.
//!
//! The desktop app can auto-launch the `profile-service` binary, redirecting
//! its stdout/stderr into the runtime log. Liveness is detected via a TCP probe
//! so a service the user started manually is not double-launched.

use std::net::{TcpStream, ToSocketAddrs};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use serde::Serialize;

use crate::state::AppState;

#[derive(Default)]
pub struct ServiceProcess {
    pub child: Option<Child>,
    pub started_at: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceHealth {
    pub running: bool,
    pub ok: bool,
    pub service: Option<String>,
    pub version: Option<String>,
    pub pid: Option<u32>,
    pub started_at: Option<String>,
    pub message: Option<String>,
}

/// Parse `host:port` from a service root URL, defaulting the port to 17390.
fn service_addr(root: &str) -> Option<(String, u16)> {
    let without_scheme = root
        .split_once("://")
        .map(|(_, rest)| rest)
        .unwrap_or(root);
    let host_port = without_scheme.split('/').next().unwrap_or(without_scheme);
    match host_port.rsplit_once(':') {
        Some((host, port)) => {
            let port = port.parse::<u16>().ok()?;
            Some((host.to_string(), port))
        }
        None => Some((host_port.to_string(), 17390)),
    }
}

/// Probe whether something is already listening on the service address.
fn tcp_alive(root: &str) -> bool {
    let Some((host, port)) = service_addr(root) else {
        return false;
    };
    let addr = format!("{host}:{port}");
    let Ok(mut addrs) = addr.to_socket_addrs() else {
        return false;
    };
    addrs.any(|a| TcpStream::connect_timeout(&a, Duration::from_millis(300)).is_ok())
}

/// Locate the profile-service executable: next to the current exe (packaged),
/// or under `services/profile-service/target/{release,debug}` (development).
fn find_service_binary() -> Option<PathBuf> {
    let exe_name = if cfg!(windows) {
        "profile-service.exe"
    } else {
        "profile-service"
    };

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let candidate = dir.join(exe_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        for ancestor in cwd.ancestors() {
            for profile in ["release", "debug"] {
                let candidate = ancestor
                    .join("services")
                    .join("profile-service")
                    .join("target")
                    .join(profile)
                    .join(exe_name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    None
}

#[cfg(target_os = "windows")]
fn no_window(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(target_os = "windows"))]
fn no_window(_cmd: &mut Command) {}

fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339()
}

fn healthy(running: bool, proc: &ServiceProcess, message: Option<String>) -> ServiceHealth {
    ServiceHealth {
        running,
        ok: running,
        service: None,
        version: None,
        pid: proc.child.as_ref().map(|c| c.id()),
        started_at: proc.started_at.clone(),
        message,
    }
}

/// Ensure the Profile Service is running, spawning it if necessary.
pub fn ensure(state: &AppState) -> Result<ServiceHealth, String> {
    let settings = state.settings_snapshot();
    let root = settings.service_root();

    // Already reachable (ours or external): nothing to do.
    if tcp_alive(&root) {
        let proc = state.service.lock().expect("service lock");
        return Ok(healthy(true, &proc, Some("已在运行".to_string())));
    }

    let mut proc = state.service.lock().expect("service lock");

    // A previously spawned child may still be coming up or may have died.
    if let Some(child) = proc.child.as_mut() {
        match child.try_wait() {
            Ok(None) => return Ok(healthy(true, &proc, Some("启动中".to_string()))),
            _ => {
                proc.child = None;
                proc.started_at = None;
            }
        }
    }

    let binary = find_service_binary().ok_or_else(|| {
        "SERVICE_BINARY_NOT_FOUND: 未找到 profile-service，可先构建或在设置中配置".to_string()
    })?;

    let (host, port) = service_addr(&root)
        .ok_or_else(|| format!("SERVICE_URL_INVALID: {}", settings.service_url))?;

    let log_dir = settings.data_dir.join("logs");
    std::fs::create_dir_all(&log_dir).map_err(|e| format!("MKDIR_FAILED: {e}"))?;
    let log_file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_dir.join("profile-service.log"))
        .map_err(|e| format!("LOG_OPEN_FAILED: {e}"))?;
    let log_err = log_file
        .try_clone()
        .map_err(|e| format!("LOG_OPEN_FAILED: {e}"))?;

    let mut cmd = Command::new(&binary);
    no_window(&mut cmd);
    cmd.env("INTENT_BASE_HOST", host)
        .env("INTENT_BASE_PORT", port.to_string())
        .env("INTENT_BASE_DATA_DIR", &settings.data_dir)
        .stdout(Stdio::from(log_file))
        .stderr(Stdio::from(log_err));
    if let Some(chromium) = settings.chromium_path.as_ref() {
        cmd.env("INTENT_BASE_CHROMIUM_PATH", chromium);
    }

    let child = cmd
        .spawn()
        .map_err(|e| format!("SERVICE_SPAWN_FAILED: {e}"))?;

    proc.child = Some(child);
    proc.started_at = Some(now_iso());
    Ok(healthy(true, &proc, Some("已启动".to_string())))
}

/// Stop the spawned Profile Service (no-op for an externally managed one).
pub fn stop(state: &AppState) -> Result<(), String> {
    let mut proc = state.service.lock().expect("service lock");
    if let Some(mut child) = proc.child.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    proc.started_at = None;
    Ok(())
}

/// Report current service status (process liveness + TCP probe).
pub fn status(state: &AppState) -> ServiceHealth {
    let settings = state.settings_snapshot();
    let alive = tcp_alive(&settings.service_root());
    let mut proc = state.service.lock().expect("service lock");
    // Reap a dead child so the reported pid stays accurate.
    if let Some(child) = proc.child.as_mut() {
        if let Ok(Some(_)) = child.try_wait() {
            proc.child = None;
            proc.started_at = None;
        }
    }
    healthy(alive, &proc, None)
}
