//! Profile bundle import/export (v1.0.0).

use serde::{Deserialize, Serialize};

use crate::persona::PersonaV1;
use crate::profile::ProfileDetail;
use crate::proxy::ProxyConfigRequest;

/// Top-level export container (`profile-bundle.schema.v1.json`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileBundleV1 {
    pub schema_version: u32,
    pub exported_at: String,
    pub profiles: Vec<BundleProfileEntry>,
    #[serde(default)]
    pub options: BundleExportOptions,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BundleExportOptions {
    #[serde(default)]
    pub include_user_data: bool,
    #[serde(default)]
    pub include_reports: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BundleProfileEntry {
    pub id: String,
    pub name: String,
    pub seed: String,
    #[serde(default)]
    pub remark: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    pub persona: PersonaV1,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub proxy: Option<ProxyConfigRequest>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ImportConflictStrategy {
    Skip,
    Rename,
    Replace,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportProfilesRequest {
    pub bundle: ProfileBundleV1,
    #[serde(default = "default_strategy")]
    pub strategy: ImportConflictStrategy,
}

fn default_strategy() -> ImportConflictStrategy {
    ImportConflictStrategy::Rename
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportConflict {
    pub source_id: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreviewResponse {
    pub to_create: u32,
    pub to_skip: u32,
    pub to_replace: u32,
    pub conflicts: Vec<ImportConflict>,
    pub needs_regeneration: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportProfilesResponse {
    pub created: Vec<ProfileDetail>,
    pub skipped: Vec<String>,
    pub replaced: Vec<String>,
    pub needs_regeneration: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportProfilesQuery {
    /// Comma-separated profile ids. Empty = export all.
    #[serde(default)]
    pub ids: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::persona::{
        PersonaScreen, PersonaV1, UserAgentBrandVersion, UserAgentMetadata, WebRtcPolicy,
    };

    fn sample_persona() -> PersonaV1 {
        PersonaV1 {
            schema_version: 1,
            seed: "bundle-seed".to_string(),
            ua: "Mozilla/5.0".to_string(),
            ua_metadata: UserAgentMetadata {
                platform: "Windows".to_string(),
                platform_version: "10.0.0".to_string(),
                architecture: "x86".to_string(),
                bitness: "64".to_string(),
                mobile: false,
                brands: vec![UserAgentBrandVersion {
                    brand: "Chromium".to_string(),
                    version: "120".to_string(),
                }],
                full_version_list: vec![],
                ua_full_version: None,
            },
            accept_language: "en-US,en".to_string(),
            languages: vec!["en-US".to_string()],
            timezone_id: "America/New_York".to_string(),
            screen: PersonaScreen {
                width: 1920,
                height: 1080,
                device_scale_factor: 1.0,
                taskbar_reserved_height: 40,
                taskbar_reserved_width: 0,
                avail_top: 0,
                avail_left: 0,
            },
            hardware_concurrency: 8,
            device_memory: 8,
            canvas_noise_seed: "canvas-seed-16chars".to_string(),
            audio_noise_seed: "audio-seed-16chars".to_string(),
            fonts_seed: "fonts-seed-16chars".to_string(),
            webgl_vendor: "Google Inc.".to_string(),
            webgl_renderer: "ANGLE (Intel)".to_string(),
            webgl_params_profile: None,
            canvas_dither_preset: None,
            font_profile_id: None,
            webrtc_policy: WebRtcPolicy::DisableNonProxiedUdp,
        }
    }

    #[test]
    fn profile_bundle_v1_json_roundtrip_camel_case() {
        let bundle = ProfileBundleV1 {
            schema_version: 1,
            exported_at: "2026-07-07T12:00:00Z".to_string(),
            profiles: vec![BundleProfileEntry {
                id: "profile_abc".to_string(),
                name: "Test".to_string(),
                seed: "seed-1".to_string(),
                remark: Some("note".to_string()),
                tags: vec!["tag-a".to_string()],
                persona: sample_persona(),
                proxy: None,
            }],
            options: BundleExportOptions::default(),
        };

        let json = serde_json::to_string(&bundle).unwrap();
        assert!(json.contains("\"schemaVersion\":1"));
        assert!(json.contains("\"exportedAt\""));
        assert!(json.contains("\"fontsSeed\""));

        let parsed: ProfileBundleV1 = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.schema_version, 1);
        assert_eq!(parsed.profiles.len(), 1);
        assert_eq!(parsed.profiles[0].persona.fonts_seed, "fonts-seed-16chars");
    }

    #[test]
    fn import_conflict_strategy_deserializes_lowercase() {
        let skip: ImportConflictStrategy = serde_json::from_str("\"skip\"").unwrap();
        assert_eq!(skip, ImportConflictStrategy::Skip);
        let rename: ImportConflictStrategy = serde_json::from_str("\"rename\"").unwrap();
        assert_eq!(rename, ImportConflictStrategy::Rename);
    }

    #[test]
    fn import_profiles_request_defaults_strategy_to_rename() {
        let raw = r#"{"bundle":{"schemaVersion":1,"exportedAt":"t","profiles":[]}}"#;
        let req: ImportProfilesRequest = serde_json::from_str(raw).unwrap();
        assert_eq!(req.strategy, ImportConflictStrategy::Rename);
    }
}
