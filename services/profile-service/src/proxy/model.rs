use std::fmt;

use intent_base_types::ProxyType;

/// A proxy password resolved (decrypted) for in-memory use only.
///
/// Wraps the plaintext so that accidental `Debug`/`Display` formatting (e.g. in
/// `tracing` fields or error messages) prints a redaction marker instead of the
/// secret. The plaintext is only reachable via [`Secret::expose`].
#[derive(Clone)]
pub struct Secret(String);

impl Secret {
    pub fn new(value: String) -> Self {
        Secret(value)
    }

    /// Borrow the underlying plaintext. Call sites must keep the result on the
    /// stack and never log it.
    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for Secret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Secret(***)")
    }
}

impl fmt::Display for Secret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("***")
    }
}

/// Proxy configuration with its password decrypted, used by the connectivity
/// checker and the launch path. Never serialized or returned over the API.
#[derive(Debug, Clone)]
pub struct ResolvedProxyConfig {
    pub proxy_type: ProxyType,
    pub host: String,
    pub port: u16,
    pub username: Option<String>,
    pub password: Option<Secret>,
    pub bypass_list: Vec<String>,
}
