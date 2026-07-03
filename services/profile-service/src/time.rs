use chrono::SecondsFormat;

/// Current UTC time as an RFC 3339 string with second precision and a `Z`
/// suffix, e.g. `2026-06-27T00:00:00Z`. Used for all `created_at` / `updated_at`
/// columns so timestamps sort lexicographically.
pub fn now_rfc3339() -> String {
    chrono::Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true)
}
