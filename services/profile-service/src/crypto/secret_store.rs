use std::sync::Arc;

use crate::error::ServiceError;

/// Abstraction over OS secret protection used for proxy passwords. Plaintext
/// passwords must never be persisted; callers store the opaque `protect` output
/// (a `password_ref`) and recover it with `unprotect`.
///
/// Implementations must never log or otherwise leak the plaintext they handle.
pub trait SecretStore: Send + Sync {
    /// Encrypt `plaintext` into an opaque, storable string.
    fn protect(&self, plaintext: &str) -> Result<String, ServiceError>;

    /// Recover plaintext previously produced by `protect`.
    fn unprotect(&self, protected: &str) -> Result<String, ServiceError>;
}

/// Thread-safe, cloneable handle to the process-wide secret store, shared via
/// `AppState`.
pub type SharedSecretStore = Arc<dyn SecretStore>;
