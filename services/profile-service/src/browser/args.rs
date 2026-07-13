use intent_base_types::ProfileDetail;
use sha2::{Digest, Sha256};

use crate::error::ServiceError;
use crate::proxy::formatter::ChromiumProxyArgs;

/// Built Chromium command line plus a stable hash of it for diagnostics.
#[derive(Debug, Clone)]
pub struct LaunchArgs {
    pub args: Vec<String>,
    pub command_line_hash: String,
}

/// Lightweight, service-owned view of the persona fields that must be reflected
/// in the Chromium launch arguments (stage 6). Keeping this separate from the
/// full persona avoids leaking the persona model into the launch path and makes
/// it explicit that only screen geometry feeds the command line; every other
/// field rides the Browser -> Renderer persona Mojo channel.
#[derive(Debug, Clone)]
pub struct PersonaLaunchView {
    pub screen_width: u32,
    pub screen_height: u32,
    pub device_scale_factor: f32,
    pub taskbar_reserved_height: u32,
    pub primary_language: String,
}

fn effective_taskbar_height(taskbar_reserved_height: u32) -> u32 {
    if taskbar_reserved_height > 0 {
        taskbar_reserved_height
    } else {
        40
    }
}

fn compute_window_inner_size(
    screen_width: u32,
    screen_height: u32,
    taskbar_reserved_height: u32,
) -> (u32, u32) {
    let taskbar = effective_taskbar_height(taskbar_reserved_height);
    let avail_height = screen_height.saturating_sub(taskbar);
    let inner_width = screen_width.saturating_sub(WINDOW_INNER_WIDTH_INSET).max(800);
    let inner_height = avail_height.saturating_sub(WINDOW_INNER_HEIGHT_INSET).max(600);
    (inner_width.min(screen_width), inner_height.min(avail_height))
}

/// Default window geometry used when a Profile has no persona snapshot yet.
const DEFAULT_WINDOW_SIZE: &str = "--window-size=1280,800";

/// Horizontal inset from persona screen width for the initial window inner width.
const WINDOW_INNER_WIDTH_INSET: u32 = 16;
/// Vertical inset from persona avail height for the initial window inner height.
const WINDOW_INNER_HEIGHT_INSET: u32 = 8;

/// Service-owned switch that points the patched Chromium build at the Profile's
/// `persona.json` (stage 5 Browser -> Renderer persona Mojo channel). It is
/// service-owned so callers can never repoint a Profile at a foreign persona.
const INTENT_BASE_PERSONA_PATH_FLAG: &str = "--intent-base-persona-path";

/// Flag prefixes that callers (UI / SDK) may never supply via `extra_args`.
/// These are owned by the service because they control Profile isolation, the
/// CDP transport, the persona binding, and (stage 6) the persona-consistent
/// window geometry. `--headless` is blocked to keep launches visible and
/// consistent with the manual test plan, and the automation / blink-feature
/// flags are blocked so detection never sees an automation-controlled browser:
/// `navigator.webdriver` is forced to `false` at the Chromium source level when
/// a persona is present, so the result never depends on these flags.
const FORBIDDEN_PREFIXES: &[&str] = &[
    "--user-data-dir",
    "--profile-directory",
    "--remote-debugging-port",
    "--remote-debugging-pipe",
    "--enable-automation",
    "--headless",
    "--headless=new",
    "--headless=old",
    "--test-type",
    // Blink-feature toggles can flip AutomationControlled and other detectable
    // runtime features; the persona path owns these outcomes at the source
    // level, so callers may not inject them.
    "--enable-blink-features",
    "--disable-blink-features",
    // Stage 6: window geometry and device scale factor are derived from the
    // persona screen so screen.* and devicePixelRatio stay consistent. Callers
    // must not override them via extra_args.
    "--force-device-scale-factor",
    "--window-size",
    // F-012: primary locale is derived from persona languages so Intl and the
    // browser application locale match the persona chain.
    "--lang",
    // Proxy flags are owned by the Profile's proxy config (stage 3); callers
    // must not override them via extra_args or the Profile/proxy binding breaks.
    "--proxy-server",
    "--proxy-bypass-list",
    "--proxy-pac-url",
    "--no-proxy-server",
    // The persona path is bound to the Profile by the service (stage 5); callers
    // must not repoint it or the Profile/persona binding breaks.
    INTENT_BASE_PERSONA_PATH_FLAG,
];

