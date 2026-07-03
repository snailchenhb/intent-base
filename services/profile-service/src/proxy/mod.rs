//! Stage 3 proxy support: connectivity checks, failure classification, and
//! Chromium `--proxy-server` argument construction.

pub mod checker;
pub mod error;
pub mod formatter;
pub mod geo;
pub mod http_client;
pub mod model;
