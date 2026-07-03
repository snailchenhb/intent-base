use sqlx::SqlitePool;

use crate::error::ServiceError;

/// Embed the `migrations/` directory at compile time and run any pending
/// migrations on startup. sqlx tracks applied versions in its own
/// `_sqlx_migrations` table, so this is idempotent and safe to re-run.
pub async fn run(pool: &SqlitePool) -> Result<(), ServiceError> {
    sqlx::migrate!("./migrations")
        .run(pool)
        .await
        .map_err(|err| ServiceError::DatabaseMigration(err.to_string()))
}