/// Build the Chromium launch arguments for a Profile.
///
/// The service always controls `--user-data-dir`, `--profile-directory`, and
/// `--remote-debugging-port=0` (ephemeral port, read back from
/// `DevToolsActivePort`). When the Profile has a proxy, the service-owned
/// `--proxy-server` (and optional `--proxy-bypass-list`) are injected here.
/// When a `persona` view is supplied (stage 6), `--window-size` and
/// `--force-device-scale-factor` are derived from the persona screen so that
/// `screen.*` and `window.devicePixelRatio` stay consistent with the persona
/// the renderer reports. `extra_args` is appended after validation against the
/// forbidden list.
pub fn build_launch_args(
    profile: &ProfileDetail,
    persona: Option<&PersonaLaunchView>,
    proxy: Option<&ChromiumProxyArgs>,
    extra_args: &[String],
) -> Result<LaunchArgs, ServiceError> {
    let mut args = vec![
        format!("--user-data-dir={}", profile.user_data_path),
        "--profile-directory=Default".to_string(),
        "--remote-debugging-port=0".to_string(),
        "--no-first-run".to_string(),
        "--no-default-browser-check".to_string(),
        format!(
            "{INTENT_BASE_PERSONA_PATH_FLAG}={}",
            profile.persona_path
        ),
    ];

    match persona {
        Some(persona) => {
            let (inner_width, inner_height) = compute_window_inner_size(
                persona.screen_width,
                persona.screen_height,
                persona.taskbar_reserved_height,
            );
            args.push(format!(
                "--window-size={},{}",
                inner_width, inner_height
            ));
            args.push(format!(
                "--force-device-scale-factor={}",
                format_scale_factor(persona.device_scale_factor)
            ));
            if !persona.primary_language.is_empty() {
                args.push(format!("--lang={}", persona.primary_language));
            }
        }
        None => args.push(DEFAULT_WINDOW_SIZE.to_string()),
    }

    if let Some(proxy) = proxy {
        args.push(proxy.proxy_server_arg.clone());
        if let Some(bypass) = &proxy.proxy_bypass_arg {
            args.push(bypass.clone());
        }
    }

    for arg in extra_args {
        let trimmed = arg.trim();
        if trimmed.is_empty() {
            continue;
        }
        if is_forbidden(trimmed) {
            return Err(ServiceError::ProfileValidation {
                code: "BROWSER_ARG_FORBIDDEN",
                message: format!("argument is not allowed: {trimmed}"),
            });
        }
        args.push(trimmed.to_string());
    }

    let command_line_hash = hash_args(&args);
    Ok(LaunchArgs {
        args,
        command_line_hash,
    })
}

/// Whether `arg` matches a forbidden flag, either exactly or as `--flag=value`.
fn is_forbidden(arg: &str) -> bool {
    let name = arg.split('=').next().unwrap_or(arg);
    FORBIDDEN_PREFIXES.contains(&name)
}

/// Render the device scale factor for `--force-device-scale-factor` using a
/// stable, locale-independent decimal (e.g. `1`, `1.25`, `2`). Chromium parses
/// this with `base::StringToDouble`, so a plain `Display` of the `f32` is the
/// right format; this wrapper keeps the formatting in one place.
fn format_scale_factor(scale: f32) -> String {
    format!("{scale}")
}

