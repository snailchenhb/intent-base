//! Backward-compatible reads for `persona.json` files written before newer v1
//! fields (e.g. `fontsSeed`, `webglVendor`, `webglRenderer`) were added.

use intent_base_types::PersonaV1;

use crate::persona::generator::derive_channel_seed;
use crate::persona::webgl::derive_webgl_identity;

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

    Ok(())
}

fn normalize_legacy_fields(persona: &mut PersonaV1) {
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
            persona.webgl_renderer = renderer;
        }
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
        assert!(validate_persona(&persona).is_ok());
    }

    #[test]
    fn legacy_fill_is_deterministic() {
        let a = parse_persona_json(LEGACY_PERSONA.as_bytes()).unwrap();
        let b = parse_persona_json(LEGACY_PERSONA.as_bytes()).unwrap();
        assert_eq!(a, b);
    }
}
