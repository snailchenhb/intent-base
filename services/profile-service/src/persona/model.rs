//! Internal persona model.
//!
//! Stage 4 keeps the internal model identical to the shared API DTO so there is
//! exactly one persona shape across the service, the API, and `persona.json`. If
//! the two ever need to diverge, introduce an `InternalPersonaV1` here and map
//! at the API boundary.

pub use intent_base_types::PersonaV1 as Persona;
