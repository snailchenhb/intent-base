use std::path::PathBuf;

use crate::error::ServiceError;

const DEFAULT_HOST: &str = "127.0.0.1";
const DEFAULT_PORT: u16 = 17390;
const DEFAULT_DATA_DIR: &str = "./runtime";
const DEFAULT_BROWSER_LAUNCH_TIMEOUT_MS: u64 = 15_000;
const DEFAULT_BROWSER_STOP_TIMEOUT_MS: u64 = 8_000;
const DEFAULT_PROXY_CONNECT_TIMEOUT_MS: u64 = 5_000;
const DEFAULT_PROXY_REQUEST_TIMEOUT_MS: u64 = 10_000;
const MIN_TIMEOUT_MS: u64 = 1_000;

/// Runtime configuration resolved from environment variables with stage 0
/// defaults. See `.env.example`.
#[derive(Debug, Clone)]
pub struct Config {
    pub host: String,
    pub port: u16,
    pub data_dir: PathBuf,
    pub database_path: PathBuf,
    /// Path to the Chromium/Chrome executable used to launch Profiles. Existence
    /// is validated lazily at launch time (so the service can start without a
    /// browser installed yet).
    pub chromium_exe_path: PathBuf,
    pub browser_launch_timeout_ms: u64,
    pub browser_stop_timeout_ms: u64,
    /// Endpoint returning `{"ip": "<addr>"}` used to read the proxy exit IP.
    pub proxy_check_exit_ip_endpoint: String,
    pub proxy_connect_timeout_ms: u64,
    pub proxy_request_timeout_ms: u64,
}

/// Default Chromium executable location under the data directory.
fn default_chromium_path(data_dir: &std::path::Path) -> PathBuf {
    data_dir.join("bin").join("chromium").join("chrome.exe")
}

impl Config {
    /// Build config from process environment, applying stage 0 defaults.
    pub fn from_env() -> Result<Self, ServiceError> {
        let host = std::env::var("INTENT_BASE_HOST").unwrap_or_else(|_| DEFAULT_HOST.to_string());

        let port = match std::env::var("INTENT_BASE_PORT") {
            Ok(raw) => raw.parse::<u16>().map_err(|err| {
                ServiceError::ConfigInvalid(format!("INTENT_BASE_PORT is invalid: {err}"))
            })?,
            Err(_) => DEFAULT_PORT,
        };

        let data_dir = PathBuf::from(
            std::env::var("INTENT_BASE_DATA_DIR").unwrap_or_else(|_| DEFAULT_DATA_DIR.to_string()),
        );

        let database_path = data_dir.join("db").join("intent-base.sqlite");

        let chromium_exe_path = match std::env::var("INTENT_BASE_CHROMIUM_PATH") {
            Ok(raw) if !raw.trim().is_empty() => PathBuf::from(raw),
            _ => default_chromium_path(&data_dir),
        };

        let browser_launch_timeout_ms = parse_timeout(
            "INTENT_BASE_BROWSER_LAUNCH_TIMEOUT_MS",
            DEFAULT_BROWSER_LAUNCH_TIMEOUT_MS,
        )?;
        let browser_stop_timeout_ms = parse_timeout(
            "INTENT_BASE_BROWSER_STOP_TIMEOUT_MS",
            DEFAULT_BROWSER_STOP_TIMEOUT_MS,
        )?;

        let proxy_check_exit_ip_endpoint = match std::env::var("INTENT_BASE_PROXY_EXIT_IP_ENDPOINT")
        {
            Ok(raw) if !raw.trim().is_empty() => raw,
            _ => crate::proxy::checker::DEFAULT_EXIT_IP_ENDPOINT.to_string(),
        };
        let proxy_connect_timeout_ms = parse_timeout(
            "INTENT_BASE_PROXY_CONNECT_TIMEOUT_MS",
            DEFAULT_PROXY_CONNECT_TIMEOUT_MS,
        )?;
        let proxy_request_timeout_ms = parse_timeout(
            "INTENT_BASE_PROXY_REQUEST_TIMEOUT_MS",
            DEFAULT_PROXY_REQUEST_TIMEOUT_MS,
        )?;

        Ok(Self {
            host,
            port,
            data_dir,
            database_path,
            chromium_exe_path,
            browser_launch_timeout_ms,
            browser_stop_timeout_ms,
            proxy_check_exit_ip_endpoint,
            proxy_connect_timeout_ms,
            proxy_request_timeout_ms,
        })
    }

    /// Build a config rooted at an explicit data directory. Used by tests to
    /// isolate each case in its own temp directory.
    pub fn with_data_dir(data_dir: PathBuf) -> Self {
        let database_path = data_dir.join("db").join("intent-base.sqlite");
        let chromium_exe_path = default_chromium_path(&data_dir);
        Self {
            host: DEFAULT_HOST.to_string(),
            port: DEFAULT_PORT,
            data_dir,
            database_path,
            chromium_exe_path,
            browser_launch_timeout_ms: DEFAULT_BROWSER_LAUNCH_TIMEOUT_MS,
            browser_stop_timeout_ms: DEFAULT_BROWSER_STOP_TIMEOUT_MS,
            proxy_check_exit_ip_endpoint: crate::proxy::checker::DEFAULT_EXIT_IP_ENDPOINT
                .to_string(),
            proxy_connect_timeout_ms: DEFAULT_PROXY_CONNECT_TIMEOUT_MS,
            proxy_request_timeout_ms: DEFAULT_PROXY_REQUEST_TIMEOUT_MS,
        }
    }

    /// Launch timeout as a `Duration`.
    pub fn browser_launch_timeout(&self) -> std::time::Duration {
        std::time::Duration::from_millis(self.browser_launch_timeout_ms)
    }

    /// Stop timeout as a `Duration`.
    pub fn browser_stop_timeout(&self) -> std::time::Duration {
        std::time::Duration::from_millis(self.browser_stop_timeout_ms)
    }

    /// Build a proxy connectivity checker from the configured endpoint and
    /// timeouts.
    pub fn proxy_checker(&self) -> crate::proxy::checker::ProxyChecker {
        crate::proxy::checker::ProxyChecker::new(
            self.proxy_check_exit_ip_endpoint.clone(),
            std::time::Duration::from_millis(self.proxy_connect_timeout_ms),
            std::time::Duration::from_millis(self.proxy_request_timeout_ms),
        )
    }

    /// `host:port` bind address.
    pub fn bind_addr(&self) -> String {
        format!("{}:{}", self.host, self.port)
    }

    /// sqlite connection URL. `?mode=rwc` lets sqlx create the file if missing.
    pub fn database_url(&self) -> String {
        format!("sqlite://{}?mode=rwc", self.database_path.display())
    }
}

/// Parse a millisecond timeout env var, applying `default` when unset and
/// rejecting values below `MIN_TIMEOUT_MS`.
fn parse_timeout(key: &str, default: u64) -> Result<u64, ServiceError> {
    let value = match std::env::var(key) {
        Ok(raw) => raw
            .parse::<u64>()
            .map_err(|err| ServiceError::ConfigInvalid(format!("{key} is invalid: {err}")))?,
        Err(_) => default,
    };
    if value < MIN_TIMEOUT_MS {
        return Err(ServiceError::ConfigInvalid(format!(
            "{key} must be at least {MIN_TIMEOUT_MS}ms"
        )));
    }
    Ok(value)
}
