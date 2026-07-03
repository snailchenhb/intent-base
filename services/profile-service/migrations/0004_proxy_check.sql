-- Stage 3: proxy connectivity checks. Persist the most recent check summary on
-- proxy_configs for fast list rendering, plus a full history table for triage.
-- proxy_configs already carries last_check_status, last_check_error, exit_ip and
-- geo_json from migration 0002; stage 3 adds the timing columns.

ALTER TABLE proxy_configs ADD COLUMN last_check_at TEXT;
ALTER TABLE proxy_configs ADD COLUMN last_check_latency_ms INTEGER;

CREATE TABLE IF NOT EXISTS proxy_check_results (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  proxy_config_id TEXT,
  status TEXT NOT NULL,
  error_code TEXT,
  error_message TEXT,
  exit_ip TEXT,
  geo_json TEXT,
  latency_ms INTEGER,
  checked_at TEXT NOT NULL,
  FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY(proxy_config_id) REFERENCES proxy_configs(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_proxy_check_results_profile_id
  ON proxy_check_results(profile_id);

CREATE INDEX IF NOT EXISTS idx_proxy_check_results_checked_at
  ON proxy_check_results(checked_at);
