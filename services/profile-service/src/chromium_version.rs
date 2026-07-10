//! Resolved Chromium build version used to keep persona UA / Client Hints aligned
//! with the patched binary (F-011).

use std::path::{Path, PathBuf};

use serde::Deserialize;

use crate::config::Config;

/// Chrome version bound to the installed patched binary.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChromiumVersion {
    pub major: u16,
    /// Full product version, e.g. `149.0.7632.0`.
    pub full: String,
}

#[derive(Debug, Deserialize)]
struct VersionManifest {
    major: u16,
    full: String,
}

/// Load the version manifest adjacent to `chrome.exe`, if present.
pub fn load_chromium_version(chrome_exe: &Path) -> Option<ChromiumVersion> {
    let manifest_path = chrome_exe
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("version_manifest.json");
    let bytes = std::fs::read(&manifest_path).ok()?;
    let manifest: VersionManifest = serde_json::from_slice(&bytes).ok()?;
    if manifest.full.is_empty() || manifest.major == 0 {
        return None;
    }
    Some(ChromiumVersion {
        major: manifest.major,
        full: manifest.full,
    })
}

/// Resolve the bound Chromium version from service config (env / data dir).
pub fn load_bound_chromium_version(config: &Config) -> Option<ChromiumVersion> {
    load_chromium_version(&config.chromium_exe_path)
}

/// Extract the Chrome major from a legacy UA string (`Chrome/124.0.0.0`).
pub fn chrome_major_from_ua(ua: &str) -> Option<u16> {
    let marker = "Chrome/";
    let start = ua.find(marker)? + marker.len();
    let tail = &ua[start..];
    let major_str = tail.split('.').next()?;
    major_str.parse().ok()
}

/// Default manifest search path for tooling.
pub fn default_chrome_exe_from_env() -> PathBuf {
    Config::from_env()
        .map(|c| c.chromium_exe_path)
        .unwrap_or_else(|_| PathBuf::from("./runtime/bin/chromium/chrome.exe"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_chrome_major_from_ua() {
        assert_eq!(
            chrome_major_from_ua(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
                 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
            ),
            Some(124)
        );
    }
}