fn hash_args(args: &[String]) -> String {
    let mut hasher = Sha256::new();
    for arg in args {
        hasher.update(arg.as_bytes());
        hasher.update([0u8]);
    }
    hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use intent_base_types::ProfileStatus;

    fn sample_profile() -> ProfileDetail {
        ProfileDetail {
            id: "profile_test".to_string(),
            name: "Test".to_string(),
            remark: String::new(),
            tags: vec![],
            seed: "seed".to_string(),
            fingerprint_schema_version: 1,
            user_data_path: "C:/data/profiles/profile_test/user_data".to_string(),
            persona_path: "C:/data/profiles/profile_test/persona.json".to_string(),
            report_dir: "C:/data/profiles/profile_test/reports".to_string(),
            log_dir: "C:/data/profiles/profile_test/logs".to_string(),
            status: ProfileStatus::Stopped,
            runtime: None,
            created_at: "2026-06-27T00:00:00Z".to_string(),
            updated_at: "2026-06-27T00:00:00Z".to_string(),
        }
    }

    fn sample_persona() -> PersonaLaunchView {
        PersonaLaunchView {
            screen_width: 1920,
            screen_height: 1080,
            device_scale_factor: 1.0,
            taskbar_reserved_height: 40,
            primary_language: "en-GB".to_string(),
        }
    }

    #[test]
    fn includes_isolation_flags() {
        let profile = sample_profile();
        let built = build_launch_args(&profile, None, None, &[]).unwrap();
        assert!(built
            .args
            .iter()
            .any(|a| a == "--user-data-dir=C:/data/profiles/profile_test/user_data"));
        assert!(built.args.iter().any(|a| a == "--remote-debugging-port=0"));
        assert_eq!(built.command_line_hash.len(), 64);
    }

    #[test]
    fn rejects_user_data_dir_override() {
        let profile = sample_profile();
        let err =
            build_launch_args(&profile, None, None, &["--user-data-dir=C:/evil".to_string()])
                .expect_err("must reject");
        assert_eq!(err.code(), "BROWSER_ARG_FORBIDDEN");
    }

    #[test]
    fn rejects_headless_and_debug_port() {
        let profile = sample_profile();
        assert!(build_launch_args(&profile, None, None, &["--headless".to_string()]).is_err());
        assert!(build_launch_args(
            &profile,
            None,
            None,
            &["--headless=new".to_string()]
        )
        .is_err());
        assert!(build_launch_args(
            &profile,
            None,
            None,
            &["--remote-debugging-port=9222".to_string()]
        )
        .is_err());
    }

    #[test]
    fn allows_benign_extra_arg() {
        let profile = sample_profile();
        let built = build_launch_args(
            &profile,
            None,
            None,
            &["--disable-gpu".to_string()],
        )
        .unwrap();
        assert!(built.args.iter().any(|a| a == "--disable-gpu"));
    }

    #[test]
    fn injects_proxy_args() {
        let profile = sample_profile();
        let proxy = ChromiumProxyArgs {
            proxy_server_arg: "--proxy-server=socks5://127.0.0.1:1080".to_string(),
            proxy_bypass_arg: Some("--proxy-bypass-list=<-loopback>".to_string()),
        };
        let built = build_launch_args(&profile, None, Some(&proxy), &[]).unwrap();
        assert!(built
            .args
            .iter()
            .any(|a| a == "--proxy-server=socks5://127.0.0.1:1080"));
        assert!(built
            .args
            .iter()
            .any(|a| a == "--proxy-bypass-list=<-loopback>"));
    }

    #[test]
    fn includes_intent_base_persona_path() {
        let profile = sample_profile();
        let built = build_launch_args(&profile, None, None, &[]).unwrap();
        assert!(built.args.iter().any(|a| {
            a == "--intent-base-persona-path=C:/data/profiles/profile_test/persona.json"
        }));
    }

    #[test]
    fn rejects_persona_path_override_via_extra_args() {
        let profile = sample_profile();
        assert!(build_launch_args(
            &profile,
            None,
            None,
            &["--intent-base-persona-path=C:/evil/persona.json".to_string()]
        )
        .is_err());
    }

    #[test]
    fn command_line_hash_changes_when_persona_path_changes() {
        let profile_a = sample_profile();
        let mut profile_b = sample_profile();
        profile_b.persona_path = "C:/data/profiles/other/persona.json".to_string();

        let hash_a = build_launch_args(&profile_a, None, None, &[])
            .unwrap()
            .command_line_hash;
        let hash_b = build_launch_args(&profile_b, None, None, &[])
            .unwrap()
            .command_line_hash;
        assert_ne!(hash_a, hash_b);
    }

    #[test]
    fn rejects_proxy_override_via_extra_args() {
        let profile = sample_profile();
        assert!(build_launch_args(
            &profile,
            None,
            None,
            &["--proxy-server=http://evil:8080".to_string()]
        )
        .is_err());
        assert!(
            build_launch_args(&profile, None, None, &["--no-proxy-server".to_string()]).is_err()
        );
    }

    #[test]
    fn defaults_window_size_without_persona() {
        let profile = sample_profile();
        let built = build_launch_args(&profile, None, None, &[]).unwrap();
        assert!(built.args.iter().any(|a| a == "--window-size=1280,800"));
        assert!(!built
            .args
            .iter()
            .any(|a| a.starts_with("--force-device-scale-factor")));
    }

    #[test]
    fn includes_persona_window_size_and_scale_factor() {
        let profile = sample_profile();
        let persona = sample_persona();
        let built = build_launch_args(&profile, Some(&persona), None, &[]).unwrap();
        assert!(built.args.iter().any(|a| a == "--window-size=1904,1032"));
        assert!(built
            .args
            .iter()
            .any(|a| a == "--force-device-scale-factor=1"));
        // The persona window-size replaces the default, never duplicates it.
        assert!(!built.args.iter().any(|a| a == "--window-size=1280,800"));
    }

    #[test]
    fn formats_fractional_scale_factor() {
        let profile = sample_profile();
        let persona = PersonaLaunchView {
            screen_width: 2560,
            screen_height: 1440,
            device_scale_factor: 1.25,
            taskbar_reserved_height: 40,
            primary_language: "en-GB".to_string(),
        };
        let built = build_launch_args(&profile, Some(&persona), None, &[]).unwrap();
        assert!(built
            .args
            .iter()
            .any(|a| a == "--force-device-scale-factor=1.25"));
    }

    #[test]
    fn rejects_window_size_override_via_extra_args() {
        let profile = sample_profile();
        let persona = sample_persona();
        assert!(build_launch_args(
            &profile,
            Some(&persona),
            None,
            &["--window-size=800,600".to_string()]
        )
        .is_err());
    }

    #[test]
    fn includes_persona_lang_switch() {
        let profile = sample_profile();
        let persona = sample_persona();
        let built = build_launch_args(&profile, Some(&persona), None, &[]).unwrap();
        assert!(built.args.iter().any(|a| a == "--lang=en-GB"));
    }

    #[test]
    fn rejects_lang_override_via_extra_args_with_persona() {
        let profile = sample_profile();
        let persona = sample_persona();
        assert!(build_launch_args(
            &profile,
            Some(&persona),
            None,
            &["--lang=zh-CN".to_string()]
        )
        .is_err());
    }

    #[test]
    fn rejects_force_device_scale_factor_override_via_extra_args() {
        let profile = sample_profile();
        let persona = sample_persona();
        assert!(build_launch_args(
            &profile,
            Some(&persona),
            None,
            &["--force-device-scale-factor=3".to_string()]
        )
        .is_err());
    }

    #[test]
    fn rejects_automation_blink_feature_override() {
        let profile = sample_profile();
        assert!(build_launch_args(
            &profile,
            None,
            None,
            &["--disable-blink-features=AutomationControlled".to_string()]
        )
        .is_err());
        assert!(build_launch_args(
            &profile,
            None,
            None,
            &["--enable-blink-features=AutomationControlled".to_string()]
        )
        .is_err());
        assert!(
            build_launch_args(&profile, None, None, &["--enable-automation".to_string()]).is_err()
        );
        assert!(build_launch_args(&profile, None, None, &["--test-type".to_string()]).is_err());
    }
}
