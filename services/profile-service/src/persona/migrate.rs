//! Backward-compatible reads for `persona.json` files written before newer v1
//! fields (e.g. `fontsSeed`, `webglVendor`, `webglRenderer`) were added.

use intent_base_types::{PersonaV1, UserAgentBrandVersion};

use crate::chromium_version::chrome_major_from_ua;
use crate::persona::distributions::{
    DEFAULT_TASKBAR_RESERVED_HEIGHT, SCREEN_PROFILES,
};
use crate::persona::generator::derive_channel_seed;
use crate::persona::canvas::default_canvas_dither_preset;
use crate::persona::fonts::font_profile_for_platform_version;
use crate::persona::webgl::{derive_webgl_identity, resolve_webgl_params_profile};

const MIN_NOISE_SEED_LEN: usize = 16;

/// Parse a v1 persona blob, filling any missing legacy fields deterministically
/// from the profile seed.
pub fn parse_persona_json(bytes: &[u8]) -> Result<PersonaV1, String> {
    match serde_json::from_slice::<PersonaV1>(bytes) {
        Ok(mut persona) => {
            normalize_legacy_fields(&mut persona);
            Ok(persona)
        }
        Err(_) => {
            let mut value: serde_json::Value =
                serde_json::from_slice(bytes).map_err(|err| format!("invalid JSON: {err}"))?;
            inject_missing_fields(&mut value)?;
            let mut persona: PersonaV1 = serde_json::from_value(value)
                .map_err(|err| format!("legacy persona shape: {err}"))?;
            normalize_legacy_fields(&mut persona);
            Ok(persona)
        }
    }
}

fn inject_missing_fields(value: &mut serde_json::Value) -> Result<(), String> {
    let obj = value
        .as_object_mut()
        .ok_or_else(|| "persona root must be a JSON object".to_string())?;

    let seed = obj
        .get("seed")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "missing seed".to_string())?
        .to_string();

    if !field_has_min_len(obj, "fontsSeed", MIN_NOISE_SEED_LEN) {
        obj.insert(
            "fontsSeed".to_string(),
            serde_json::Value::String(derive_channel_seed(&seed, "fonts")),
        );
    }

    let platform = obj
        .get("uaMetadata")
        .and_then(|m| m.get("platform"))
        .and_then(|p| p.as_str())
        .unwrap_or("Windows")
        .to_string();

    let needs_vendor = !field_non_empty(obj, "webglVendor");
    let needs_renderer = !field_non_empty(obj, "webglRenderer");
    if needs_vendor || needs_renderer {
        let (vendor, renderer) = derive_webgl_identity(&seed, &platform);
        if needs_vendor {
            obj.insert(
                "webglVendor".to_string(),
                serde_json::Value::String(vendor),
            );
        }
        if needs_renderer {
            obj.insert(
                "webglRenderer".to_string(),
                serde_json::Value::String(renderer),
            );
        }
    }

    if !field_non_empty(obj, "webglParamsProfile") {
        let renderer = obj
            .get("webglRenderer")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| derive_webgl_identity(&seed, &platform).1);
        obj.insert(
            "webglParamsProfile".to_string(),
            serde_json::Value::String(resolve_webgl_params_profile(&renderer).to_string()),
        );
    }

    if !field_non_empty(obj, "canvasDitherPreset") {
        obj.insert(
            "canvasDitherPreset".to_string(),
            serde_json::Value::String(default_canvas_dither_preset().to_string()),
        );
    }

    let platform_version = obj
        .get("uaMetadata")
        .and_then(|m| m.get("platformVersion"))
        .and_then(|p| p.as_str())
        .unwrap_or("10.0.0")
        .to_string();
    if !field_non_empty(obj, "fontProfileId") {
        obj.insert(
            "fontProfileId".to_string(),
            serde_json::Value::String(
                font_profile_for_platform_version(&platform_version).to_string(),
            ),
        );
    }

    if let Some(screen) = obj.get_mut("screen").and_then(|v| v.as_object_mut()) {
        if !screen.contains_key("taskbarReservedHeight") {
            let width = screen.get("width").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
            let height = screen.get("height").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
            screen.insert(
                "taskbarReservedHeight".to_string(),
                serde_json::Value::from(taskbar_height_for_screen(width, height)),
            );
        }
    }

    Ok(())
}

