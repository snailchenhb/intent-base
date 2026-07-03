use base64::Engine;

use crate::crypto::secret_store::SecretStore;
use crate::error::ServiceError;

/// Tag marking the dev-only obfuscation format. Deliberately distinct from the
/// DPAPI prefix so the two can never be confused.
const PREFIX: &str = "devplain:v1:";

/// Development-only secret store for non-Windows builds.
///
/// This does NOT provide confidentiality: it only base64-encodes the secret so
/// the rest of the pipeline (storage, resolution, redaction) can be exercised
/// off Windows. It must never be used in a shipped build; production secret
/// protection is `WindowsDpapi`.
pub struct DevSecretStore;

impl DevSecretStore {
    pub fn new() -> Self {
        DevSecretStore
    }
}

impl Default for DevSecretStore {
    fn default() -> Self {
        Self::new()
    }
}

impl SecretStore for DevSecretStore {
    fn protect(&self, plaintext: &str) -> Result<String, ServiceError> {
        let encoded = base64::engine::general_purpose::STANDARD.encode(plaintext.as_bytes());
        Ok(format!("{PREFIX}{encoded}"))
    }

    fn unprotect(&self, protected: &str) -> Result<String, ServiceError> {
        let encoded = protected.strip_prefix(PREFIX).ok_or_else(|| {
            ServiceError::SecretUnprotectFailed("unexpected secret format".to_string())
        })?;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .map_err(|err| ServiceError::SecretUnprotectFailed(format!("base64: {err}")))?;
        String::from_utf8(bytes)
            .map_err(|err| ServiceError::SecretUnprotectFailed(format!("utf8: {err}")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_and_no_plaintext_leak() {
        let store = DevSecretStore::new();
        let protected = store.protect("hunter2").unwrap();
        assert!(protected.starts_with(PREFIX));
        assert!(!protected.contains("hunter2"));
        assert_eq!(store.unprotect(&protected).unwrap(), "hunter2");
    }

    #[test]
    fn rejects_foreign_format() {
        let store = DevSecretStore::new();
        assert!(store.unprotect("dpapi:v1:abc").is_err());
    }
}
