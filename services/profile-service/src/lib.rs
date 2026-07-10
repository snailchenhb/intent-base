//! intent-base profile-service library.
//!
//! Exposed as a library so the binary and integration tests share the same
//! router, storage, and filesystem code.

pub mod app;
pub mod browser;
pub mod chromium_version;
pub mod config;
pub mod crypto;
pub mod error;
pub mod fs;
pub mod import_export;
pub mod logging;
pub mod persona;
pub mod proxy;
pub mod reports;
pub mod routes;
pub mod state;
pub mod storage;
pub mod templates;
pub mod time;
pub mod validation;
