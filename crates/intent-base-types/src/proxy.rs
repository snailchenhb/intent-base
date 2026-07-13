use serde::{Deserialize, Serialize};

/// Supported proxy protocols. Stage 3 adds connectivity checks on top of the
/// stage 1 type definition.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProxyType {
    Http,
    Https,
    Socks5,
}

impl ProxyType {
    pub fn as_db(&self) -> &'static str {
        match self {
            ProxyType::Http => "http",
            ProxyType::Https => "https",
            ProxyType::Socks5 => "socks5",
        }
    }

    pub fn from_db(raw: &str) -> Self {
        match raw {
            "https" => ProxyType::Https,
            "socks5" => ProxyType::Socks5,
            _ => ProxyType::Http,
        }
    }

    /// URL scheme used both for the Chromium `--proxy-server` flag and for the
    /// reqwest connectivity client.
    pub fn scheme(&self) -> &'static str {
        match self {
            ProxyType::Http => "http",
            ProxyType::Https => "https",
            ProxyType::Socks5 => "socks5",
        }
    }
}

/// Proxy configuration summary returned to the UI. The password is never
/// included; only a reference to the encrypted secret lives in the database.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyConfigSummary {
    pub proxy_type: ProxyType,
    pub host: String,
    pub port: u16,
    pub username: Option<String>,
    pub last_check_status: Option<String>,
    pub last_check_error: Option<String>,
}

/// Request body for `PUT /api/v1/profiles/:profile_id/proxy`.
///
/// `password` is plaintext on the wire (TLS/loopback) and is immediately
/// protected by the `SecretStore` before persistence; it is never stored in the
/// clear and never echoed back. Omitting `password` on update keeps the
/// existing secret.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyConfigRequest {
    pub proxy_type: ProxyType,
    pub host: String,
    pub port: u16,
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub bypass_list: Vec<String>,
}

/// Detailed proxy view returned by `GET`/`PUT /proxy`. Carries `hasPassword`
/// instead of the password and the most recent connectivity check.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyConfigDetail {
    pub proxy_type: ProxyType,
    pub host: String,
    pub port: u16,
    pub username: Option<String>,
    pub has_password: bool,
    pub bypass_list: Vec<String>,
    pub last_check: Option<ProxyCheckResult>,
}

/// Request body for `POST /api/v1/profiles/:profile_id/proxy/check`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyCheckRequest {
    #[serde(default)]
    pub force: bool,
}

/// Outcome of a single proxy connectivity check.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyCheckResult {
    pub status: ProxyCheckStatus,
    pub error_code: Option<ProxyErrorCode>,
    pub error_message: Option<String>,
    pub exit_ip: Option<String>,
    pub geo: Option<ProxyGeo>,
    pub latency_ms: Option<u64>,
    pub checked_at: String,
}

/// High-level check status.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProxyCheckStatus {
    Untested,
    Success,
    Failed,
}

impl ProxyCheckStatus {
    pub fn as_db(&self) -> &'static str {
        match self {
            ProxyCheckStatus::Untested => "untested",
            ProxyCheckStatus::Success => "success",
            ProxyCheckStatus::Failed => "failed",
        }
    }

    pub fn from_db(raw: &str) -> Self {
        match raw {
            "success" => ProxyCheckStatus::Success,
            "failed" => ProxyCheckStatus::Failed,
            _ => ProxyCheckStatus::Untested,
        }
    }
}

/// Stable, machine-readable failure classification.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ProxyErrorCode {
    DnsFailed,
    TcpTimeout,
    TcpRefused,
    AuthFailed,
    TlsFailed,
    HttpFailed,
    ExitIpFailed,
    InvalidConfig,
    Unknown,
}

impl ProxyErrorCode {
    pub fn as_db(&self) -> &'static str {
        match self {
            ProxyErrorCode::DnsFailed => "DNS_FAILED",
            ProxyErrorCode::TcpTimeout => "TCP_TIMEOUT",
            ProxyErrorCode::TcpRefused => "TCP_REFUSED",
            ProxyErrorCode::AuthFailed => "AUTH_FAILED",
            ProxyErrorCode::TlsFailed => "TLS_FAILED",
            ProxyErrorCode::HttpFailed => "HTTP_FAILED",
            ProxyErrorCode::ExitIpFailed => "EXIT_IP_FAILED",
            ProxyErrorCode::InvalidConfig => "INVALID_CONFIG",
            ProxyErrorCode::Unknown => "UNKNOWN",
        }
    }

    pub fn from_db(raw: &str) -> Self {
        match raw {
            "DNS_FAILED" => ProxyErrorCode::DnsFailed,
            "TCP_TIMEOUT" => ProxyErrorCode::TcpTimeout,
            "TCP_REFUSED" => ProxyErrorCode::TcpRefused,
            "AUTH_FAILED" => ProxyErrorCode::AuthFailed,
            "TLS_FAILED" => ProxyErrorCode::TlsFailed,
            "HTTP_FAILED" => ProxyErrorCode::HttpFailed,
            "EXIT_IP_FAILED" => ProxyErrorCode::ExitIpFailed,
            "INVALID_CONFIG" => ProxyErrorCode::InvalidConfig,
            _ => ProxyErrorCode::Unknown,
        }
    }
}

/// Basic geo information about the proxy exit node. Stage 3 leaves this empty by
/// default; a later geoip backend can populate it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyGeo {
    pub country: Option<String>,
    pub region: Option<String>,
    pub city: Option<String>,
    pub timezone: Option<String>,
    pub asn: Option<String>,
}
