//! Shared types for intent-base.
//!
//! These types are reused by the Profile Service and the Tauri sidecar so the
//! API contract is defined in exactly one place.

pub mod api;
pub mod browser;
pub mod error;
pub mod pagination;
pub mod persona;
pub mod profile;
pub mod proxy;
pub mod runtime;

pub use api::HealthResponse;
pub use browser::{
    LaunchProfileRequest, LaunchProfileResponse, ProfileStatusResponse, StopProfileResponse,
};
pub use error::ApiErrorBody;
pub use pagination::ListQuery;
pub use persona::{
    PersonaConsistencyWarning, PersonaScreen, PersonaSummary, PersonaV1, UserAgentBrandVersion,
    UserAgentMetadata, WebRtcPolicy,
};
pub use profile::{
    CreateProfileRequest, ProfileDetail, ProfileListResponse, ProfileSummary, UpdateProfileRequest,
};
pub use proxy::{
    ProxyCheckRequest, ProxyCheckResult, ProxyCheckStatus, ProxyConfigDetail, ProxyConfigRequest,
    ProxyConfigSummary, ProxyErrorCode, ProxyGeo, ProxyType,
};
pub use runtime::{ProfileRuntime, ProfileStatus};
