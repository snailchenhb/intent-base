use sqlx::sqlite::SqlitePoolOptions;
use sqlx::SqlitePool;

use crate::config::Config;
use crate::error::ServiceError;

/// Connect to the SQLite database, creating the file if needed, and apply the
/// stage 0 pragmas.
pub async fn connect(config: &Config) -> Result<SqlitePool, ServiceError> {
    let pool = SqlitePoolOptions::new()
        .max_connections(5)
        .connect(&config.database_url())
        .await
        .map_err(|err| ServiceError::DatabaseConnect(err.to_string()))?;

    apply_pragmas(&pool).await?;

    Ok(pool)
}

async fn apply_pragmas(pool: &SqlitePool) -> Result<(), ServiceError> {
    for pragma in [
        "PRAGMA journal_mode = WAL;",
        "PRAGMA foreign_keys = ON;",
        "PRAGMA busy_timeout = 5000;",
    ] {
        sqlx::query(pragma)
            .execute(pool)
            .await
            .map_err(|err| ServiceError::DatabaseConnect(format!("{pragma} failed: {err}")))?;
    }

    Ok(())
}
