use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use intent_base_types::{
    LaunchProfileRequest, LaunchProfileResponse, PersonaSummary, ProfileDetail, ProfileStatus,
    ProfileStatusResponse, ProxyCheckStatus, StopProfileResponse,
};
use sqlx::SqlitePool;
use tokio::process::{Child, Command};
use tokio::time::{sleep, timeout, Instant};

use crate::browser::args::{build_launch_args, PersonaLaunchView};
use crate::browser::cdp;
use crate::browser::devtools_port::{self, DevToolsEndpoint};
use crate::browser::logs;
use crate::browser::registry::{BrowserProcessHandle, BrowserProcessRegistry};
use crate::browser::status::{is_pid_alive, kill_pid};
use crate::config::Config;
use crate::crypto::secret_store::SharedSecretStore;
use crate::error::ServiceError;
use crate::fs::profile_lock::{clear_stale_lock, try_acquire_profile_lock};
use crate::persona::generator::PersonaHints;
use crate::persona::hash::persona_hash;
use crate::persona::schema::PERSONA_SCHEMA_VERSION;
use crate::persona::{self, validator, writer};
use crate::proxy::formatter::{to_chromium_proxy_args, ChromiumProxyArgs};
use crate::storage::persona_snapshots::PersonaSnapshotRepository;
use crate::storage::profiles::ProfileRepository;
use crate::storage::proxy_configs::ProxyConfigRepository;
use crate::storage::runtime::{RunningRuntimeRecord, RuntimeRepository};
use crate::time::now_rfc3339;

const POLL_INTERVAL: Duration = Duration::from_millis(100);

/// Resolve `path` to an absolute path against the process working directory,
/// dropping any `.` components. Absolute inputs are returned unchanged. Used to
/// pin launch paths (e.g. `--user-data-dir`) so Chromium and the service agree
/// on where `DevToolsActivePort` is written.
fn absolute_path(path: &Path) -> PathBuf {
    if path.is_absolute() {
        return path.to_path_buf();
    }
    let mut out = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    for component in path.components() {
        if !matches!(component, std::path::Component::CurDir) {
            out.push(component);
        }
    }
    out
}

/// Orchestrates the browser lifecycle: launch, stop, and status reconciliation.
/// Holds no per-request state; repositories are created per call from the pool.
#[derive(Clone)]
pub struct BrowserProcessManager {
    config: Arc<Config>,
    db: SqlitePool,
    registry: BrowserProcessRegistry,
    secret_store: SharedSecretStore,
}

impl BrowserProcessManager {
    pub fn new(
        config: Arc<Config>,
        db: SqlitePool,
        registry: BrowserProcessRegistry,
        secret_store: SharedSecretStore,
    ) -> Self {
        Self {
            config,
            db,
            registry,
            secret_store,
        }
    }

