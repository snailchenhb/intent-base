use std::time::Duration;

use crate::error::ServiceError;
use crate::proxy::model::ResolvedProxyConfig;

/// Build a `reqwest::Client` that routes all traffic through the given proxy.
///
/// Supports HTTP, HTTPS and SOCKS5 proxies, with optional username/password.
/// Credentials are attached via reqwest's proxy basic-auth so they never appear
/// in a process-visible command line.
pub fn build_proxy_client(
    config: &ResolvedProxyConfig,
    connect_timeout: Duration,
    request_timeout: Duration,
) -> Result<reqwest::Client, ServiceError> {
    if config.host.trim().is_empty() {
        return Err(ServiceError::ProfileValidation {
            code: "PROXY_INVALID_CONFIG",
            message: "proxy host is empty".to_string(),
        });
    }
    if config.port == 0 {
        return Err(ServiceError::ProfileValidation {
            code: "PROXY_INVALID_CONFIG",
            message: "proxy port is zero".to_string(),
        });
    }

    let proxy_url = format!(
        "{}://{}:{}",
        config.proxy_type.scheme(),
        config.host,
        config.port
    );

    let mut proxy =
        reqwest::Proxy::all(proxy_url.as_str()).map_err(|err| ServiceError::ProfileValidation {
            code: "PROXY_INVALID_CONFIG",
            message: format!("invalid proxy url: {err}"),
        })?;

    if let Some(username) = config.username.as_deref().filter(|u| !u.is_empty()) {
        let password = config.password.as_ref().map(|p| p.expose()).unwrap_or("");
        proxy = proxy.basic_auth(username, password);
    }

    reqwest::Client::builder()
        .proxy(proxy)
        .connect_timeout(connect_timeout)
        .timeout(request_timeout)
        .build()
        .map_err(|err| ServiceError::Internal(format!("failed to build proxy client: {err}")))
}
