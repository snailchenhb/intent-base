use intent_base_types::{ProxyErrorCode, ProxyType};

/// Classify a `reqwest` transport error into a stable [`ProxyErrorCode`].
///
/// reqwest does not expose the precise OS/proxy cause as structured data, so we
/// combine its coarse predicates (`is_timeout`, `is_connect`) with a keyword
/// scan over the full error source chain. This is best-effort but stable enough
/// for the stage 3 failure taxonomy.
pub fn classify_reqwest_error(err: &reqwest::Error) -> ProxyErrorCode {
    classify_reqwest_error_for_proxy(err, ProxyType::Http)
}

/// Like [`classify_reqwest_error`] but applies HTTPS-proxy heuristics.
pub fn classify_reqwest_error_for_proxy(
    err: &reqwest::Error,
    proxy_type: ProxyType,
) -> ProxyErrorCode {
    classify_error_chain_for_proxy(
        &error_chain(err),
        err.is_timeout(),
        err.is_connect(),
        proxy_type,
    )
}

/// Classify a flattened error chain (also used by unit tests).
pub fn classify_error_chain(
    chain: &str,
    is_timeout: bool,
    is_connect: bool,
) -> ProxyErrorCode {
    classify_error_chain_for_proxy(chain, is_timeout, is_connect, ProxyType::Http)
}

pub fn classify_error_chain_for_proxy(
    chain: &str,
    is_timeout: bool,
    is_connect: bool,
    proxy_type: ProxyType,
) -> ProxyErrorCode {
    let chain = chain.to_lowercase();
    let code = classify_error_chain_inner(&chain, is_timeout, is_connect);
    if matches!(code, ProxyErrorCode::TcpRefused)
        && proxy_type == ProxyType::Https
        && !chain.contains("refused")
        && !chain.contains("10061")
    {
        return ProxyErrorCode::TlsFailed;
    }
    code
}

fn classify_error_chain_inner(
    chain: &str,
    is_timeout: bool,
    is_connect: bool,
) -> ProxyErrorCode {

    if chain.contains("407")
        || chain.contains("proxy authentication")
        || chain.contains("authentication required")
        // hyper-util's HTTP CONNECT tunnel reports a 407 as
        // `TunnelError::ProxyAuthRequired` whose Display is
        // "tunnel error: proxy authorization required" — note "authorization",
        // not "authentication", and it carries no "407" token.
        || chain.contains("proxy authorization required")
        || chain.contains("authorization required")
        || chain.contains("auth failed")
    {
        return ProxyErrorCode::AuthFailed;
    }

    // DNS is checked before the timeout predicate on purpose: a name-resolution
    // failure sometimes surfaces with a "timed out" token (e.g. a stalled
    // resolver), and it should still be classified as DNS rather than TCP.
    if chain.contains("dns")
        || chain.contains("failed to lookup")
        || chain.contains("failed to lookup address information")
        || chain.contains("name or service not known")
        || chain.contains("name resolution")
        || chain.contains("nodename nor servname")
        // Windows resolver (WSAHOST_NOT_FOUND / WSANO_DATA) phrasings.
        || chain.contains("no such host")
        || chain.contains("host not found")
        || chain.contains("os error 11001")
        || chain.contains("os error 11004")
        || chain.contains("getaddrinfo")
    {
        return ProxyErrorCode::DnsFailed;
    }

    if is_timeout || chain.contains("timed out") || chain.contains("timeout") {
        return ProxyErrorCode::TcpTimeout;
    }

    // TLS before generic "refused": HTTPS-proxy handshake failures often include
    // "connection refused by peer" / "forcibly closed" in the same chain as
    // ssl/tls tokens (F-005 extended matrix tls_failed misclassified as TCP_REFUSED).
    if chain.contains("certificate")
        || chain.contains("tls")
        || chain.contains("ssl")
        || chain.contains("handshake")
        || chain.contains("schannel")
        || chain.contains("sec_e_")
        || chain.contains("native tls")
        || chain.contains("not trusted")
        || chain.contains("untrusted")
    {
        return ProxyErrorCode::TlsFailed;
    }

    if chain.contains("refused") || chain.contains("10061") {
        return ProxyErrorCode::TcpRefused;
    }

    if is_connect {
        return ProxyErrorCode::TcpRefused;
    }

    ProxyErrorCode::Unknown
}

/// Flatten an error and its `source` chain into one lowercase string.
fn error_chain(err: &reqwest::Error) -> String {
    let mut parts = vec![err.to_string(), format!("{err:?}")];
    let mut source = std::error::Error::source(err);
    while let Some(inner) = source {
        parts.push(inner.to_string());
        parts.push(format!("{inner:?}"));
        source = inner.source();
    }
    parts.join(" | ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use intent_base_types::ProxyErrorCode;

    #[test]
    fn tls_tokens_take_priority_over_refused() {
        assert_eq!(
            classify_error_chain(
                "error sending request | tls handshake failure | connection refused by peer",
                false,
                false,
            ),
            ProxyErrorCode::TlsFailed
        );
    }

    #[test]
    fn plain_connection_refused_stays_tcp_refused() {
        assert_eq!(
            classify_error_chain(
                "tcp connect error | connection refused (os error 10061)",
                false,
                false,
            ),
            ProxyErrorCode::TcpRefused
        );
    }

    #[test]
    fn certificate_errors_are_tls_failed() {
        assert_eq!(
            classify_error_chain("invalid certificate: unknown issuer", false, false),
            ProxyErrorCode::TlsFailed
        );
    }

    #[test]
    fn reqwest_timeout_flag_maps_to_tcp_timeout() {
        assert_eq!(
            classify_error_chain("error sending request", true, false),
            ProxyErrorCode::TcpTimeout
        );
    }

    #[test]
    fn https_proxy_connect_without_refused_becomes_tls_failed() {
        assert_eq!(
            classify_error_chain_for_proxy(
                "error sending request for url (https://api.ipify.org/?format=json)",
                false,
                true,
                ProxyType::Https,
            ),
            ProxyErrorCode::TlsFailed
        );
    }
}
