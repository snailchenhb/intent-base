-- Stage 2: extend profile_runtime with browser process launch details so the
-- service can recover running state after a restart and surface launch
-- diagnostics. profiles.status remains the authoritative lifecycle field.

ALTER TABLE profile_runtime ADD COLUMN browser_exe_path TEXT;
ALTER TABLE profile_runtime ADD COLUMN command_line_hash TEXT;
ALTER TABLE profile_runtime ADD COLUMN devtools_port INTEGER;
ALTER TABLE profile_runtime ADD COLUMN browser_log_path TEXT;
ALTER TABLE profile_runtime ADD COLUMN exit_code INTEGER;
ALTER TABLE profile_runtime ADD COLUMN last_heartbeat_at TEXT;

CREATE INDEX IF NOT EXISTS idx_profile_runtime_pid ON profile_runtime(pid);
CREATE INDEX IF NOT EXISTS idx_profile_runtime_started_at ON profile_runtime(started_at);
