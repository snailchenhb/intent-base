use serde::{Deserialize, Serialize};

/// Common list query parameters. Stage 1 keeps the shape fixed even though
/// Profile counts are small; later stages can honor the bounds.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListQuery {
    pub limit: Option<u32>,
    pub offset: Option<u32>,
}
