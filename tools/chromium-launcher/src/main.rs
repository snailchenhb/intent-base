//! Portable Chromium entry point. Users run `chrome.exe`; this stub ensures
//! App Container sandbox ACLs exist on the install directory (normally done by
//! setup.exe), then execs the real browser binary `chrome-bin.exe`.

use std::env;
use std::fs;
use std::path::Path;
use std::process::{self, Command, Stdio};

const MARKER: &str = ".intent-runtime-acl";
const BROWSER_EXE: &str = "chrome-bin.exe";

/// SIDs granted by official Chrome setup (`ConfigureAppContainerSandbox`) plus
/// ALL APPLICATION PACKAGES for portable zip deployments.
const ACL_SIDS: &[&str] = &[
    "S-1-15-2-2",
    "S-1-15-3-1024-3424233489-972189580-2057154623-747635277-1604371224-316187997-3786583170-1043257646",
    "S-1-15-3-1024-2302894289-466761758-1166120688-1039016420-2430351297-4240214049-4028510897-3317428798",
];

fn main() {
    let code = run();
    process::exit(code);
}

fn run() -> i32 {
    let exe = match env::current_exe() {
        Ok(path) => path,
        Err(err) => {
            eprintln!("intent-chromium-launcher: cannot resolve executable path: {err}");
            return 1;
        }
    };

    let install_dir = match exe.parent() {
        Some(dir) => dir.to_path_buf(),
        None => {
            eprintln!("intent-chromium-launcher: executable has no parent directory");
            return 1;
        }
    };

    let browser = install_dir.join(BROWSER_EXE);
    if !browser.is_file() {
        eprintln!(
            "intent-chromium-launcher: missing {} next to {}",
            BROWSER_EXE,
            exe.display()
        );
        return 1;
    }

    if let Err(err) = ensure_runtime_permissions(&install_dir) {
        eprintln!("intent-chromium-launcher: failed to configure directory ACLs: {err}");
        return 1;
    }

    let mut cmd = Command::new(&browser);
    cmd.args(env::args().skip(1));
    cmd.current_dir(&install_dir);
    cmd.stdin(Stdio::inherit());
    cmd.stdout(Stdio::inherit());
    cmd.stderr(Stdio::inherit());

    match cmd.status() {
        Ok(status) => status.code().unwrap_or(1),
        Err(err) => {
            eprintln!(
                "intent-chromium-launcher: failed to start {}: {err}",
                browser.display()
            );
            1
        }
    }
}

fn ensure_runtime_permissions(install_dir: &Path) -> Result<(), String> {
    if acl_marker_matches_machine(install_dir) {
        return Ok(());
    }

    #[cfg(not(windows))]
    {
        let _ = install_dir;
        return Ok(());
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        let dir = install_dir.to_string_lossy();
        let mut ok = true;

        for sid in ACL_SIDS {
            let grant = format!("*{sid}:(OI)(CI)(RX)");
            let status = Command::new("icacls")
                .arg(&*dir)
                .args(["/grant", &grant, "/T", "/C", "/Q"])
                .creation_flags(CREATE_NO_WINDOW)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .map_err(|err| format!("icacls spawn failed: {err}"))?;

            if !status.success() {
                ok = false;
            }
        }

        if !ok {
            return Err("icacls returned a non-zero exit code".into());
        }

        write_acl_marker(install_dir)?;
        Ok(())
    }
}

fn acl_marker_matches_machine(install_dir: &Path) -> bool {
    let marker = install_dir.join(MARKER);
    let Ok(content) = fs::read_to_string(&marker) else {
        return false;
    };
    content.trim() == machine_marker()
}

fn write_acl_marker(install_dir: &Path) -> Result<(), String> {
    fs::write(install_dir.join(MARKER), machine_marker())
        .map_err(|err| format!("write marker file: {err}"))
}

fn machine_marker() -> String {
    env::var("COMPUTERNAME").unwrap_or_else(|_| "unknown".into())
}
