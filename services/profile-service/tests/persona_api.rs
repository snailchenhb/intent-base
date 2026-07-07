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

async fn create_profile(router: &Router, body: Value) -> Value {
    let (status, value) = send(router, post_json("/api/v1/profiles", body)).await;
    assert_eq!(status, StatusCode::CREATED, "create failed: {value}");
    value
}

fn assert_full_persona(persona: &Value) {
    assert_eq!(persona["schemaVersion"], 1);
    assert!(persona["seed"].as_str().is_some_and(|s| !s.is_empty()));
    assert!(persona["ua"].as_str().is_some_and(|s| !s.is_empty()));
    assert!(persona["uaMetadata"]["platform"]
        .as_str()
        .is_some_and(|s| !s.is_empty()));
    assert!(!persona["languages"].as_array().unwrap().is_empty());
    assert!(persona["timezoneId"].as_str().is_some_and(|s| !s.is_empty()));
    assert!(persona["screen"]["width"].as_u64().unwrap() >= 800);
    assert!(persona["screen"]["height"].as_u64().unwrap() >= 600);
    assert!(persona["hardwareConcurrency"].as_u64().unwrap() >= 2);
    assert!(persona["deviceMemory"].as_u64().unwrap() >= 2);
    assert!(persona["canvasNoiseSeed"].as_str().unwrap().len() >= 16);
    assert!(persona["audioNoiseSeed"].as_str().unwrap().len() >= 16);
    assert!(persona["fontsSeed"].as_str().unwrap().len() >= 16);
    assert!(persona["webglVendor"].as_str().is_some_and(|s| !s.is_empty()));
    assert!(persona["webglRenderer"].as_str().is_some_and(|s| !s.is_empty()));
}

#[tokio::test]
async fn create_writes_full_persona() {
    let (router, _dir) = test_router().await;
    let profile = create_profile(&router, json!({ "name": "Persona A", "tags": [] })).await;
    let id = profile["id"].as_str().unwrap().to_string();

    let (status, persona) = send(&router, get(&format!("/api/v1/profiles/{id}/persona"))).await;
    assert_eq!(status, StatusCode::OK);
    assert_full_persona(&persona);
}

#[tokio::test]
async fn same_seed_yields_same_persona() {
    let (router, _dir) = test_router().await;

    let a = create_profile(
        &router,
        json!({ "name": "Seeded A", "tags": [], "seed": "shared-seed-xyz" }),
    )
    .await;
    let b = create_profile(
        &router,
        json!({ "name": "Seeded B", "tags": [], "seed": "shared-seed-xyz" }),
    )
    .await;

    let (_, pa) = send(
        &router,
        get(&format!("/api/v1/profiles/{}/persona", a["id"].as_str().unwrap())),
    )
    .await;
    let (_, pb) = send(
        &router,
        get(&format!("/api/v1/profiles/{}/persona", b["id"].as_str().unwrap())),
    )
    .await;

    assert_eq!(pa, pb, "same seed must produce identical personas");
}

#[tokio::test]
async fn different_seed_differs() {
    let (router, _dir) = test_router().await;

    let a = create_profile(
        &router,
        json!({ "name": "A", "tags": [], "seed": "seed-aaa" }),
    )
    .await;
    let b = create_profile(
        &router,
        json!({ "name": "B", "tags": [], "seed": "seed-bbb" }),
    )
    .await;

    let (_, pa) = send(
        &router,
        get(&format!("/api/v1/profiles/{}/persona", a["id"].as_str().unwrap())),
    )
    .await;
    let (_, pb) = send(
        &router,
        get(&format!("/api/v1/profiles/{}/persona", b["id"].as_str().unwrap())),
    )
    .await;

    assert_ne!(pa, pb, "different seeds should produce different personas");
}

#[tokio::test]
async fn regenerate_returns_persona() {
    let (router, _dir) = test_router().await;
    let profile = create_profile(&router, json!({ "name": "Regen", "tags": [] })).await;
    let id = profile["id"].as_str().unwrap().to_string();

    let (status, persona) = send(
        &router,
        post_json(&format!("/api/v1/profiles/{id}/persona/regenerate"), json!({})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_full_persona(&persona);
}

#[tokio::test]
async fn regenerate_conflicts_when_running() {
    let (router, dir) = test_router().await;
    let profile = create_profile(&router, json!({ "name": "Busy", "tags": [] })).await;
    let id = profile["id"].as_str().unwrap().to_string();

    let config = Config::with_data_dir(dir.path().to_path_buf());
    let db = storage::db::connect(&config).await.unwrap();
    sqlx::query("UPDATE profiles SET status = 'running' WHERE id = ?")
        .bind(&id)
        .execute(&db)
        .await
        .unwrap();

    let (status, body) = send(
        &router,
        post_json(&format!("/api/v1/profiles/{id}/persona/regenerate"), json!({})),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], "PERSONA_REGENERATE_RUNNING");
}

#[tokio::test]
async fn get_persona_self_heals_after_file_delete() {
    let (router, _dir) = test_router().await;
    let profile = create_profile(&router, json!({ "name": "Healer", "tags": [] })).await;
    let id = profile["id"].as_str().unwrap().to_string();

    let (_, detail) = send(&router, get(&format!("/api/v1/profiles/{id}"))).await;
    let persona_path = detail["personaPath"].as_str().unwrap();
    std::fs::remove_file(persona_path).expect("delete persona file");

    let (status, persona) = send(&router, get(&format!("/api/v1/profiles/{id}/persona"))).await;
    assert_eq!(status, StatusCode::OK);
    assert_full_persona(&persona);
}
