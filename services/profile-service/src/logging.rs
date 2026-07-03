use tracing_subscriber::{fmt, prelude::*, EnvFilter};

/// Initialize structured console logging. Honors `RUST_LOG`, defaulting to
/// `info` when unset.
pub fn init() {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info"));

    tracing_subscriber::registry()
        .with(filter)
        .with(fmt::layer().with_target(false))
        .init();
}
