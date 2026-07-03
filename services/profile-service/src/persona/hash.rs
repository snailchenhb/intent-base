//! Canonical persona hashing.
//!
//! The hash input is compact JSON (no whitespace) with fields in struct
//! declaration order, which `serde_json` produces deterministically. This makes
//! the hash independent of how `persona.json` is pretty-printed on disk.

use intent_base_types::PersonaV1;
use sha2::{Digest, Sha256};

use crate::error::ServiceError;

/// Canonical (compact, stable-order) JSON bytes for `persona`. Used only as hash
/// input; the on-disk file may be pretty-printed independently.
pub fn canonical_persona_bytes(persona: &PersonaV1) -> Result<Vec<u8>, ServiceError> {
    serde_json::to_vec(persona)
        .map_err(|err| ServiceError::PersonaGenerationFailed(format!("canonical encode: {err}")))
}

/// Stable 64-hex-character SHA-256 of the canonical persona JSON.
pub fn persona_hash(persona: &PersonaV1) -> Result<String, ServiceError> {
    let bytes = canonical_persona_bytes(persona)?;
    let digest = Sha256::digest(&bytes);
    Ok(hex_encode(&digest))
}

/// Lowercase hex encoding of an arbitrary byte slice.
pub fn hex_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}
