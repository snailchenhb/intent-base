-- Stage 4: persona snapshots now hold fully generated personas. The table shape
-- from stage 1 already carries every column we need (schema_version, seed,
-- persona_path, persona_hash, summary_json), so this migration only adds an
-- index to speed up hash lookups and history reads.

CREATE INDEX IF NOT EXISTS idx_persona_snapshots_hash
  ON persona_snapshots(persona_hash);

CREATE INDEX IF NOT EXISTS idx_persona_snapshots_profile_created
  ON persona_snapshots(profile_id, created_at);
