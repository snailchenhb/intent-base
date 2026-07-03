-- Stage 1: extend the profile schema with metadata, proxy configs, persona
-- snapshots, detection report index, and supporting indexes.

ALTER TABLE profiles ADD COLUMN remark TEXT NOT NULL DEFAULT '';
ALTER TABLE profiles ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE profiles ADD COLUMN seed TEXT NOT NULL DEFAULT '';
ALTER TABLE profiles ADD COLUMN fingerprint_schema_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE profiles ADD COLUMN persona_hash TEXT;
ALTER TABLE profiles ADD COLUMN last_launched_at TEXT;

CREATE TABLE IF NOT EXISTS proxy_configs (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL UNIQUE,
  proxy_type TEXT NOT NULL,
  host TEXT NOT NULL,
  port INTEGER NOT NULL,
  username TEXT,
  password_ref TEXT,
  bypass_list_json TEXT NOT NULL DEFAULT '[]',
  last_check_status TEXT,
  last_check_error TEXT,
  exit_ip TEXT,
  geo_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS persona_snapshots (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  seed TEXT NOT NULL,
  persona_path TEXT NOT NULL,
  persona_hash TEXT NOT NULL,
  summary_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS detection_reports (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  site TEXT NOT NULL,
  result_path TEXT NOT NULL,
  screenshot_path TEXT,
  summary_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_profiles_status ON profiles(status);
CREATE INDEX IF NOT EXISTS idx_profiles_updated_at ON profiles(updated_at);
CREATE INDEX IF NOT EXISTS idx_persona_snapshots_profile_id ON persona_snapshots(profile_id);
CREATE INDEX IF NOT EXISTS idx_detection_reports_profile_id ON detection_reports(profile_id);
