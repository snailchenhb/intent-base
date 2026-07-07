use axum::body::Body;
use axum::http::{Request, StatusCode};
use axum::Router;
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;

use profile_service::config::Config;
use profile_service::import_export::{export_profiles, import_profiles};
use profile_service::state::AppState;
use profile_service::{app, fs, storage};
use intent_base_types::ImportConflictStrategy;

async fn test_router() -> (Router, tempfile::TempDir) {
    let dir = tempfile::tempdir().expect("tempdir");
    let config = Config::with_data_dir(dir.path().to_path_buf());

    fs::layout::ensure_runtime_dirs(&config).expect("runtime dirs");
    let db = storage::db::connect(&config).await.expect("connect");
    storage::migrations::run(&db).await.expect("migrate");

    let state = AppState::new(config, db);
    (app::build_router(state), dir)
}

async fn test_state() -> (AppState, tempfile::TempDir) {
    let dir = tempfile::tempdir().expect("tempdir");
    let config = Config::with_data_dir(dir.path().to_path_buf());

    fs::layout::ensure_runtime_dirs(&config).expect("runtime dirs");
    let db = storage::db::connect(&config).await.expect("connect");
    storage::migrations::run(&db).await.expect("migrate");

    (AppState::new(config, db), dir)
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

async fn create_profile(router: &Router, name: &str, seed: Option<&str>) -> String {
    let mut body = json!({ "name": name, "tags": [] });
    if let Some(seed) = seed {
        body["seed"] = json!(seed);
    }
    let (status, body) = send(router, json_req("POST", "/api/v1/profiles", body)).await;
    assert_eq!(status, StatusCode::CREATED);
    body["id"].as_str().unwrap().to_string()
}

async fn export_bundle(router: &Router, ids: Option<&str>) -> Value {
    let path = match ids {
        Some(ids) => format!("/api/v1/profiles/export?ids={ids}"),
        None => "/api/v1/profiles/export".to_string(),
    };
    let (status, body) = send(router, get(&path)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["schemaVersion"], 1);
    body
}

#[tokio::test]
async fn export_all_profiles_after_create() {
    let (router, _dir) = test_router().await;
    create_profile(&router, "Alpha", None).await;
    create_profile(&router, "Beta", None).await;

    let bundle = export_bundle(&router, None).await;
    let profiles = bundle["profiles"].as_array().unwrap();
    assert_eq!(profiles.len(), 2);
    let names: Vec<_> = profiles
        .iter()
        .map(|p| p["name"].as_str().unwrap())
        .collect();
    assert!(names.contains(&"Alpha"));
    assert!(names.contains(&"Beta"));
}

#[tokio::test]
async fn export_filters_by_ids() {
    let (router, _dir) = test_router().await;
    let id_a = create_profile(&router, "Only A", None).await;
    create_profile(&router, "Not exported", None).await;

    let bundle = export_bundle(&router, Some(&id_a)).await;
    let profiles = bundle["profiles"].as_array().unwrap();
    assert_eq!(profiles.len(), 1);
    assert_eq!(profiles[0]["id"], id_a);
    assert_eq!(profiles[0]["name"], "Only A");
}

#[tokio::test]
async fn export_omits_proxy_password() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "With Proxy", None).await;

    let (status, _) = send(
        &router,
        json_req(
            "PUT",
            &format!("/api/v1/profiles/{id}/proxy"),
            json!({
                "proxyType": "http",
                "host": "127.0.0.1",
                "port": 8080,
                "username": "user",
                "password": "secret-pass",
                "bypassList": []
            }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let bundle = export_bundle(&router, Some(&id)).await;
    let proxy = &bundle["profiles"][0]["proxy"];
    assert_eq!(proxy["host"], "127.0.0.1");
    assert!(proxy.get("password").is_none() || proxy["password"].is_null());
}

#[tokio::test]
async fn import_preview_detects_conflicts() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "Existing", Some("seed-conflict")).await;
    let bundle = export_bundle(&router, Some(&id)).await;

    let (status, preview) = send(
        &router,
        json_req("POST", "/api/v1/profiles/import/preview", bundle),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(preview["toCreate"], 1); // rename strategy in preview handler
    assert_eq!(preview["conflicts"].as_array().unwrap().len(), 1);
    assert_eq!(preview["conflicts"][0]["sourceId"], id);
}

#[tokio::test]
async fn import_roundtrip_to_fresh_db_preserves_seed() {
    let (router_a, _dir_a) = test_router().await;
    let seed = "roundtrip-seed-42";
    let id = create_profile(&router_a, "Roundtrip", Some(seed)).await;
    let bundle = export_bundle(&router_a, Some(&id)).await;

    let (router_b, _dir_b) = test_router().await;
    let (status, result) = send(
        &router_b,
        json_req(
            "POST",
            "/api/v1/profiles/import",
            json!({ "bundle": bundle, "strategy": "rename" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let created = result["created"].as_array().unwrap();
    assert_eq!(created.len(), 1);
    assert_eq!(created[0]["seed"], seed);
    assert_eq!(created[0]["name"], "Roundtrip");
    // Fresh DB has no conflict — import preserves the exported profile id.
    assert_eq!(created[0]["id"], id);

    let (status, list) = send(&router_b, get("/api/v1/profiles")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(list["items"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn import_skip_leaves_existing_profile() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "Keep Me", Some("skip-seed")).await;
    let bundle = export_bundle(&router, Some(&id)).await;

    let (status, result) = send(
        &router,
        json_req(
            "POST",
            "/api/v1/profiles/import",
            json!({ "bundle": bundle, "strategy": "skip" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(result["created"].as_array().unwrap().len(), 0);
    assert_eq!(result["skipped"].as_array().unwrap(), &[json!(id)]);

    let (status, list) = send(&router, get("/api/v1/profiles")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(list["items"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn import_rename_creates_new_profile_on_conflict() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "Original", Some("rename-seed")).await;
    let bundle = export_bundle(&router, Some(&id)).await;

    let (status, result) = send(
        &router,
        json_req(
            "POST",
            "/api/v1/profiles/import",
            json!({ "bundle": bundle, "strategy": "rename" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let created = result["created"].as_array().unwrap();
    assert_eq!(created.len(), 1);
    assert_ne!(created[0]["id"], id);

    let (status, list) = send(&router, get("/api/v1/profiles")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(list["items"].as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn import_replace_overwrites_existing_profile() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "Before Replace", Some("replace-seed")).await;
    let mut bundle = export_bundle(&router, Some(&id)).await;
    bundle["profiles"][0]["name"] = json!("After Replace");

    let (status, result) = send(
        &router,
        json_req(
            "POST",
            "/api/v1/profiles/import",
            json!({ "bundle": bundle, "strategy": "replace" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(result["replaced"].as_array().unwrap(), &[json!(id)]);

    let (status, detail) = send(&router, get(&format!("/api/v1/profiles/{id}"))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(detail["name"], "After Replace");
    assert_eq!(detail["seed"], "replace-seed");
}

#[tokio::test]
async fn rejects_empty_bundle_on_import() {
    let (router, _dir) = test_router().await;
    let bundle = json!({
        "schemaVersion": 1,
        "exportedAt": "2026-07-07T00:00:00Z",
        "profiles": []
    });

    let (status, body) = send(
        &router,
        json_req(
            "POST",
            "/api/v1/profiles/import",
            json!({ "bundle": bundle, "strategy": "rename" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["code"], "BUNDLE_EMPTY");
}

#[tokio::test]
async fn rejects_unsupported_schema_on_import() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "Schema", Some("schema-seed")).await;
    let mut bundle = export_bundle(&router, Some(&id)).await;
    bundle["schemaVersion"] = json!(99);

    let (status, body) = send(
        &router,
        json_req(
            "POST",
            "/api/v1/profiles/import",
            json!({ "bundle": bundle, "strategy": "rename" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["code"], "BUNDLE_SCHEMA_UNSUPPORTED");
}

#[tokio::test]
async fn preview_flags_missing_fonts_seed() {
    let (router, _dir) = test_router().await;
    let id = create_profile(&router, "Fonts", Some("fonts-seed")).await;
    let mut bundle = export_bundle(&router, Some(&id)).await;
    bundle["profiles"][0]["persona"]["fontsSeed"] = json!("");

    let (status, preview) = send(
        &router,
        json_req("POST", "/api/v1/profiles/import/preview", bundle),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let needs = preview["needsRegeneration"].as_array().unwrap();
    assert!(needs.iter().any(|v| v.as_str() == Some(&id)));
}

#[tokio::test]
async fn module_export_import_roundtrip() {
    let (router_a, dir_a) = test_router().await;
    let id = create_profile(&router_a, "Module RT", Some("module-seed")).await;
    drop(router_a);

    let config_a = Config::with_data_dir(dir_a.path().to_path_buf());
    let db_a = storage::db::connect(&config_a).await.unwrap();
    let state_a = AppState::new(config_a, db_a);

    let bundle = export_profiles(&state_a, Some(vec![id.clone()]))
        .await
        .expect("export");
    assert_eq!(bundle.profiles.len(), 1);
    assert_eq!(bundle.profiles[0].seed, "module-seed");

    let (state_b, _dir_b) = test_state().await;
    let result = import_profiles(&state_b, bundle, ImportConflictStrategy::Rename)
        .await
        .expect("import");
    assert_eq!(result.created.len(), 1);
    assert_eq!(result.created[0].seed, "module-seed");
    assert_eq!(result.created[0].id, id);
}
