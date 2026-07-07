use std::path::{Path, PathBuf};
use std::time::Duration;

use tokio::time::{sleep, Instant};

use crate::error::ServiceError;

/// Parsed contents of Chromium's `DevToolsActivePort` file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DevToolsEndpoint {
    pub port: u16,
    pub browser_ws_endpoint: String,
}

const POLL_INTERVAL: Duration = Duration::from_millis(100);

/// Absolute path of the `DevToolsActivePort` file inside a user-data dir.
pub fn devtools_active_port_path(user_data_path: &Path) -> PathBuf {
    user_data_path.join("DevToolsActivePort")
}

/// Remove stale Chromium singleton / DevTools lock files from a prior run.
pub fn clear_chromium_user_data_locks(user_data_path: &Path) {
    const LOCK_FILES: &[&str] = &[
        "DevToolsActivePort",
        "lockfile",
        "SingletonLock",
        "SingletonCookie",
        "SingletonSocket",
    ];
    for name in LOCK_FILES {
        let _ = std::fs::remove_file(user_data_path.join(name));
        let _ = std::fs::remove_file(user_data_path.join("Default").join(name));
    }
}

/// Remove a stale `DevToolsActivePort` from a prior run so we never read the
/// previous port. Missing file is fine.
pub fn remove_stale_port_file(user_data_path: &Path) {
    clear_chromium_user_data_locks(user_data_path);
}

/// Parse the two-line `DevToolsActivePort` body into a port and websocket path.
///
/// Typical contents:
/// ```text
/// 52341
/// /devtools/browser/<uuid>
/// ```
pub fn parse_devtools_port_file(contents: &str) -> Result<DevToolsEndpoint, ServiceError> {
    let mut lines = contents.lines();
    let port_line = lines
        .next()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .ok_or_else(|| ServiceError::CdpEndpointInvalid("missing port line".to_string()))?;
    let port: u16 = port_line
        .parse()
        .map_err(|_| ServiceError::CdpEndpointInvalid(format!("invalid port: {port_line}")))?;
    if port == 0 {
        return Err(ServiceError::CdpEndpointInvalid("port is 0".to_string()));
    }

    // The second line (browser ws path) may be absent very briefly while
    // Chromium is still writing the file; treat that as not-ready.
    let path = lines.next().map(str::trim).unwrap_or("");
    if path.is_empty() {
        return Err(ServiceError::CdpEndpointInvalid(
            "missing websocket path".to_string(),
        ));
    }

    Ok(DevToolsEndpoint {
        port,
        browser_ws_endpoint: format!("ws://127.0.0.1:{port}{path}"),
    })
}

/// Attempt a single read of the endpoint. Returns `Ok(None)` when the file does
/// not exist yet (still launching), `Err` only on a genuinely malformed file
/// once both lines are present.
pub fn try_read_endpoint(user_data_path: &Path) -> Result<Option<DevToolsEndpoint>, ServiceError> {
    let path = devtools_active_port_path(user_data_path);
    match std::fs::read_to_string(&path) {
        Ok(contents) => match parse_devtools_port_file(&contents) {
            Ok(endpoint) => Ok(Some(endpoint)),
            // A partially-written file (no ws path / port yet) is transient.
            Err(_) => Ok(None),
        },
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        // Windows: Chromium may hold the file exclusively while writing both lines;
        // treat as not-ready rather than a malformed endpoint (os error 32).
        Err(err) if is_transient_devtools_port_io_error(&err) => Ok(None),
        Err(err) => Err(ServiceError::CdpEndpointInvalid(err.to_string())),
    }
}

fn is_transient_devtools_port_io_error(err: &std::io::Error) -> bool {
    matches!(
        err.raw_os_error(),
        Some(32) | Some(33) // ERROR_SHARING_VIOLATION | ERROR_LOCK_VIOLATION
    )
}

/// Poll for the endpoint until it appears or `timeout` elapses. Used by tests;
/// the launch path uses `try_read_endpoint` so it can also watch for early
/// process exit.
pub async fn wait_for_devtools_endpoint(
    user_data_path: &Path,
    timeout: Duration,
) -> Result<DevToolsEndpoint, ServiceError> {
    let deadline = Instant::now() + timeout;
    loop {
        if let Some(endpoint) = try_read_endpoint(user_data_path)? {
            return Ok(endpoint);
        }
        if Instant::now() >= deadline {
            return Err(ServiceError::CdpEndpointTimeout(
                user_data_path.display().to_string(),
            ));
        }
        sleep(POLL_INTERVAL).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_valid_contents() {
        let endpoint =
            parse_devtools_port_file("52341\n/devtools/browser/abc-123\n").unwrap();
        assert_eq!(endpoint.port, 52341);
        assert_eq!(
            endpoint.browser_ws_endpoint,
            "ws://127.0.0.1:52341/devtools/browser/abc-123"
        );
    }

    #[test]
    fn rejects_zero_port() {
        assert!(parse_devtools_port_file("0\n/devtools/browser/x").is_err());
    }

    #[test]
    fn rejects_missing_path() {
        assert!(parse_devtools_port_file("52341\n").is_err());
        assert!(parse_devtools_port_file("52341").is_err());
    }

    #[test]
    fn rejects_garbage_port() {
        assert!(parse_devtools_port_file("notaport\n/devtools/browser/x").is_err());
    }
}
