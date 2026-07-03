//! intent-base profile-service library.
//!
//! Exposed as a library so the binary and integration tests share the same
//! router, storage, and filesystem code.

pub mod app;
pub mod browser;
pub mod config;
pub mod crypto;
pub mod error;
pub mod fs;
pub mod logging;
pub mod persona;
pub mod proxy;
pub mod routes;
pub mod state;
pub mod storage;
pub mod time;
pub mod validation;
