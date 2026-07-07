//! `persona.json` read/write.
//!
//! Writes are atomic (write to `persona.json.tmp`, fsync, rename) so a crash
//! mid-write never leaves a half-written persona. The file itself is
//! pretty-printed for easy inspection; the returned hash is always computed from
//! the canonical compact form.

use std::fs::{self, File};
use std::io::Write;
use std::path::Path;

use intent_base_types::PersonaV1;

use crate::error::ServiceError;
use crate::persona::hash::persona_hash;
use crate::persona::migrate::parse_persona_json;

/// Write `persona` to `path` atomically and return its canonical `persona_hash`.
pub fn write_persona_snapshot(path: &Path, persona: &PersonaV1) -> Result<String, ServiceError> {
    let hash = persona_hash(persona)?;

    let pretty = serde_json::to_vec_pretty(persona)
        .map_err(|err| ServiceError::PersonaWriteFailed(format!("encode: {err}")))?;

    let tmp = tmp_path(path);
    {
        let mut file = File::create(&tmp).map_err(|err| {
            ServiceError::PersonaWriteFailed(format!("{}: {err}", tmp.display()))
        })?;
        file.write_all(&pretty).map_err(|err| {
            ServiceError::PersonaWriteFailed(format!("{}: {err}", tmp.display()))
        })?;
        // Best-effort durability; not all platforms/filesystems honor it.
        let _ = file.sync_all();
    }

    fs::rename(&tmp, path).map_err(|err| {
        let _ = fs::remove_file(&tmp);
        ServiceError::PersonaWriteFailed(format!("{}: {err}", path.display()))
    })?;

    Ok(hash)
}

/// Read and parse `persona.json`. Legacy files missing newer v1 fields (e.g.
/// `fontsSeed`, WebGL identity) are filled deterministically from the seed.
pub fn read_persona_snapshot(path: &Path) -> Result<PersonaV1, ServiceError> {
    let bytes = fs::read(path)
        .map_err(|err| ServiceError::PersonaReadFailed(format!("{}: {err}", path.display())))?;
    parse_persona_json(&bytes)
        .map_err(|err| ServiceError::PersonaReadFailed(format!("{}: {err}", path.display())))
}

fn tmp_path(path: &Path) -> std::path::PathBuf {
    let mut name = path.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    name.push(".tmp");
    path.with_file_name(name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::persona::generator::{PersonaGenerator, PersonaHints};

    #[test]
    fn write_then_read_roundtrips() {
        let dir = std::env::temp_dir().join(format!("ib-persona-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("persona.json");

        let persona = PersonaGenerator::generate("seed-rt", &PersonaHints::default()).unwrap();
        let hash = write_persona_snapshot(&path, &persona).unwrap();
        assert_eq!(hash.len(), 64);

        let back = read_persona_snapshot(&path).unwrap();
        assert_eq!(persona, back);
        assert_eq!(persona_hash(&back).unwrap(), hash);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn pretty_print_does_not_change_hash() {
        let persona = PersonaGenerator::generate("seed-pp", &PersonaHints::default()).unwrap();
        let compact_hash = persona_hash(&persona).unwrap();

        let dir = std::env::temp_dir().join(format!("ib-persona-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("persona.json");
        let written_hash = write_persona_snapshot(&path, &persona).unwrap();

        assert_eq!(compact_hash, written_hash);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
