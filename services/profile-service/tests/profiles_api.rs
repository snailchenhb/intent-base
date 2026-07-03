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

fn patch_json(path: &str, body: Value) -> Request<Body> {
    Request::builder()
        .method("PATCH")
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

fn delete(path: &str) -> Request<Body> {
    Request::builder()
        .method("DELETE")
        .uri(path)
        .body(Body::empty())
        .unwrap()
}

#[tokio::test]
async fn crud_lifecycle() {
    let (router, _dir) = test_router().await;

    // Create.
    let (status, body) = send(
        &router,
        post_json(
            "/api/v1/profiles",
            json!({ "name": "Amazon US 01", "remark": "main", "tags": ["amazon", "us"] }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let id = body["id"].as_str().unwrap().to_string();
    assert_eq!(body["status"], "stopped");
    assert!(!body["seed"].as_str().unwrap().is_empty());

    // List contains the new profile.
    let (status, body) = send(&router, get("/api/v1/profiles")).await;
    assert_eq!(status, StatusCode::OK);
    let items = body["items"].as_array().unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["id"], id);

    // Detail.
    let (status, body) = send(&router, get(&format!("/api/v1/profiles/{id}"))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["name"], "Amazon US 01");
    assert!(body["runtime"].is_null());

    // Update name/remark/tags.
    let (status, body) = send(
        &router,
        patch_json(
            &format!("/api/v1/profiles/{id}"),
            json!({ "name": "Amazon US 01 Updated", "tags": ["amazon", "us", "primary"] }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["name"], "Amazon US 01 Updated");
    assert_eq!(body["tags"].as_array().unwrap().len(), 3);

    // Delete.
    let (status, _body) = send(&router, delete(&format!("/api/v1/profiles/{id}"))).await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    // Gone.
    let (status, _body) = send(&router, get(&format!("/api/v1/profiles/{id}"))).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn rejects_blank_name() {
    let (router, _dir) = test_router().await;
    let (status, body) = send(
        &router,
        post_json("/api/v1/profiles", json!({ "name": "   ", "tags": [] })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["code"], "PROFILE_NAME_REQUIRED");
}

#[tokio::test]
async fn delete_running_profile_conflicts() {
    let (router, dir) = test_router().await;

    let (_status, body) = send(
        &router,
        post_json("/api/v1/profiles", json!({ "name": "Runner", "tags": [] })),
    )
    .await;
    let id = body["id"].as_str().unwrap().to_string();

    // Force the profile into a running state directly in the DB.
    let config = Config::with_data_dir(dir.path().to_path_buf());
    let db = storage::db::connect(&config).await.unwrap();
    sqlx::query("UPDATE profiles SET status = 'running' WHERE id = ?")
        .bind(&id)
        .execute(&db)
        .await
        .unwrap();

    let (status, body) = send(&router, delete(&format!("/api/v1/profiles/{id}"))).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], "PROFILE_RUNNING");
}
