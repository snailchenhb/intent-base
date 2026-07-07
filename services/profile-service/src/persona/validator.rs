//! Persona validation and staleness detection.

use std::path::Path;

use intent_base_types::PersonaV1;

use crate::error::ServiceError;
use crate::persona::distributions::{CPU_VALUES, MEMORY_VALUES};
use crate::persona::migrate::parse_persona_json;
use crate::persona::schema::PERSONA_SCHEMA_VERSION;

const MIN_NOISE_SEED_LEN: usize = 16;
const MIN_SCREEN_WIDTH: u32 = 800;
const MIN_SCREEN_HEIGHT: u32 = 600;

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
    Ok(())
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

fn fail(message: impl Into<String>) -> Result<(), ServiceError> {
    Err(ServiceError::PersonaValidationFailed(message.into()))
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
