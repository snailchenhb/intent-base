use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use intent_base_types::ApiErrorBody;
use thiserror::Error;

/// Service-internal error type. Each variant maps to a stable API error code
/// and an HTTP status.
#[derive(Debug, Error)]
#[allow(dead_code)]
pub enum ServiceError {
    #[error("invalid configuration: {0}")]
    ConfigInvalid(String),

    #[error("failed to initialize data directory: {0}")]
    DataDirInit(String),

    #[error("failed to connect to database: {0}")]
    DatabaseConnect(String),

    #[error("failed to run database migrations: {0}")]
    DatabaseMigration(String),

    #[error("database error: {0}")]
    Database(String),

    #[error("profile not found: {0}")]
    ProfileNotFound(String),

    #[error("profile already exists: {0}")]
    ProfileAlreadyExists(String),

    #[error("profile is running: {0}")]
    ProfileRunning(String),

    #[error("profile is already running: {0}")]
    ProfileAlreadyRunning(String),

    #[error("profile is not running: {0}")]
    ProfileNotRunning(String),

    #[error("profile is locked: {0}")]
    ProfileLocked(String),

    #[error("chromium executable not found: {0}")]
    ChromiumNotFound(String),

    #[error("failed to launch chromium: {0}")]
    ChromiumLaunchFailed(String),

    #[error("chromium exited before becoming ready: {0}")]
    ChromiumExitedEarly(String),

    #[error("timed out waiting for the CDP endpoint: {0}")]
    CdpEndpointTimeout(String),

    #[error("invalid DevToolsActivePort contents: {0}")]
    CdpEndpointInvalid(String),

    #[error("failed to close browser over CDP: {0}")]
    CdpCloseFailed(String),

    #[error("timed out waiting for the browser to stop: {0}")]
    BrowserStopTimeout(String),

    #[error("failed to kill browser process: {0}")]
    ProcessKillFailed(String),

    #[error("{message}")]
    ProfileValidation {
        code: &'static str,
        message: String,
    },

    #[error("filesystem error: {0}")]
    FileSystem(String),

    #[error("secret store unavailable")]
    SecretStoreUnavailable,

    #[error("failed to protect secret: {0}")]
    SecretProtectFailed(String),

    #[error("failed to unprotect secret: {0}")]
    SecretUnprotectFailed(String),

    #[error("no proxy configured for profile: {0}")]
    ProxyConfigMissing(String),

    #[error("{message}")]
    ProxyCheckFailed { message: String },

    #[error("failed to generate persona: {0}")]
    PersonaGenerationFailed(String),

    #[error("unsupported persona schema version: {0}")]
    PersonaSchemaUnsupported(String),

    #[error("persona failed validation: {0}")]
    PersonaValidationFailed(String),

    #[error("failed to read persona: {0}")]
    PersonaReadFailed(String),

    #[error("failed to write persona: {0}")]
    PersonaWriteFailed(String),

    #[error("persona hash mismatch: {0}")]
    PersonaHashMismatch(String),

    #[error("cannot regenerate persona while the profile is running: {0}")]
    PersonaRegenerateRunning(String),

    #[error("persona timezone does not match proxy exit timezone")]
    GeoTimezoneMismatch {
        warnings: Vec<intent_base_types::PersonaConsistencyWarning>,
    },

    #[error("internal error: {0}")]
    Internal(String),
}

