//! pid-based liveness checks and a kill fallback for browsers that the current
//! service process no longer holds a `Child` handle for (e.g. after a restart).

use crate::error::ServiceError;

/// Whether a process with `pid` is currently alive.
pub fn is_pid_alive(pid: i64) -> bool {
    if pid <= 0 || pid > u32::MAX as i64 {
        return false;
    }
    pid_alive_impl(pid as u32)
}

/// Forcibly terminate a process by pid. Used only when no `Child` handle is
/// available; the registry path prefers a graceful CDP close.
pub fn kill_pid(pid: i64) -> Result<(), ServiceError> {
    if pid <= 0 || pid > u32::MAX as i64 {
        return Err(ServiceError::ProcessKillFailed(format!("invalid pid: {pid}")));
    }
    kill_pid_impl(pid as u32)
}

#[cfg(windows)]
fn pid_alive_impl(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};

    if pid == 0 {
        return false;
    }
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if (handle as usize) == 0 {
            return false;
        }
        CloseHandle(handle);
        true
    }
}

#[cfg(windows)]
fn kill_pid_impl(pid: u32) -> Result<(), ServiceError> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};

    unsafe {
        let handle = OpenProcess(PROCESS_TERMINATE, 0, pid);
        if (handle as usize) == 0 {
            // Already gone counts as success.
            return Ok(());
        }
        let ok = TerminateProcess(handle, 1);
        CloseHandle(handle);
        if ok == 0 {
            return Err(ServiceError::ProcessKillFailed(format!(
                "TerminateProcess failed for pid {pid}"
            )));
        }
    }
    Ok(())
}

#[cfg(not(windows))]
fn pid_alive_impl(_pid: u32) -> bool {
    // Conservative on non-Windows: stage 2 targets Windows.
    true
}

#[cfg(not(windows))]
fn kill_pid_impl(_pid: u32) -> Result<(), ServiceError> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn current_process_is_alive() {
        assert!(is_pid_alive(std::process::id() as i64));
    }

    #[test]
    fn implausible_pid_is_dead() {
        // u32::MAX is not a valid Windows process id.
        assert!(!is_pid_alive(u32::MAX as i64));
        assert!(!is_pid_alive(0));
        assert!(!is_pid_alive(-1));
    }
}
