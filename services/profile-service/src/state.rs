use std::sync::Arc;

use sqlx::SqlitePool;

use crate::browser::registry::BrowserProcessRegistry;
use crate::config::Config;
use crate::crypto::{self, secret_store::SharedSecretStore};

/// Shared application state injected into every Axum handler.
#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub db: SqlitePool,
    pub browser_registry: BrowserProcessRegistry,
    pub secret_store: SharedSecretStore,
}

impl AppState {
    pub fn new(config: Config, db: SqlitePool) -> Self {
        Self {
            config: Arc::new(config),
            db,
            browser_registry: BrowserProcessRegistry::new(),
            secret_store: crypto::default_secret_store(),
        }
    }
}
