pub mod db;
pub mod migrations;
pub mod persona_snapshots;
pub mod profiles;
pub mod proxy_configs;
pub mod runtime;

use crate::error::ServiceError;

/// Map a sqlx error into a generic database `ServiceError`.
pub(crate) fn db_err(err: sqlx::Error) -> ServiceError {
    ServiceError::Database(err.to_string())
}
