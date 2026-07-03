use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use intent_base_types::ProfileDetail;
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::process::Child;

use crate::error::ServiceError;

/// Per-launch browser log path: `.../logs/browser-<timestamp>.log`.
/// The timestamp is filename-safe (colons replaced) so it is valid on Windows.
pub fn browser_log_path(profile: &ProfileDetail, started_at: &str) -> PathBuf {
    let stamp = sanitize_timestamp(started_at);
    Path::new(&profile.log_dir).join(format!("browser-{stamp}.log"))
}

fn sanitize_timestamp(started_at: &str) -> String {
    started_at
        .chars()
        .map(|c| if c == ':' { '-' } else { c })
        .collect()
}

/// Create the log file and write a header describing this launch.
pub fn write_log_header(
    log_path: &Path,
    chromium_path: &Path,
    command_line_hash: &str,
    started_at: &str,
) -> Result<(), ServiceError> {
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .map_err(|err| ServiceError::FileSystem(format!("{}: {err}", log_path.display())))?;
    writeln!(file, "=== intent-base browser launch ===").ok();
    writeln!(file, "startedAt: {started_at}").ok();
    writeln!(file, "chromium: {}", chromium_path.display()).ok();
    writeln!(file, "commandLineHash: {command_line_hash}").ok();
    writeln!(file, "===================================").ok();
    Ok(())
}

/// Forward the child's stdout/stderr into the log file on background tasks.
/// Takes the pipes off the child, so it must be called after spawn and before
/// the child is moved into the registry. Tasks end when the pipes hit EOF
/// (i.e. when the browser exits).
pub fn spawn_log_forwarders(child: &mut Child, log_path: &Path) -> Result<(), ServiceError> {
    let file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .map_err(|err| ServiceError::FileSystem(format!("{}: {err}", log_path.display())))?;
    let file = Arc::new(Mutex::new(file));

    if let Some(stdout) = child.stdout.take() {
        tokio::spawn(forward(stdout, file.clone(), "out"));
    }
    if let Some(stderr) = child.stderr.take() {
        tokio::spawn(forward(stderr, file.clone(), "err"));
    }
    Ok(())
}

async fn forward<R>(reader: R, file: Arc<Mutex<File>>, tag: &'static str)
where
    R: AsyncRead + Unpin + Send + 'static,
{
    let mut lines = BufReader::new(reader).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        if let Ok(mut file) = file.lock() {
            let _ = writeln!(file, "[{tag}] {line}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timestamp_is_filename_safe() {
        let stamp = sanitize_timestamp("2026-06-27T01:02:03Z");
        assert!(!stamp.contains(':'));
        assert_eq!(stamp, "2026-06-27T01-02-03Z");
    }
}
