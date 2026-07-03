//! Stage 2 browser process lifecycle: launching a per-Profile Chromium,
//! reading its CDP endpoint, and stopping it (CDP `Browser.close` first, kill as
//! a fallback).

pub mod args;
pub mod cdp;
pub mod devtools_port;
pub mod logs;
pub mod process_manager;
pub mod registry;
pub mod status;
