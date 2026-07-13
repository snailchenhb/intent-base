use serde::{Deserialize, Serialize};

use crate::proxy::ProxyGeo;

/// Full fingerprint persona (schema v1). Mirrors `persona.json` on disk and the
/// `schemas/persona.schema.v1.json` contract field-for-field. This is the stable
/// input that stage 5 will hand to the Browser -> Renderer Mojo channel.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonaV1 {
    pub schema_version: i64,
    pub seed: String,
    pub ua: String,
    pub ua_metadata: UserAgentMetadata,
    pub accept_language: String,
    pub languages: Vec<String>,
    pub timezone_id: String,
    pub screen: PersonaScreen,
    pub hardware_concurrency: u8,
    pub device_memory: u8,
    pub canvas_noise_seed: String,
    pub audio_noise_seed: String,
    pub fonts_seed: String,
    pub webgl_vendor: String,
    pub webgl_renderer: String,
    /// Deep-check GPU profile (`win-d3d11-discrete`, etc.); derived from renderer.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub webgl_params_profile: Option<String>,
    /// Canvas dither preset (`natural-v1`, `legacy-uniform`); defaults when absent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub canvas_dither_preset: Option<String>,
    /// Windows font table id (`win-10`, `win-11`); must match uaMetadata.platformVersion.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_profile_id: Option<String>,
    pub webrtc_policy: WebRtcPolicy,
}

fn default_taskbar_reserved_height() -> u32 {
    40
}

/// Logical screen geometry advertised to the page.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonaScreen {
    pub width: u32,
    pub height: u32,
    pub device_scale_factor: f32,
    #[serde(default = "default_taskbar_reserved_height")]
    pub taskbar_reserved_height: u32,
    #[serde(default, skip_serializing_if = "is_zero_u32")]
    pub taskbar_reserved_width: u32,
    #[serde(default, skip_serializing_if = "is_zero_u32")]
    pub avail_top: u32,
    #[serde(default, skip_serializing_if = "is_zero_u32")]
    pub avail_left: u32,
}

fn is_zero_u32(value: &u32) -> bool {
    *value == 0
}

/// User-Agent Client Hints metadata, matching Chromium's
/// `blink::UserAgentMetadata` shape closely enough to feed it later.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserAgentMetadata {
    pub platform: String,
    pub platform_version: String,
    pub architecture: String,
    pub bitness: String,
    pub mobile: bool,
    pub brands: Vec<UserAgentBrandVersion>,
    pub full_version_list: Vec<UserAgentBrandVersion>,
    /// High-entropy `uaFullVersion` / `UserAgentMetadata.full_version`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ua_full_version: Option<String>,
}

/// A single `(brand, version)` pair in a Client Hints brand list.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserAgentBrandVersion {
    pub brand: String,
    pub version: String,
}

/// WebRTC IP handling policy. Stage 4 only records the choice; stage 5+ wires it
/// into the browser.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WebRtcPolicy {
    DisableNonProxiedUdp,
    DefaultPublicInterfaceOnly,
}

impl WebRtcPolicy {
    pub fn as_str(&self) -> &'static str {
        match self {
            WebRtcPolicy::DisableNonProxiedUdp => "disable_non_proxied_udp",
            WebRtcPolicy::DefaultPublicInterfaceOnly => "default_public_interface_only",
        }
    }
}

/// Compact persona view persisted alongside the hash in SQLite and surfaced in
/// the UI. The full persona always lives in `persona.json`; this is only a
/// digest so the database never duplicates the large JSON blob.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonaSummary {
    pub schema_version: i64,
    pub persona_hash: String,
    pub locale: String,
    pub timezone_id: String,
    pub screen: PersonaScreen,
    pub hardware_concurrency: u8,
    pub device_memory: u8,
    pub webrtc_policy: WebRtcPolicy,
    #[serde(default)]
    pub warnings: Vec<PersonaConsistencyWarning>,
}

/// A non-fatal mismatch between the persona and the proxy exit geo. Stage 4
/// records these but never blocks creation or launch on them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonaConsistencyWarning {
    pub code: String,
    pub message: String,
}

/// `GET /persona/preview` — current persona + proxy geo alignment hints.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonaPreviewResponse {
    pub persona: PersonaV1,
    pub suggested_timezone_id: Option<String>,
    pub proxy_geo: Option<ProxyGeo>,
    pub warnings: Vec<PersonaConsistencyWarning>,
    pub timezone_aligned: bool,
}