fn normalize_legacy_fields(persona: &mut PersonaV1) {
    ensure_google_chrome_full_version(persona);
    if persona.ua_metadata.ua_full_version.as_deref().unwrap_or("").is_empty() {
        persona.ua_metadata.ua_full_version = persona
            .ua_metadata
            .full_version_list
            .iter()
            .find(|b| b.brand == "Google Chrome")
            .map(|b| b.version.clone());
    }
    if persona.fonts_seed.len() < MIN_NOISE_SEED_LEN {
        persona.fonts_seed = derive_channel_seed(&persona.seed, "fonts");
    }
    if persona.webgl_vendor.trim().is_empty() || persona.webgl_renderer.trim().is_empty() {
        let (vendor, renderer) =
            derive_webgl_identity(&persona.seed, &persona.ua_metadata.platform);
        if persona.webgl_vendor.trim().is_empty() {
            persona.webgl_vendor = vendor;
        }
        if persona.webgl_renderer.trim().is_empty() {
            persona.webgl_renderer = renderer.clone();
        }
    }
    if persona.webgl_params_profile.is_none() {
        persona.webgl_params_profile = Some(
            resolve_webgl_params_profile(&persona.webgl_renderer).to_string(),
        );
    }
    if persona.canvas_dither_preset.is_none() {
        persona.canvas_dither_preset =
            Some(default_canvas_dither_preset().to_string());
    }
    if persona.font_profile_id.is_none() {
        persona.font_profile_id = Some(
            font_profile_for_platform_version(&persona.ua_metadata.platform_version).to_string(),
        );
    }
    if persona.screen.taskbar_reserved_height == 0 {
        persona.screen.taskbar_reserved_height = taskbar_height_for_screen(
            persona.screen.width,
            persona.screen.height,
        );
    }
}

fn taskbar_height_for_screen(width: u32, height: u32) -> u32 {
    SCREEN_PROFILES
        .iter()
        .find(|profile| profile.width == width && profile.height == height)
        .map(|profile| profile.taskbar_reserved_height)
        .unwrap_or(DEFAULT_TASKBAR_RESERVED_HEIGHT)
}

/// F-011 / legacy: older persona files only listed Chromium in fullVersionList.
fn ensure_google_chrome_full_version(persona: &mut PersonaV1) {
    let has_chrome = persona
        .ua_metadata
        .full_version_list
        .iter()
        .any(|b| b.brand == "Google Chrome");
    if has_chrome {
        return;
    }
    let chrome_full = persona
        .ua_metadata
        .full_version_list
        .iter()
        .find(|b| b.brand == "Chromium")
        .map(|b| b.version.clone())
        .or_else(|| {
            chrome_major_from_ua(&persona.ua).map(|major| format!("{major}.0.0.0"))
        });
    if let Some(version) = chrome_full {
        persona.ua_metadata.full_version_list.push(UserAgentBrandVersion {
            brand: "Google Chrome".to_string(),
            version,
        });
    }
}

fn field_non_empty(obj: &serde_json::Map<String, serde_json::Value>, key: &str) -> bool {
    obj.get(key)
        .and_then(|v| v.as_str())
        .map(|s| !s.is_empty())
        .unwrap_or(false)
}

fn field_has_min_len(
    obj: &serde_json::Map<String, serde_json::Value>,
    key: &str,
    min_len: usize,
) -> bool {
    obj.get(key)
        .and_then(|v| v.as_str())
        .map(|s| s.len() >= min_len)
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::persona::validator::validate_persona;

    const LEGACY_PERSONA: &str = r#"{
  "schemaVersion": 1,
  "seed": "565178f83b8c4fa298819eef49b50be7",
  "ua": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "uaMetadata": {
    "platform": "Windows",
    "platformVersion": "10.0.0",
    "architecture": "x86",
    "bitness": "64",
    "mobile": false,
    "brands": [{"brand": "Chromium", "version": "126"}],
    "fullVersionList": [{"brand": "Chromium", "version": "126.0.0.0"}]
  },
  "acceptLanguage": "de-DE,de;q=0.9,en;q=0.8",
  "languages": ["de-DE", "de", "en"],
  "timezoneId": "Europe/Berlin",
  "screen": {"width": 1920, "height": 1080, "deviceScaleFactor": 1.0},
  "hardwareConcurrency": 16,
  "deviceMemory": 4,
  "canvasNoiseSeed": "a121b6991fee9f2cc0476fc2aca29e83c6e3314fb154a93e36454dfa29156e71",
  "audioNoiseSeed": "283d29d4d8bff03137d4a219a2d519eea019b44d3c4846513a75f2ee8b1286e2",
  "webrtcPolicy": "disable_non_proxied_udp"
}"#;

    #[test]
    fn legacy_persona_without_fonts_seed_parses() {
        let persona = parse_persona_json(LEGACY_PERSONA.as_bytes()).unwrap();
        assert!(persona.fonts_seed.len() >= MIN_NOISE_SEED_LEN);
        assert!(!persona.webgl_vendor.is_empty());
        assert!(persona.webgl_renderer.starts_with("ANGLE ("));
        assert!(
            persona
                .ua_metadata
                .full_version_list
                .iter()
                .any(|b| b.brand == "Google Chrome")
        );
        assert!(validate_persona(&persona).is_ok());
    }

    #[test]
    fn legacy_fill_is_deterministic() {
        let a = parse_persona_json(LEGACY_PERSONA.as_bytes()).unwrap();
        let b = parse_persona_json(LEGACY_PERSONA.as_bytes()).unwrap();
        assert_eq!(a, b);
    }
}