    /// Launch Chromium for a Profile and return its CDP endpoint.
    pub async fn launch_profile(
        &self,
        profile_id: &str,
        request: LaunchProfileRequest,
    ) -> Result<LaunchProfileResponse, ServiceError> {
        let profiles = ProfileRepository::new(self.db.clone());
        let runtime = RuntimeRepository::new(self.db.clone());

        let mut profile = profiles
            .get(profile_id)
            .await?
            .ok_or_else(|| ServiceError::ProfileNotFound(profile_id.to_string()))?;

        // Reject duplicate launches: either the DB shows a live lifecycle state
        // or we already hold a child handle.
        let current = runtime.get_status(profile_id).await?;
        if self.registry.contains(profile_id) || current.status.is_active() {
            return Err(ServiceError::ProfileAlreadyRunning(profile_id.to_string()));
        }

        // Validate the browser binary before mutating any state, so a missing
        // executable leaves the Profile cleanly `stopped`.
        let chromium = self.config.chromium_exe_path.clone();
        if !chromium.is_file() {
            return Err(ServiceError::ChromiumNotFound(
                chromium.display().to_string(),
            ));
        }

        // Proxy gate. Runs before any state mutation so a check failure leaves
        // the Profile cleanly `stopped` with the failure recorded on its proxy
        // config (surfaced via the proxy detail endpoint).
        let skip_proxy_check = request.skip_proxy_check.unwrap_or(false);
        let chromium_proxy = self.proxy_gate(profile_id, skip_proxy_check).await?;

        // Persona gate. Ensure a complete, schema-current persona exists before
        // we take the lock. A missing / placeholder / tampered persona is
        // regenerated deterministically from the seed; an unsupported future
        // schema version aborts the launch.
        let persona = self.ensure_persona_snapshot(&profile).await?;
        let should_block = request.block_on_geo_mismatch.unwrap_or(false)
            || std::env::var("INTENT_BASE_BLOCK_LAUNCH_ON_GEO_MISMATCH")
                .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
                .unwrap_or(false);
        let acknowledged = request.acknowledge_geo_warnings.unwrap_or(false);
        if should_block
            && !acknowledged
            && persona::consistency::persona_warnings_have_timezone_mismatch(&persona.warnings)
        {
            return Err(ServiceError::GeoTimezoneMismatch {
                warnings: persona.warnings.clone(),
            });
        }
        tracing::info!(
            profile = %profile_id,
            persona_hash = %persona.persona_hash,
            warnings = persona.warnings.len(),
            "persona ready for launch"
        );

        // Pin the user-data dir (and persona path) to absolute paths before
        // launch. Chromium does NOT resolve a relative `--user-data-dir` against
        // the process working directory the way it resolves the executable and
        // `--intent-base-persona-path`; a relative value makes Chromium write
        // `DevToolsActivePort` somewhere the poller never inspects, so
        // `await_endpoint` times out (CDP_ENDPOINT_TIMEOUT) even though the
        // browser came up fine. Absolute paths keep the launch arg and the
        // poll path in agreement regardless of how the paths are stored.
        profile.user_data_path = absolute_path(Path::new(&profile.user_data_path))
            .to_string_lossy()
            .into_owned();
        profile.persona_path = absolute_path(Path::new(&profile.persona_path))
            .to_string_lossy()
            .into_owned();

        // Acquire the Profile lock before flipping to `starting`. The guard is
        // held for the browser's lifetime via the registry; on any failure
        // below it drops here and releases the lock.
        let lock_guard = try_acquire_profile_lock(&self.config, profile_id)?;
        runtime.mark_starting(profile_id).await?;

        let extra = request.extra_args.unwrap_or_default();
        // Stage 6: feed the persona screen into the launch args so the window
        // geometry and device scale factor match the screen.* / devicePixelRatio
        // the renderer reports for this persona.
        let persona_launch = PersonaLaunchView {
            screen_width: persona.screen.width,
            screen_height: persona.screen.height,
            device_scale_factor: persona.screen.device_scale_factor,
            taskbar_reserved_height: persona.screen.taskbar_reserved_height,
            primary_language: persona.locale.clone(),
        };
        let launch = match build_launch_args(
            &profile,
            Some(&persona_launch),
            chromium_proxy.as_ref(),
            &extra,
        ) {
            Ok(launch) => launch,
            Err(err) => {
                runtime.mark_failed(profile_id, &err.to_string()).await.ok();
                return Err(err);
            }
        };

        let user_data = PathBuf::from(&profile.user_data_path);
        let started_at = now_rfc3339();
        let log_path = logs::browser_log_path(&profile, &started_at);
        logs::write_log_header(&log_path, &chromium, &launch.command_line_hash, &started_at).ok();

        // Discard any DevToolsActivePort from a previous run so we never read a
        // stale port.
        devtools_port::remove_stale_port_file(&user_data);

        let mut cmd = Command::new(&chromium);
        cmd.args(&launch.args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        // Child processes inherit ICU data via FD on Windows; cwd must be the
        // Chromium install dir (same as chromium-launcher) or fresh profiles
        // hit icu_util.cc FATAL ("Invalid file descriptor to ICU data").
        if let Some(dir) = chromium.parent() {
            cmd.current_dir(dir);
        }

        let mut child = match cmd.spawn()
        {
            Ok(child) => child,
            Err(err) => {
                let err = ServiceError::ChromiumLaunchFailed(err.to_string());
                runtime.mark_failed(profile_id, &err.to_string()).await.ok();
                return Err(err);
            }
        };

        let pid = match child.id() {
            Some(pid) => pid as i64,
            None => {
                let _ = child.kill().await;
                let err = ServiceError::ChromiumLaunchFailed("process has no pid".to_string());
                runtime.mark_failed(profile_id, &err.to_string()).await.ok();
                return Err(err);
            }
        };

        logs::spawn_log_forwarders(&mut child, &log_path).ok();

        let endpoint = match self.await_endpoint(&mut child, &user_data).await {
            Ok(endpoint) => endpoint,
            Err(err) => {
                let _ = child.kill().await;
                runtime.mark_failed(profile_id, &err.to_string()).await.ok();
                return Err(err);
            }
        };

        let record = RunningRuntimeRecord {
            profile_id: profile_id.to_string(),
            pid,
            cdp_endpoint: endpoint.browser_ws_endpoint.clone(),
            devtools_port: endpoint.port,
            browser_exe_path: chromium.display().to_string(),
            command_line_hash: launch.command_line_hash,
            browser_log_path: log_path.display().to_string(),
            started_at,
        };
        if let Err(err) = runtime.mark_running(record).await {
            let _ = child.kill().await;
            runtime.mark_failed(profile_id, &err.to_string()).await.ok();
            return Err(err);
        }

        let response = LaunchProfileResponse {
            profile_id: profile_id.to_string(),
            status: ProfileStatus::Running,
            pid,
            cdp_endpoint: endpoint.browser_ws_endpoint.clone(),
            devtools_port: endpoint.port,
            user_data_path: profile.user_data_path.clone(),
            browser_log_path: log_path.display().to_string(),
            warnings: persona.warnings.clone(),
            persona_summary: Some(persona),
        };

        self.registry.insert(BrowserProcessHandle {
            profile_id: profile_id.to_string(),
            pid,
            child,
            lock_guard,
            cdp_endpoint: endpoint.browser_ws_endpoint,
            browser_log_path: log_path,
        });

        Ok(response)
    }

    /// Resolve the Profile's proxy config and, unless skipped, verify
    /// connectivity before launch. Returns the Chromium proxy flags to inject,
    /// or `None` when the Profile has no proxy.
    ///
    /// A failed check returns `ProxyCheckFailed` without mutating lifecycle
    /// state, so the Profile stays `stopped`; the failure is persisted on the
    /// proxy config for the UI.
    async fn proxy_gate(
        &self,
        profile_id: &str,
        skip_proxy_check: bool,
    ) -> Result<Option<ChromiumProxyArgs>, ServiceError> {
        let proxies = ProxyConfigRepository::new(self.db.clone());
        let Some(resolved) = proxies
            .resolve_proxy_config(profile_id, self.secret_store.as_ref())
            .await?
        else {
            tracing::info!(profile = %profile_id, proxy = "none", "launching without proxy");
            return Ok(None);
        };

        if skip_proxy_check {
            tracing::warn!(
                profile = %profile_id,
                "skip_proxy_check=true; launching without verifying proxy connectivity"
            );
        } else {
            let result = self.config.proxy_checker().check(&resolved).await;
            proxies.save_check_result(profile_id, &result).await.ok();
            if result.status != ProxyCheckStatus::Success {
                let detail = result
                    .error_code
                    .map(|c| c.as_db().to_string())
                    .unwrap_or_else(|| "UNKNOWN".to_string());
                tracing::warn!(
                    profile = %profile_id,
                    error_code = %detail,
                    "proxy check failed; aborting launch"
                );
                return Err(ServiceError::ProxyCheckFailed {
                    message: format!("proxy check failed: {detail}"),
                });
            }
        }

        let args = to_chromium_proxy_args(&resolved)?;
        Ok(Some(args))
    }

    /// Ensure the Profile has a complete, schema-current `persona.json` before
    /// launch.
    ///
    /// A valid v1 persona on disk is the source of truth and is never rewritten
    /// here: this keeps the persona stable across launches even after the proxy
    /// (and its geo) changes. A missing file, a stage 1 placeholder, or an
    /// otherwise invalid persona is regenerated from the seed. A genuinely
    /// unsupported (future) schema version aborts the launch.
    ///
    /// Proxy geo only feeds consistency warnings; it never rewrites the persona.
    async fn ensure_persona_snapshot(
        &self,
        profile: &ProfileDetail,
    ) -> Result<PersonaSummary, ServiceError> {
        let persona_path = Path::new(&profile.persona_path);

        // Reject an unsupported future schema version explicitly instead of
        // silently downgrading it to v1.
        if let Ok(bytes) = std::fs::read(persona_path) {
            if let Ok(value) = serde_json::from_slice::<serde_json::Value>(&bytes) {
                let is_placeholder =
                    value.get("status").and_then(|v| v.as_str()) == Some("placeholder");
                if let Some(version) = value.get("schemaVersion").and_then(|v| v.as_i64()) {
                    if version != PERSONA_SCHEMA_VERSION && !is_placeholder {
                        return Err(ServiceError::PersonaSchemaUnsupported(format!(
                            "persona schema version {version} is not supported"
                        )));
                    }
                }
            }
        }

        let hints = self.persona_hints(&profile.id).await?;

        // Heal a missing / placeholder / invalid persona by regenerating it.
        if validator::needs_regeneration(persona_path, PERSONA_SCHEMA_VERSION) {
            tracing::info!(
                profile = %profile.id,
                "persona.json missing or stale; regenerating from seed"
            );
            let generated = persona::generate_and_write(&profile.seed, persona_path, &hints)?;

            let snapshots = PersonaSnapshotRepository::new(self.db.clone());
            snapshots
                .create_snapshot(generated.to_snapshot_record(&profile.id, persona_path))
                .await?;
            let profiles = ProfileRepository::new(self.db.clone());
            profiles
                .update_persona_hash(&profile.id, &generated.persona_hash, &now_rfc3339())
                .await?;
            return Ok(generated.summary);
        }

        // Trust the existing persona; only cross-check it against the proxy geo.
        let persona = writer::read_persona_snapshot(persona_path)?;
        let hash = persona_hash(&persona)?;
        let mut warnings =
            persona::consistency::check_proxy_geo_consistency(&persona, hints.proxy_geo.as_ref());
        warnings.extend(persona::consistency::check_chromium_version_consistency(
            &persona,
            &self.config.chromium_exe_path,
        ));
        for warning in &warnings {
            tracing::warn!(
                profile = %profile.id,
                code = %warning.code,
                message = %warning.message,
                "persona consistency warning"
            );
        }
        Ok(persona::build_summary(&persona, &hash, &warnings))
    }

    /// Build persona generation hints from the latest proxy check geo, if any.
    async fn persona_hints(&self, profile_id: &str) -> Result<PersonaHints, ServiceError> {
        let proxies = ProxyConfigRepository::new(self.db.clone());
        let proxy_geo = proxies
            .latest_check_result(profile_id)
            .await?
            .and_then(|result| result.geo);
        Ok(PersonaHints { proxy_geo })
    }

    /// Stop a Profile's browser: CDP `Browser.close` first, kill as a fallback.
    pub async fn stop_profile(
        &self,
        profile_id: &str,
    ) -> Result<StopProfileResponse, ServiceError> {
        let profiles = ProfileRepository::new(self.db.clone());
        let runtime = RuntimeRepository::new(self.db.clone());

        profiles
            .get(profile_id)
            .await?
            .ok_or_else(|| ServiceError::ProfileNotFound(profile_id.to_string()))?;

        let current = runtime.get_status(profile_id).await?;

        // Idempotent: nothing to stop.
        if matches!(current.status, ProfileStatus::Stopped) && !self.registry.contains(profile_id) {
            return Ok(StopProfileResponse {
                profile_id: profile_id.to_string(),
                status: ProfileStatus::Stopped,
                exit_code: None,
            });
        }

        runtime.mark_stopping(profile_id).await?;

        let exit_code = if let Some(mut handle) = self.registry.remove(profile_id) {
            // Dropping `handle` at the end of this block releases the lock.
            self.stop_with_handle(&mut handle).await
        } else {
            // No live handle (e.g. after a service restart): recover via pid.
            if let Some(pid) = current.pid {
                if is_pid_alive(pid) {
                    if let Err(err) = kill_pid(pid) {
                        tracing::warn!(profile = %profile_id, error = %err, "kill by pid failed");
                    }
                }
            }
            let _ = clear_stale_lock(&self.config, profile_id);
            None
        };

        runtime.mark_stopped(profile_id, exit_code).await?;

        Ok(StopProfileResponse {
            profile_id: profile_id.to_string(),
            status: ProfileStatus::Stopped,
            exit_code,
        })
    }

    /// Current lifecycle status, reconciling stale `running` rows whose process
    /// has vanished (typically after a service restart).
    pub async fn status(&self, profile_id: &str) -> Result<ProfileStatusResponse, ServiceError> {
        let profiles = ProfileRepository::new(self.db.clone());
        let runtime = RuntimeRepository::new(self.db.clone());

        profiles
            .get(profile_id)
            .await?
            .ok_or_else(|| ServiceError::ProfileNotFound(profile_id.to_string()))?;

        let mut snapshot = runtime.get_status(profile_id).await?;

        if matches!(snapshot.status, ProfileStatus::Running) {
            let alive = self.registry.contains(profile_id)
                || snapshot.pid.map(is_pid_alive).unwrap_or(false);
            if !alive {
                let message = format!(
                    "browser process not found after service restart (pid {:?})",
                    snapshot.pid
                );
                runtime.mark_failed(profile_id, &message).await?;
                snapshot = runtime.get_status(profile_id).await?;
            }
        }

        Ok(snapshot)
    }

    /// Stop a browser we still own a `Child` for. Returns its exit code when
    /// known.
    async fn stop_with_handle(&self, handle: &mut BrowserProcessHandle) -> Option<i32> {
        let stop_timeout = self.config.browser_stop_timeout();

        if let Err(err) = cdp::browser_close(&handle.cdp_endpoint, stop_timeout).await {
            tracing::warn!(
                profile = %handle.profile_id,
                error = %err,
                "CDP Browser.close failed; falling back to kill"
            );
        } else {
            match timeout(stop_timeout, handle.child.wait()).await {
                Ok(Ok(status)) => return status.code(),
                Ok(Err(err)) => {
                    tracing::warn!(profile = %handle.profile_id, error = %err, "wait failed");
                }
                Err(_) => {
                    tracing::warn!(profile = %handle.profile_id, "graceful stop timed out; killing");
                }
            }
        }

        let _ = handle.child.start_kill();
        handle.child.wait().await.ok().and_then(|s| s.code())
    }

    /// Poll for the CDP endpoint while watching for an early process exit.
    async fn await_endpoint(
        &self,
        child: &mut Child,
        user_data: &Path,
    ) -> Result<DevToolsEndpoint, ServiceError> {
        let deadline = Instant::now() + self.config.browser_launch_timeout();
        loop {
            if let Some(status) = child
                .try_wait()
                .map_err(|err| ServiceError::ChromiumLaunchFailed(err.to_string()))?
            {
                return Err(ServiceError::ChromiumExitedEarly(format!(
                    "exit code {:?}",
                    status.code()
                )));
            }

            if let Some(endpoint) = devtools_port::try_read_endpoint(user_data)? {
                return Ok(endpoint);
            }

            if Instant::now() >= deadline {
                return Err(ServiceError::CdpEndpointTimeout(
                    user_data.display().to_string(),
                ));
            }

            sleep(POLL_INTERVAL).await;
        }
    }
}
