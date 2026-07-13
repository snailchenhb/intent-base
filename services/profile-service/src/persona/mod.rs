//! Stage 4 persona generation and persistence.
//!
//! A persona is derived deterministically from a Profile's `seed`: the same seed
//! always produces the exact same persona, with no dependency on the system
//! clock or a machine RNG. The full persona is written to `persona.json`; only a
//! summary plus a stable `persona_hash` are mirrored into SQLite.

pub mod canvas;
pub mod consistency;
pub mod distributions;
pub mod fonts;
pub mod generator;
pub mod hash;
pub mod migrate;
pub mod model;
pub mod schema;
pub mod validator;
pub mod webgl;
pub mod writer;

use std::path::Path;

use intent_base_types::{PersonaSummary, PersonaV1};

use crate::error::ServiceError;
use crate::storage::persona_snapshots::NewPersonaSnapshotRecord;

use self::consistency::ConsistencyWarning;
use self::generator::{PersonaGenerator, PersonaHints};

/// A freshly generated, validated, and on-disk persona, plus its derived
/// summary and consistency warnings. Carries everything callers need to persist
/// snapshot rows without re-reading the file.
pub struct GeneratedPersona {
    pub persona: PersonaV1,
    pub persona_hash: String,
    pub summary: PersonaSummary,
    pub warnings: Vec<ConsistencyWarning>,
}

impl GeneratedPersona {
    /// Build the SQLite snapshot row for this persona.
    pub fn to_snapshot_record(&self, profile_id: &str, persona_path: &Path) -> NewPersonaSnapshotRecord {
        NewPersonaSnapshotRecord {
            profile_id: profile_id.to_string(),
            schema_version: self.persona.schema_version,
            seed: self.persona.seed.clone(),
            persona_path: persona_path.to_string_lossy().to_string(),
            persona_hash: self.persona_hash.clone(),
            summary_json: summary_json(&self.summary),
        }
    }
}

/// Derive a persona from `seed`, validate it, write it atomically to
/// `persona_path`, and compute its summary + proxy-geo warnings. Performs no
/// database work, so it is reused by creation, the launch gate, and manual
/// regeneration.
pub fn generate_and_write(
    seed: &str,
    persona_path: &Path,
    hints: &PersonaHints,
) -> Result<GeneratedPersona, ServiceError> {
    let persona = PersonaGenerator::generate(seed, hints)?;
    validator::validate_persona(&persona)?;
    let persona_hash = writer::write_persona_snapshot(persona_path, &persona)?;
    let mut warnings = consistency::check_proxy_geo_consistency(&persona, hints.proxy_geo.as_ref());
    if let Ok(config) = crate::config::Config::from_env() {
        warnings.extend(consistency::check_chromium_version_consistency(
            &persona,
            &config.chromium_exe_path,
        ));
    }
    let summary = build_summary(&persona, &persona_hash, &warnings);

    Ok(GeneratedPersona {
        persona,
        persona_hash,
        summary,
        warnings,
    })
}

/// Build the compact [`PersonaSummary`] mirrored into SQLite and surfaced in the
/// UI, attaching any proxy-geo consistency warnings.
pub fn build_summary(
    persona: &PersonaV1,
    persona_hash: &str,
    warnings: &[ConsistencyWarning],
) -> PersonaSummary {
    PersonaSummary {
        schema_version: persona.schema_version,
        persona_hash: persona_hash.to_string(),
        locale: persona
            .languages
            .first()
            .cloned()
            .unwrap_or_else(|| persona.accept_language.clone()),
        timezone_id: persona.timezone_id.clone(),
        screen: persona.screen.clone(),
        hardware_concurrency: persona.hardware_concurrency,
        device_memory: persona.device_memory,
        webrtc_policy: persona.webrtc_policy,
        warnings: warnings.iter().map(ConsistencyWarning::to_dto).collect(),
    }
}

/// Serialize a [`PersonaSummary`] for the `persona_snapshots.summary_json`
/// column. Falls back to an empty object on the (practically impossible)
/// serialization failure so a snapshot write never fails on the summary alone.
pub fn summary_json(summary: &PersonaSummary) -> String {
    serde_json::to_string(summary).unwrap_or_else(|_| "{}".to_string())
}
