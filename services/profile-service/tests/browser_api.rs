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

fn post_json(path: &str, body: Value) -> Request<Body> {
    Request::builder()
        .method("POST")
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
        post_json("/api/v1/profiles", json!({ "name": name, "tags": [] })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    body["id"].as_str().unwrap().to_string()
}

#[tokio::test]
async fn launch_missing_profile_is_404() {
    let (router, _dir) = test_router().await;
    let (status, body) = send(
        &router,
        post_json("/api/v1/profiles/profile_missing/launch", json!({})),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "PROFILE_NOT_FOUND");
}

#[tokio::test]
async fn launch_without_chromium_reports_not_found() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "No Chromium").await;

    // The default chromium path under the temp data dir does not exist.
    let (status, body) =
        send(&router, post_json(&format!("/api/v1/profiles/{id}/launch"), json!({}))).await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(body["code"], "CHROMIUM_NOT_FOUND");

    // A failed pre-launch check must leave the Profile cleanly stopped.
    let (status, body) = send(&router, get(&format!("/api/v1/profiles/{id}/status"))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["status"], "stopped");
}

#[tokio::test]
async fn launch_running_profile_conflicts() {
    let (router, dir) = test_router().await;
    let id = create_profile(&router, "Already Running").await;

    // Force the profile into a running state directly in the DB.
    let config = Config::with_data_dir(dir.path().to_path_buf());
    let db = storage::db::connect(&config).await.unwrap();
    sqlx::query("UPDATE profiles SET status = 'running' WHERE id = ?")
        .bind(&id)
        .execute(&db)
        .await
        .unwrap();

    let (status, body) =
        send(&router, post_json(&format!("/api/v1/profiles/{id}/launch"), json!({}))).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], "PROFILE_ALREADY_RUNNING");
}

#[tokio::test]
async fn status_of_new_profile_is_stopped() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "Fresh").await;

    let (status, body) = send(&router, get(&format!("/api/v1/profiles/{id}/status"))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["status"], "stopped");
    assert!(body["pid"].is_null());
    assert!(body["cdpEndpoint"].is_null());
}

#[tokio::test]
async fn stop_stopped_profile_is_idempotent() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "Idle").await;

    let (status, body) =
        send(&router, post_json(&format!("/api/v1/profiles/{id}/stop"), json!({}))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["status"], "stopped");
}
