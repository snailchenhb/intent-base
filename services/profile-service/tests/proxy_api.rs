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
        json_req("POST", "/api/v1/profiles", json!({ "name": name, "tags": [] })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    body["id"].as_str().unwrap().to_string()
}

#[tokio::test]
async fn proxy_missing_returns_null() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "No Proxy").await;

    let (status, body) = send(&router, get(&format!("/api/v1/profiles/{id}/proxy"))).await;
    assert_eq!(status, StatusCode::OK);
    assert!(body.is_null());
}

#[tokio::test]
async fn upsert_socks5_does_not_echo_password() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "Socks").await;

    let (status, body) = send(
        &router,
        json_req(
            "PUT",
            &format!("/api/v1/profiles/{id}/proxy"),
            json!({
                "proxyType": "socks5",
                "host": "127.0.0.1",
                "port": 1080,
                "username": "user",
                "password": "secret",
                "bypassList": ["<-loopback>"]
            }),
        ),
    )
    .await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["proxyType"], "socks5");
    assert_eq!(body["host"], "127.0.0.1");
    assert_eq!(body["port"], 1080);
    assert_eq!(body["hasPassword"], true);
    assert_eq!(body["bypassList"][0], "<-loopback>");
    // The password must never be returned in any field.
    assert!(!body.to_string().contains("secret"));
}

#[tokio::test]
async fn upsert_http_then_read_back() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "Http").await;

    let (status, _) = send(
        &router,
        json_req(
            "PUT",
            &format!("/api/v1/profiles/{id}/proxy"),
            json!({
                "proxyType": "http",
                "host": "proxy.example.com",
                "port": 8080,
                "bypassList": []
            }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, body) = send(&router, get(&format!("/api/v1/profiles/{id}/proxy"))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["proxyType"], "http");
    assert_eq!(body["hasPassword"], false);
}

#[tokio::test]
async fn check_without_config_is_proxy_config_missing() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "No Proxy Check").await;

    let (status, body) = send(
        &router,
        json_req(
            "POST",
            &format!("/api/v1/profiles/{id}/proxy/check"),
            json!({ "force": true }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["code"], "PROXY_CONFIG_MISSING");
}

#[tokio::test]
async fn check_unreachable_proxy_records_failure() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "Bad Proxy").await;

    // Port 9 (discard) on loopback: connection refused / unreachable.
    let (status, _) = send(
        &router,
        json_req(
            "PUT",
            &format!("/api/v1/profiles/{id}/proxy"),
            json!({
                "proxyType": "http",
                "host": "127.0.0.1",
                "port": 9,
                "bypassList": []
            }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, body) = send(
        &router,
        json_req(
            "POST",
            &format!("/api/v1/profiles/{id}/proxy/check"),
            json!({ "force": true }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["status"], "failed");
    assert!(body["errorCode"].is_string());

    // The failure must be persisted and surfaced on the proxy detail.
    let (status, detail) = send(&router, get(&format!("/api/v1/profiles/{id}/proxy"))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(detail["lastCheck"]["status"], "failed");
}

#[tokio::test]
async fn delete_running_profile_proxy_conflicts() {
    let (router, dir) = test_router().await;
    let id = create_profile(&router, "Running Proxy").await;

    let (status, _) = send(
        &router,
        json_req(
            "PUT",
            &format!("/api/v1/profiles/{id}/proxy"),
            json!({
                "proxyType": "http",
                "host": "127.0.0.1",
                "port": 8080,
                "bypassList": []
            }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // Force the profile into a running state directly in the DB.
    let config = Config::with_data_dir(dir.path().to_path_buf());
    let db = storage::db::connect(&config).await.unwrap();
    sqlx::query("UPDATE profiles SET status = 'running' WHERE id = ?")
        .bind(&id)
        .execute(&db)
        .await
        .unwrap();

    let (status, body) = send(
        &router,
        Request::builder()
            .method("DELETE")
            .uri(format!("/api/v1/profiles/{id}/proxy"))
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], "PROFILE_RUNNING");
}
