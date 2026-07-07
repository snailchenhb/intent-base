use std::time::{Duration, Instant};

use intent_base_types::{ProxyCheckResult, ProxyCheckStatus, ProxyErrorCode};

use crate::proxy::error::classify_reqwest_error_for_proxy;
use crate::proxy::geo;
use crate::proxy::http_client::build_proxy_client;
use crate::proxy::model::ResolvedProxyConfig;
use crate::time::now_rfc3339;

/// Default exit-IP endpoint. Returns `{"ip":"<addr>"}`. Replaceable by a
/// self-hosted endpoint via configuration.
pub const DEFAULT_EXIT_IP_ENDPOINT: &str = "https://api.ipify.org?format=json";

/// Runs proxy connectivity checks and produces a normalized [`ProxyCheckResult`].
#[derive(Debug, Clone)]
pub struct ProxyChecker {
    exit_ip_endpoint: String,
    connect_timeout: Duration,
    request_timeout: Duration,
}

impl ProxyChecker {
    pub fn new(
        exit_ip_endpoint: impl Into<String>,
        connect_timeout: Duration,
        request_timeout: Duration,
    ) -> Self {
        Self {
            exit_ip_endpoint: exit_ip_endpoint.into(),
            connect_timeout,
            request_timeout,
        }
    }

    /// Perform a single check. Always returns a result (never `Err`); transport
    /// and protocol failures are encoded as `status = failed` with a stable
    /// [`ProxyErrorCode`].
    pub async fn check(&self, config: &ResolvedProxyConfig) -> ProxyCheckResult {
        let started = Instant::now();

        // Pre-resolve the proxy host so an unresolvable name (e.g. a `.invalid`
        // host, or any typo/dead DNS entry) is reported as DNS_FAILED
        // deterministically. Otherwise the failure is swallowed by the connect
        // timeout on platforms whose resolver stalls on such names, and the
        // request surfaces a generic timeout error with the real cause buried in
        // the source chain (F-005b: `.invalid` -> TCP_TIMEOUT on Windows).
        if self.resolve_proxy_host(config).await == HostResolution::Failed {
            return failure(
                ProxyErrorCode::DnsFailed,
                format!("proxy host '{}' did not resolve", config.host),
            );
        }

        let client =
            match build_proxy_client(config, self.connect_timeout, self.request_timeout) {
                Ok(client) => client,
                Err(err) => {
                    return failure(
                        ProxyErrorCode::InvalidConfig,
                        format!("invalid proxy configuration: {err}"),
                    );
                }
            };

        let response = match client.get(self.exit_ip_endpoint.as_str()).send().await {
            Ok(response) => response,
            Err(err) => {
                let code = classify_reqwest_error_for_proxy(&err, config.proxy_type);
                return failure(code, sanitize(err.to_string()));
            }
        };

        let status = response.status();
        if let Some(code) = classify_http_status(status.as_u16()) {
            return failure(code, format!("unexpected HTTP status {status}"));
        }

        let body = match response.json::<serde_json::Value>().await {
            Ok(body) => body,
            Err(err) => {
                return failure(
                    ProxyErrorCode::ExitIpFailed,
                    format!("failed to parse exit IP response: {}", sanitize(err.to_string())),
                );
            }
        };

        let Some(exit_ip) = extract_exit_ip(&body) else {
            return failure(
                ProxyErrorCode::ExitIpFailed,
                "exit IP missing from response".to_string(),
            );
        };

        let latency_ms = started.elapsed().as_millis() as u64;
        let geo = geo::lookup_geo(&exit_ip).await;

        ProxyCheckResult {
            status: ProxyCheckStatus::Success,
            error_code: None,
            error_message: None,
            exit_ip: Some(exit_ip),
            geo,
            latency_ms: Some(latency_ms),
            checked_at: now_rfc3339(),
        }
    }
}

/// Outcome of the proactive proxy-host DNS resolution.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum HostResolution {
    /// The host resolved to at least one address (or is an IP literal).
    Resolved,
    /// Name resolution returned an error (host not found / NXDOMAIN / no data).
    Failed,
    /// The resolver stalled past the connect timeout — inconclusive, so let the
    /// request path run and classify the resulting error normally rather than
    /// asserting DNS_FAILED on a merely-slow resolver.
    Inconclusive,
}

impl ProxyChecker {
    /// Resolve the proxy host up front. IP literals resolve trivially; only a
    /// genuine name-resolution error is reported as [`HostResolution::Failed`].
    async fn resolve_proxy_host(&self, config: &ResolvedProxyConfig) -> HostResolution {
        let lookup = tokio::net::lookup_host((config.host.as_str(), config.port));
        match tokio::time::timeout(self.connect_timeout, lookup).await {
            Ok(Ok(mut addrs)) => {
                if addrs.next().is_some() {
                    HostResolution::Resolved
                } else {
                    // Resolver returned success with an empty address set.
                    HostResolution::Failed
                }
            }
            Ok(Err(_)) => HostResolution::Failed,
            Err(_elapsed) => HostResolution::Inconclusive,
        }
    }
}

