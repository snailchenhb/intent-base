use anyhow::Context;
use tokio::net::TcpListener;

use profile_service::config::Config;
use profile_service::state::AppState;
use profile_service::{app, fs, logging, storage};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    logging::init();

    let config = Config::from_env().context("loading configuration")?;
    tracing::info!(
        host = %config.host,
        port = config.port,
        data_dir = %config.data_dir.display(),
        "starting intent-base profile-service"
    );

    fs::layout::ensure_runtime_dirs(&config).context("initializing runtime directories")?;
    tracing::info!(
        log_file = %fs::layout::service_log_path(&config).display(),
        "runtime directories ready"
    );

    let db = storage::db::connect(&config)
        .await
        .context("connecting to database")?;
    storage::migrations::run(&db)
        .await
        .context("running migrations")?;
    tracing::info!(database = %config.database_path.display(), "database ready");

    let bind_addr = config.bind_addr();
    let state = AppState::new(config, db);
    let router = app::build_router(state);

    let listener = TcpListener::bind(&bind_addr)
        .await
        .with_context(|| format!("binding to {bind_addr}"))?;
    tracing::info!(%bind_addr, "profile-service listening");

    axum::serve(listener, router).await.context("serving http")?;

    Ok(())
}
