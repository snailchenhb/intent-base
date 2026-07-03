CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'stopped',
  user_data_path TEXT NOT NULL,
  persona_path TEXT NOT NULL,
  report_dir TEXT NOT NULL,
  log_dir TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profile_runtime (
  profile_id TEXT PRIMARY KEY,
  pid INTEGER,
  cdp_endpoint TEXT,
  started_at TEXT,
  stopped_at TEXT,
  last_error TEXT,
  FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);