/// Map a proxied-request HTTP status to a proxy error code. `None` means the
/// status is a success (2xx) and the response body should be parsed for the
/// exit IP. `407` is treated as an authentication failure even when it arrives
/// as a normal HTTP response (some proxies answer 407 on the tunnelled request);
/// every other non-2xx is a generic `HTTP_FAILED`.
fn classify_http_status(status: u16) -> Option<ProxyErrorCode> {
    if (200..300).contains(&status) {
        None
    } else if status == 407 {
        Some(ProxyErrorCode::AuthFailed)
    } else {
        Some(ProxyErrorCode::HttpFailed)
    }
}

/// Extract the exit IP from the endpoint's JSON body (`{"ip":"<addr>"}`).
/// A missing or non-string `ip` field yields `None` -> `EXIT_IP_FAILED`.
fn extract_exit_ip(body: &serde_json::Value) -> Option<String> {
    body.get("ip")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
}

fn failure(code: ProxyErrorCode, message: String) -> ProxyCheckResult {
    ProxyCheckResult {
        status: ProxyCheckStatus::Failed,
        error_code: Some(code),
        error_message: Some(message),
        exit_ip: None,
        geo: None,
        latency_ms: None,
        checked_at: now_rfc3339(),
    }
}

/// Defensive redaction in case a proxy URL with embedded credentials ever leaks
/// into a reqwest error string.
fn sanitize(message: String) -> String {
    if let Some(at) = message.find('@') {
        if let Some(scheme) = message[..at].rfind("://") {
            let mut redacted = String::new();
            redacted.push_str(&message[..scheme + 3]);
            redacted.push_str("***");
            redacted.push_str(&message[at..]);
            return redacted;
        }
    }
    message
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::proxy::model::Secret;
    use intent_base_types::ProxyType;

    fn checker() -> ProxyChecker {
        ProxyChecker::new(
            "https://example.invalid/ip",
            Duration::from_secs(2),
            Duration::from_secs(2),
        )
    }

    fn cfg(host: &str, port: u16) -> ResolvedProxyConfig {
        ResolvedProxyConfig {
            proxy_type: ProxyType::Http,
            host: host.to_string(),
            port,
            username: Some("user".to_string()),
            password: Some(Secret::new("secret".to_string())),
            bypass_list: Vec::new(),
        }
    }

    // A single DNS label longer than 63 octets is syntactically invalid, so
    // getaddrinfo rejects it locally without consulting the network resolver.
    // Unlike a `.invalid` name, this stays deterministic even on machines whose
    // resolver hijacks NXDOMAIN into a sinkhole address (the very environment
    // that produced F-005b, where `.invalid` resolves and then connect-times-out).
    fn unresolvable_host() -> String {
        "a".repeat(300)
    }

    #[tokio::test]
    async fn unresolvable_host_resolves_to_failed() {
        let host = unresolvable_host();
        let outcome = checker().resolve_proxy_host(&cfg(&host, 8080)).await;
        assert_eq!(outcome, HostResolution::Failed);
    }

    #[tokio::test]
    async fn ip_literal_resolves_ok() {
        let outcome = checker().resolve_proxy_host(&cfg("127.0.0.1", 9)).await;
        assert_eq!(outcome, HostResolution::Resolved);
    }

    #[tokio::test]
    async fn full_check_reports_dns_failed_for_unresolvable_host() {
        let host = unresolvable_host();
        let result = checker().check(&cfg(&host, 8080)).await;
        assert_eq!(result.status, ProxyCheckStatus::Failed);
        assert_eq!(result.error_code, Some(ProxyErrorCode::DnsFailed));
    }

    #[test]
    fn http_status_classification() {
        assert_eq!(classify_http_status(200), None);
        assert_eq!(classify_http_status(204), None);
        assert_eq!(classify_http_status(407), Some(ProxyErrorCode::AuthFailed));
        assert_eq!(classify_http_status(403), Some(ProxyErrorCode::HttpFailed));
        assert_eq!(classify_http_status(500), Some(ProxyErrorCode::HttpFailed));
        assert_eq!(classify_http_status(302), Some(ProxyErrorCode::HttpFailed));
    }

    #[test]
    fn exit_ip_extraction() {
        assert_eq!(
            extract_exit_ip(&serde_json::json!({"ip": "203.0.113.7"})),
            Some("203.0.113.7".to_string())
        );
        // EXIT_IP_FAILED shapes: missing field, wrong type, empty string.
        assert_eq!(extract_exit_ip(&serde_json::json!({"addr": "1.2.3.4"})), None);
        assert_eq!(extract_exit_ip(&serde_json::json!({"ip": 12345})), None);
        assert_eq!(extract_exit_ip(&serde_json::json!({"ip": ""})), None);
    }
}
