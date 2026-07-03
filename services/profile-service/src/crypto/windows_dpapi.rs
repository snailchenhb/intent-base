use base64::Engine;
use windows_sys::Win32::Foundation::{GetLastError, LocalFree};
use windows_sys::Win32::Security::Cryptography::{
    CryptProtectData, CryptUnprotectData, CRYPT_INTEGER_BLOB,
};

use crate::crypto::secret_store::SecretStore;
use crate::error::ServiceError;

/// Tag distinguishing the DPAPI ciphertext format from any other secret
/// encoding, so a future migration can detect and re-wrap older blobs.
const PREFIX: &str = "dpapi:v1:";

/// Windows DPAPI-backed secret store.
///
/// Proxy passwords are encrypted with `CryptProtectData` (user scope) and stored
/// as `dpapi:v1:<base64>`; only the same Windows user account can recover them.
/// Plaintext is never returned except through `unprotect` and never logged.
pub struct WindowsDpapi;

impl WindowsDpapi {
    pub fn new() -> Self {
        WindowsDpapi
    }
}

impl Default for WindowsDpapi {
    fn default() -> Self {
        Self::new()
    }
}

impl SecretStore for WindowsDpapi {
    fn protect(&self, plaintext: &str) -> Result<String, ServiceError> {
        let mut input = plaintext.as_bytes().to_vec();
        let in_blob = CRYPT_INTEGER_BLOB {
            cbData: input.len() as u32,
            pbData: input.as_mut_ptr(),
        };
        let mut out_blob = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: std::ptr::null_mut(),
        };

        let ok = unsafe {
            CryptProtectData(
                &in_blob,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                0,
                &mut out_blob,
            )
        };
        if ok == 0 {
            return Err(ServiceError::SecretProtectFailed(format!(
                "CryptProtectData failed (error {})",
                last_error()
            )));
        }

        let encoded = unsafe {
            let slice = std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
            let encoded = base64::engine::general_purpose::STANDARD.encode(slice);
            LocalFree(out_blob.pbData as _);
            encoded
        };

        Ok(format!("{PREFIX}{encoded}"))
    }

    fn unprotect(&self, protected: &str) -> Result<String, ServiceError> {
        let encoded = protected.strip_prefix(PREFIX).ok_or_else(|| {
            ServiceError::SecretUnprotectFailed("unexpected secret format".to_string())
        })?;
        let mut bytes = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .map_err(|err| ServiceError::SecretUnprotectFailed(format!("base64: {err}")))?;

        let in_blob = CRYPT_INTEGER_BLOB {
            cbData: bytes.len() as u32,
            pbData: bytes.as_mut_ptr(),
        };
        let mut out_blob = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: std::ptr::null_mut(),
        };

        let ok = unsafe {
            CryptUnprotectData(
                &in_blob,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                0,
                &mut out_blob,
            )
        };
        if ok == 0 {
            return Err(ServiceError::SecretUnprotectFailed(format!(
                "CryptUnprotectData failed (error {})",
                last_error()
            )));
        }

        let data = unsafe {
            let slice = std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
            let data = slice.to_vec();
            LocalFree(out_blob.pbData as _);
            data
        };

        String::from_utf8(data)
            .map_err(|err| ServiceError::SecretUnprotectFailed(format!("utf8: {err}")))
    }
}

fn last_error() -> u32 {
    unsafe { GetLastError() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_and_no_plaintext_leak() {
        let store = WindowsDpapi::new();
        let protected = store.protect("hunter2").unwrap();
        assert!(protected.starts_with(PREFIX));
        assert!(!protected.contains("hunter2"));
        assert_eq!(store.unprotect(&protected).unwrap(), "hunter2");
    }

    #[test]
    fn rejects_foreign_format() {
        let store = WindowsDpapi::new();
        assert!(store.unprotect("devplain:v1:abc").is_err());
    }
}
