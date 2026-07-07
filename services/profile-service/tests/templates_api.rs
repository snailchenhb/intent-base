use axum::body::Body;
use axum::http::{Request, StatusCode};
use axum::Router;
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;

use profile_service::config::Config;
use profile_service::state::AppState;
use profile_service::{app, fs, storage};

async fn test_router() -> (Router, tempfile::TempDir) {
    let dir = tempfile::tempdir().expect("tempdir");
    let config = Config::with_data_dir(dir.path().to_path_buf());

    fs::layout::ensure_runtime_dirs(&config).expect("runtime dirs");
    let db = storage::db::connect(&config).await.expect("connect");
    storage::migrations::run(&db).await.expect("migrate");

    let state = AppState::new(config, db);
    (app::build_router(state), dir)
}

async fn send(router: &Router, req: Request<Body>) -> (StatusCode, Value) {
    let res = router.clone().oneshot(req).await.expect("oneshot");
    let status = res.status();
    let bytes = res.into_body().collect().await.expect("body").to_bytes();
    let value = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).expect("json")
    };
    (status, value)
}

fn json_req(method: &str, path: &str, body: Value) -> Request<Body> {
    Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json")
        .body(Body::from(body.to_string()))
        .unwrap()
}

fn get(path: &str) -> Request<Body> {
    Request::builder()
        .method("GET")
        .uri(path)
        .body(Body::empty())
        .unwrap()
}

async fn create_profile(router: &Router, name: &str) -> String {
    let (status, body) = send(
        router,
        json_req(
            "POST",
            "/api/v1/profiles",
            json!({ "name": name, "tags": [] }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    body["id"].as_str().unwrap().to_string()
}

#[tokio::test]
async fn lists_builtin_templates() {
    let (router, _dir) = test_router().await;
    let (status, body) = send(&router, get("/api/v1/templates")).await;
    assert_eq!(status, StatusCode::OK);
    let items = body["items"].as_array().unwrap();
    assert!(items.len() >= 2);
    assert!(items.iter().any(|t| t["id"] == "win-en-gb-desktop"));
    assert!(items.iter().any(|t| t["id"] == "win-en-us-mobile"));
}

#[tokio::test]
async fn create_from_builtin_template() {
    let (router, _dir) = test_router().await;
    let (status, body) = send(
        &router,
        json_req(
            "POST",
            "/api/v1/profiles/from-template",
            json!({
                "templateId": "win-en-gb-desktop",
                "name": "GB From Template"
            }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(body["profile"]["name"], "GB From Template");
    assert!(body["profile"]["seed"]
        .as_str()
        .unwrap()
        .contains("win-en-gb-desktop"));
}

#[tokio::test]
async fn save_and_reuse_user_template() {
    let (router, _dir) = test_router().await;
    let profile_id = create_profile(&router, "Template Source").await;

    let (status, saved) = send(
        &router,
        json_req(
            "POST",
            "/api/v1/templates",
            json!({
                "profileId": profile_id,
                "id": "my-custom-template",
                "name": "My Custom",
                "description": "Saved in test"
            }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(saved["template"]["id"], "my-custom-template");
    assert_eq!(saved["template"]["builtin"], false);

    let (status, body) = send(
        &router,
        json_req(
            "POST",
            "/api/v1/profiles/from-template",
            json!({
                "templateId": "my-custom-template",
                "name": "Clone From Saved Template"
            }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(body["profile"]["name"], "Clone From Saved Template");
}

#[tokio::test]
async fn rejects_reserved_builtin_template_id() {
    let (router, _dir) = test_router().await;
    let profile_id = create_profile(&router, "Reserved").await;

    let (status, body) = send(
        &router,
        json_req(
            "POST",
            "/api/v1/templates",
            json!({
                "profileId": profile_id,
                "id": "win-en-gb-desktop"
            }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["code"], "TEMPLATE_ID_RESERVED");
}
