//! Persona validation and staleness detection.

use std::path::Path;

use intent_base_types::PersonaV1;

use crate::chromium_version::{chrome_major_from_ua, load_chromium_version, ChromiumVersion};
use crate::error::ServiceError;
use crate::persona::distributions::{CPU_VALUES, DEFAULT_TASKBAR_RESERVED_HEIGHT, MEMORY_VALUES};
use crate::persona::generator::major_from_brand_version;
use crate::persona::migrate::parse_persona_json;
use crate::persona::schema::PERSONA_SCHEMA_VERSION;

const MIN_NOISE_SEED_LEN: usize = 16;
const MIN_SCREEN_WIDTH: u32 = 800;
const MIN_SCREEN_HEIGHT: u32 = 600;
const MIN_TASKBAR_RESERVED_HEIGHT: u32 = 24;
const MAX_TASKBAR_RESERVED_HEIGHT: u32 = 80;

/// Validate persona completeness and field ranges. Mirrors the JSON Schema so a
/// persona that fails here would also fail external validation.
pub fn validate_persona(persona: &PersonaV1) -> Result<(), ServiceError> {
    if persona.schema_version != PERSONA_SCHEMA_VERSION {
        return fail(format!(
            "unexpected schemaVersion {}",
            persona.schema_version
        ));
    }
    if persona.seed.trim().is_empty() {
        return fail("seed must not be empty");
    }
    if persona.ua.trim().is_empty() {
        return fail("ua must not be empty");
    }
    if persona.ua_metadata.platform.trim().is_empty() {
        return fail("uaMetadata.platform must not be empty");
    }
    if persona.accept_language.trim().is_empty() {
        return fail("acceptLanguage must not be empty");
    }
    if persona.languages.is_empty() {
        return fail("languages must not be empty");
    }
    if persona.timezone_id.trim().is_empty() {
        return fail("timezoneId must not be empty");
    }
    if persona.screen.width < MIN_SCREEN_WIDTH || persona.screen.height < MIN_SCREEN_HEIGHT {
        return fail(format!(
            "screen {}x{} is below the minimum",
            persona.screen.width, persona.screen.height
        ));
    }
    if persona.screen.device_scale_factor < 1.0 {
        return fail("screen.deviceScaleFactor must be >= 1");
    }
    let taskbar_height = effective_taskbar_height(&persona.screen);
    if taskbar_height < MIN_TASKBAR_RESERVED_HEIGHT
        || taskbar_height > MAX_TASKBAR_RESERVED_HEIGHT
    {
        return fail(format!(
            "screen.taskbarReservedHeight {} not in [{}, {}]",
            taskbar_height, MIN_TASKBAR_RESERVED_HEIGHT, MAX_TASKBAR_RESERVED_HEIGHT
        ));
    }
    if taskbar_height >= persona.screen.height {
        return fail("screen.taskbarReservedHeight must be less than screen.height");
    }
    if persona.screen.taskbar_reserved_width >= persona.screen.width {
        return fail("screen.taskbarReservedWidth must be less than screen.width");
    }
    if !CPU_VALUES.contains(&persona.hardware_concurrency) {
        return fail(format!(
            "hardwareConcurrency {} not in the allowed set",
            persona.hardware_concurrency
        ));
    }
    if !MEMORY_VALUES.contains(&persona.device_memory) {
        return fail(format!(
            "deviceMemory {} not in the allowed set",
            persona.device_memory
        ));
    }
    if persona.canvas_noise_seed.len() < MIN_NOISE_SEED_LEN {
        return fail("canvasNoiseSeed is too short");
    }
    if persona.audio_noise_seed.len() < MIN_NOISE_SEED_LEN {
        return fail("audioNoiseSeed is too short");
    }
    if persona.fonts_seed.len() < MIN_NOISE_SEED_LEN {
        return fail("fontsSeed is too short");
    }
    if persona.webgl_vendor.trim().is_empty() {
        return fail("webglVendor must not be empty");
    }
    if persona.webgl_renderer.trim().is_empty() {
        return fail("webglRenderer must not be empty");
    }
    if !persona.webgl_renderer.starts_with("ANGLE (") {
        return fail("webglRenderer must be an ANGLE GPU string");
    }
    crate::persona::webgl::validate_webgl_chain(
        &persona.webgl_vendor,
        &persona.webgl_renderer,
        &persona.ua_metadata.platform,
    )
    .map_err(validation_err)?;
    if let Some(ref profile) = persona.webgl_params_profile {
        crate::persona::webgl::validate_webgl_params_profile(profile, &persona.webgl_renderer)
            .map_err(validation_err)?;
    }
    if let Some(ref preset) = persona.canvas_dither_preset {
        crate::persona::canvas::validate_canvas_dither_preset(preset)
            .map_err(validation_err)?;
    }
    if persona.ua_metadata.platform.eq_ignore_ascii_case("Windows") {
        if let Some(ref font_profile_id) = persona.font_profile_id {
            crate::persona::fonts::validate_font_profile_chain(
                font_profile_id,
                &persona.ua_metadata.platform_version,
            )
            .map_err(validation_err)?;
        }
    }
    validate_version_chain(persona)?;
    Ok(())
}

