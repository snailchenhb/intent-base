pub mod secret_store;

#[cfg(target_os = "windows")]
pub mod windows_dpapi;

#[cfg(not(target_os = "windows"))]
pub mod dev_secret_store;

use secret_store::SharedSecretStore;

/// Build the platform secret store. Windows uses DPAPI; other platforms fall
/// back to a dev-only store that does not provide confidentiality.
pub fn default_secret_store() -> SharedSecretStore {
    #[cfg(target_os = "windows")]
    {
        std::sync::Arc::new(windows_dpapi::WindowsDpapi::new())
    }

    #[cfg(not(target_os = "windows"))]
    {
        tracing::warn!(
            "using the dev-only plaintext secret store; proxy passwords are NOT encrypted at rest"
        );
        std::sync::Arc::new(dev_secret_store::DevSecretStore::new())
    }
}