impl ServiceError {
    /// Stable, machine-readable error code returned in the API body.
    pub fn code(&self) -> &'static str {
        match self {
            ServiceError::ConfigInvalid(_) => "CONFIG_INVALID",
            ServiceError::DataDirInit(_) => "DATA_DIR_INIT_FAILED",
            ServiceError::DatabaseConnect(_) => "DATABASE_CONNECT_FAILED",
            ServiceError::DatabaseMigration(_) => "DATABASE_MIGRATION_FAILED",
            ServiceError::Database(_) => "DATABASE_ERROR",
            ServiceError::ProfileNotFound(_) => "PROFILE_NOT_FOUND",
            ServiceError::ProfileAlreadyExists(_) => "PROFILE_ALREADY_EXISTS",
            ServiceError::ProfileRunning(_) => "PROFILE_RUNNING",
            ServiceError::ProfileAlreadyRunning(_) => "PROFILE_ALREADY_RUNNING",
            ServiceError::ProfileNotRunning(_) => "PROFILE_NOT_RUNNING",
            ServiceError::ProfileLocked(_) => "PROFILE_LOCKED",
            ServiceError::ChromiumNotFound(_) => "CHROMIUM_NOT_FOUND",
            ServiceError::ChromiumLaunchFailed(_) => "CHROMIUM_LAUNCH_FAILED",
            ServiceError::ChromiumExitedEarly(_) => "CHROMIUM_EXITED_EARLY",
            ServiceError::CdpEndpointTimeout(_) => "CDP_ENDPOINT_TIMEOUT",
            ServiceError::CdpEndpointInvalid(_) => "CDP_ENDPOINT_INVALID",
            ServiceError::CdpCloseFailed(_) => "CDP_CLOSE_FAILED",
            ServiceError::BrowserStopTimeout(_) => "BROWSER_STOP_TIMEOUT",
            ServiceError::ProcessKillFailed(_) => "PROCESS_KILL_FAILED",
            ServiceError::ProfileValidation { code, .. } => code,
            ServiceError::FileSystem(_) => "FILE_SYSTEM_ERROR",
            ServiceError::SecretStoreUnavailable => "SECRET_STORE_UNAVAILABLE",
            ServiceError::SecretProtectFailed(_) => "SECRET_PROTECT_FAILED",
            ServiceError::SecretUnprotectFailed(_) => "SECRET_UNPROTECT_FAILED",
            ServiceError::ProxyConfigMissing(_) => "PROXY_CONFIG_MISSING",
            ServiceError::ProxyCheckFailed { .. } => "PROXY_CHECK_FAILED",
            ServiceError::PersonaGenerationFailed(_) => "PERSONA_GENERATION_FAILED",
            ServiceError::PersonaSchemaUnsupported(_) => "PERSONA_SCHEMA_UNSUPPORTED",
            ServiceError::PersonaValidationFailed(_) => "PERSONA_VALIDATION_FAILED",
            ServiceError::PersonaReadFailed(_) => "PERSONA_READ_FAILED",
            ServiceError::PersonaWriteFailed(_) => "PERSONA_WRITE_FAILED",
            ServiceError::PersonaHashMismatch(_) => "PERSONA_HASH_MISMATCH",
            ServiceError::PersonaRegenerateRunning(_) => "PERSONA_REGENERATE_RUNNING",
            ServiceError::GeoTimezoneMismatch { .. } => "GEO_TIMEZONE_MISMATCH",
            ServiceError::Internal(_) => "INTERNAL",
        }
    }

    fn status(&self) -> StatusCode {
        match self {
            ServiceError::ConfigInvalid(_) => StatusCode::BAD_REQUEST,
            ServiceError::ProfileValidation { .. } => StatusCode::BAD_REQUEST,
            ServiceError::ProfileNotFound(_) => StatusCode::NOT_FOUND,
            ServiceError::ProfileAlreadyExists(_)
            | ServiceError::ProfileRunning(_)
            | ServiceError::ProfileAlreadyRunning(_)
            | ServiceError::ProfileNotRunning(_)
            | ServiceError::ProfileLocked(_) => StatusCode::CONFLICT,
            ServiceError::CdpEndpointTimeout(_) => StatusCode::GATEWAY_TIMEOUT,
            ServiceError::SecretStoreUnavailable => StatusCode::NOT_IMPLEMENTED,
            ServiceError::ProxyConfigMissing(_) => StatusCode::BAD_REQUEST,
            ServiceError::ProxyCheckFailed { .. } => StatusCode::BAD_GATEWAY,
            ServiceError::PersonaSchemaUnsupported(_)
            | ServiceError::PersonaRegenerateRunning(_) => StatusCode::CONFLICT,
            ServiceError::GeoTimezoneMismatch { .. } => StatusCode::CONFLICT,
            _ => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }
}

impl IntoResponse for ServiceError {
    fn into_response(self) -> Response {
        if let ServiceError::GeoTimezoneMismatch { warnings } = self {
            #[derive(serde::Serialize)]
            struct Body {
                code: &'static str,
                message: String,
                warnings: Vec<intent_base_types::PersonaConsistencyWarning>,
            }
            let body = Body {
                code: "GEO_TIMEZONE_MISMATCH",
                message: "persona timezone does not match proxy exit timezone".to_string(),
                warnings,
            };
            return (StatusCode::CONFLICT, Json(body)).into_response();
        }
        let status = self.status();
        let body = ApiErrorBody::new(self.code(), self.to_string());
        (status, Json(body)).into_response()
    }
}