/// F-011: `ua`, brands, fullVersionList, and uaFullVersion must share one major.
fn validate_version_chain(persona: &PersonaV1) -> Result<(), ServiceError> {
    let ua_major = chrome_major_from_ua(&persona.ua)
        .ok_or_else(|| validation_err("ua must contain Chrome/<major>"))?;

    for brand in &persona.ua_metadata.brands {
        if brand.brand.contains("Chromium") || brand.brand.contains("Chrome") {
            let major = major_from_brand_version(&brand.version)
                .ok_or_else(|| validation_err(format!("invalid brand version for {}", brand.brand)))?;
            if major != ua_major {
                return fail(format!(
                    "uaMetadata.brands {} major {major} != ua major {ua_major}",
                    brand.brand
                ));
            }
        }
    }

    if let Some(chrome_full) = persona
        .ua_metadata
        .full_version_list
        .iter()
        .find(|b| b.brand == "Google Chrome")
    {
        let full_major = major_from_brand_version(&chrome_full.version).ok_or_else(|| {
            validation_err("uaMetadata.fullVersionList Google Chrome version invalid")
        })?;
        if full_major != ua_major {
            return fail(format!(
                "fullVersionList major {full_major} != ua major {ua_major}"
            ));
        }
        if let Some(explicit) = persona.ua_metadata.ua_full_version.as_deref() {
            if explicit != chrome_full.version {
                return fail(
                    "uaMetadata.uaFullVersion must match Google Chrome fullVersionList entry",
                );
            }
        }
    } else {
        return fail("uaMetadata.fullVersionList must include Google Chrome");
    }

    Ok(())
}

/// Whether persona UA major matches the installed Chromium binary (if manifest exists).
pub fn chromium_binary_mismatch(
    persona: &PersonaV1,
    chrome_exe: &std::path::Path,
) -> Option<ChromiumVersion> {
    let bound = load_chromium_version(chrome_exe)?;
    let ua_major = chrome_major_from_ua(&persona.ua)?;
    if ua_major != bound.major {
        Some(bound)
    } else {
        None
    }
}

/// Whether the persona at `path` must be regenerated before use: the file is
/// missing, unreadable, a stage 1 placeholder, the wrong schema version, or
/// otherwise invalid.
pub fn needs_regeneration(path: &Path, expected_schema_version: i64) -> bool {
    let Ok(bytes) = std::fs::read(path) else {
        return true;
    };
    let Ok(value) = serde_json::from_slice::<serde_json::Value>(&bytes) else {
        return true;
    };

    if value.get("status").and_then(|v| v.as_str()) == Some("placeholder") {
        return true;
    }
    match value.get("schemaVersion").and_then(|v| v.as_i64()) {
        Some(version) if version == expected_schema_version => {}
        _ => return true,
    }

    match parse_persona_json(&bytes) {
        Ok(persona) => validate_persona(&persona).is_err(),
        Err(_) => true,
    }
}

fn effective_taskbar_height(screen: &intent_base_types::PersonaScreen) -> u32 {
    if screen.taskbar_reserved_height > 0 {
        screen.taskbar_reserved_height
    } else {
        DEFAULT_TASKBAR_RESERVED_HEIGHT
    }
}

fn fail(message: impl Into<String>) -> Result<(), ServiceError> {
    Err(validation_err(message))
}

fn validation_err(message: impl Into<String>) -> ServiceError {
    ServiceError::PersonaValidationFailed(message.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::persona::generator::{PersonaGenerator, PersonaHints};

    #[test]
    fn generated_persona_is_valid() {
        let persona = PersonaGenerator::generate("seed-v", &PersonaHints::default()).unwrap();
        assert!(validate_persona(&persona).is_ok());
    }

    #[test]
    fn mismatched_font_profile_fails_validation() {
        let mut persona = PersonaGenerator::generate("seed-v", &PersonaHints::default()).unwrap();
        persona.font_profile_id = Some("win-11".to_string());
        persona.ua_metadata.platform_version = "10.0.0".to_string();
        assert!(validate_persona(&persona).is_err());
    }

    #[test]
    fn placeholder_needs_regeneration() {
        let dir = std::env::temp_dir().join(format!("ib-val-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("persona.json");
        std::fs::write(
            &path,
            br#"{"schemaVersion":1,"seed":"x","status":"placeholder"}"#,
        )
        .unwrap();
        assert!(needs_regeneration(&path, PERSONA_SCHEMA_VERSION));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_file_needs_regeneration() {
        let path = std::env::temp_dir().join("definitely-missing-persona-xyz.json");
        assert!(needs_regeneration(&path, PERSONA_SCHEMA_VERSION));
    }

    #[test]
    fn full_persona_does_not_need_regeneration() {
        use crate::persona::writer::write_persona_snapshot;
        let dir = std::env::temp_dir().join(format!("ib-val-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("persona.json");
        let persona = PersonaGenerator::generate("seed-full", &PersonaHints::default()).unwrap();
        write_persona_snapshot(&path, &persona).unwrap();
        assert!(!needs_regeneration(&path, PERSONA_SCHEMA_VERSION));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
