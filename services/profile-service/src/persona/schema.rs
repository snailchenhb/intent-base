//! Persona schema version constants. The single source of truth for what
//! "schema v1" means; future schema bumps update these and the migration path.

/// Current persona schema version. Bumping this invalidates on-disk personas and
/// forces regeneration on the next launch.
pub const PERSONA_SCHEMA_VERSION: i64 = 1;

/// Path (relative to the workspace) of the JSON Schema that documents the v1
/// persona contract. Used by external tooling, not loaded at runtime.
pub const PERSONA_SCHEMA_FILE: &str = "schemas/persona.schema.v1.json";
