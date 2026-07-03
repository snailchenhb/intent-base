use intent_base_types::ProxyErrorCode;

/// Classify a `reqwest` transport error into a stable [`ProxyErrorCode`].
///
/// reqwest does not expose the precise OS/proxy cause as structured data, so we
/// combine its coarse predicates (`is_timeout`, `is_connect`) with a keyword
/// scan over the full error source chain. This is best-effort but stable enough
/// for the stage 3 failure taxonomy.
pub fn classify_reqwest_error(err: &reqwest::Error) -> ProxyErrorCode {
    let chain = error_chain(err);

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

    if err.is_timeout() || chain.contains("timed out") || chain.contains("timeout") {
        return ProxyErrorCode::TcpTimeout;
    }

    if chain.contains("refused") {
        return ProxyErrorCode::TcpRefused;
    }

    if chain.contains("certificate")
        || chain.contains("tls")
        || chain.contains("ssl")
        || chain.contains("handshake")
    {
        return ProxyErrorCode::TlsFailed;
    }

    if err.is_connect() {
        return ProxyErrorCode::TcpRefused;
    }

    ProxyErrorCode::Unknown
}

/// Flatten an error and its `source` chain into one lowercase string.
fn error_chain(err: &reqwest::Error) -> String {
    let mut parts = vec![err.to_string()];
    let mut source = std::error::Error::source(err);
    while let Some(inner) = source {
        parts.push(inner.to_string());
        source = inner.source();
    }
    parts.join(" | ").to_lowercase()
}
