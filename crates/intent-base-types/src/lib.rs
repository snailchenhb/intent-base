//! Shared types for intent-base.
//!
//! These types are reused by the Profile Service and the Tauri sidecar so the
//! API contract is defined in exactly one place.

pub mod api;
pub mod browser;
pub mod bundle;
pub mod error;
pub mod pagination;
pub mod persona;
pub mod canvas_dither_presets_generated;
pub mod profile;
pub mod proxy;
pub mod reports;
pub mod runtime;
pub mod template;

pub use api::HealthResponse;
pub use browser::{
    LaunchProfileRequest, LaunchProfileResponse, ProfileStatusResponse, StopProfileResponse,
};
pub use bundle::{
    BundleExportOptions, BundleProfileEntry, ExportProfilesQuery, ImportConflict,
    ImportConflictStrategy, ImportPreviewResponse, ImportProfilesRequest, ImportProfilesResponse,
    ProfileBundleV1,
};
pub use error::ApiErrorBody;
pub use pagination::ListQuery;
pub use persona::{
    PersonaConsistencyWarning, PersonaPreviewResponse, PersonaScreen, PersonaSummary, PersonaV1,
    UserAgentBrandVersion, UserAgentMetadata, WebRtcPolicy,
};
pub use profile::{
    CreateProfileRequest, ProfileDetail, ProfileListResponse, ProfileSummary, UpdateProfileRequest,
};
pub use proxy::{
    ProxyCheckRequest, ProxyCheckResult, ProxyCheckStatus, ProxyConfigDetail, ProxyConfigRequest,
    ProxyConfigSummary, ProxyErrorCode, ProxyGeo, ProxyType,
};
pub use reports::{
    ReportChange, ReportCompareQuery, ReportCompareResponse, ReportIndexEntry, ReportListQuery,
    ReportListResponse, ReportStatus,
};
pub use runtime::{ProfileRuntime, ProfileStatus};
pub use template::{
    CreateFromTemplateRequest, CreateFromTemplateResponse, ProfileTemplateV1, SaveTemplateRequest,
    SaveTemplateResponse, TemplateListResponse, TemplateSummary,
};
