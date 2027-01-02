//! End-to-end test of the daemon against the local fake relay: pair -> detect -> start ->
//! stream -> permission -> cancel -> stop-all -> tray pause -> heartbeat -> reconnect -> revoke.

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::fake_relay::FakeRelay;
use super::pairing::DeviceKeyStore;
use super::relay::ConnState;
use super::runner::tests::{fixture, write_claude_with_usage, USAGE_ANSWER};
use super::service::{Bridge, BridgeConfig, BridgeStatus, Connection, PairMethod, UiEvent, UiSink};
use crate::token_store::{MemoryTokenStore, StoreError, TokenStore};

fn ui() -> (UiSink, Arc<Mutex<Vec<BridgeStatus>>>) {
    let seen: Arc<Mutex<Vec<BridgeStatus>>> = Arc::default();
    let s2 = seen.clone();
    (
        Arc::new(move |e| {
            if let UiEvent::Status(s) = e {
                s2.lock().unwrap().push(s);
            }
        }),
        seen,
    )
}

fn start_payload(run_id: &str, agent: &str, dir: &std::path::Path) -> Value {
    json!({
        "runId": run_id, "agent": agent, "projectDir": dir.to_str().unwrap(), "prompt": "Fix the failing test",
        "mode": "interactive", "auth": "api_key", "secretEnv": {"ANTHROPIC_API_KEY": "sk-int-secret"},
        "budget": {"maxSeconds": 120}, "branch": format!("duckbot/{run_id}")
    })
}

async fn until(timeout: Duration, mut f: impl FnMut() -> bool) -> bool {
    let t0 = Instant::now();
    while t0.elapsed() < timeout {
        if f() {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    false
}

const T: Duration = Duration::from_secs(10);

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn pair_detect_start_stream_permission_cancel_stop_all() {
    let relay = FakeRelay::start(0).await.unwrap();
    relay.set_heartbeat_ms(1000);
    let fx = fixture();
    let data = tempfile::tempdir().unwrap();
    let (ui, statuses) = ui();
    let cfg = BridgeConfig {
        data_dir: data.path().to_path_buf(),
        api_origin: relay.origin.clone(),
        app_version: "0.1.0".into(),
        device_name: "Test Mac".into(),
        locator: fx.locator.clone(),
    };
    let bridge = Bridge::new(
        cfg,
        DeviceKeyStore::new(Box::new(MemoryTokenStore::default())),
        Arc::new(|| Some("test-session-token".to_string())),
        ui,
    );

    // --- Pairing with the 8-character code (§3.3) ---
    let status = bridge.pair_start(PairMethod::Code).await.unwrap();
    assert_eq!(status.connection, Connection::Pairing);
    let code = status.pairing.clone().unwrap().code;
    assert_eq!(code.len(), 9, "ABCD-EFGH: {code}");
    assert!(status.folders.is_empty(), "starts at No access");
    relay.confirm(&code).unwrap();
    assert!(relay.wait_connected(T).await, "relay never connected");
    assert!(until(T, || bridge.status().connection == Connection::Relay(ConnState::Online { desk_connection: None })).await);
    assert_eq!(relay.auth_ok(), 1);
    let hello = relay.last_hello().unwrap();
    assert_eq!(hello["protocol"], 2);
    for name in super::protocol::RESERVED_V2 {
        let result = relay.command(name, json!({}), T).await.unwrap();
        assert_eq!(result["error"]["code"], "command_disabled", "{name}");
    }
    assert!(bridge.status().folders.is_empty());
    assert_eq!(bridge.status().active_runs, 0);
    assert_eq!(hello["name"], "Test Mac");
    assert_eq!(hello["activeRuns"], json!([]));
    // The relay asks projects.list after hello.ok: empty list = No access.
    let projects = relay.wait_event(T, |e| e["kind"] == "result:projects.list").await.unwrap();
    assert_eq!(projects["payload"]["payload"]["folders"], json!([]));

    // --- Folder allowlist edited only in the Desktop app; the relay sees folders.changed ---
    let folder = bridge.folder_added(&fx.repo).unwrap();
    let changed = relay.wait_event(T, |e| e["name"] == "folders.changed").await.unwrap();
    assert_eq!(changed["payload"]["folders"][0]["path"], fx.repo.to_str().unwrap());

    let request = tempfile::tempdir().unwrap();
    let id = "8a5aeea0-f3a4-40e4-9f02-61604bc7a003";
    let desktop = hello["desktopId"].as_str().unwrap();
    let show = json!({"action":"show","desktopId":desktop,"id":id,"path":request.path().canonicalize().unwrap(),
        "surface":"mobile","createdAt":super::protocol::now_ms()});
    let commit = json!({"action":"commit","desktopId":desktop,"id":id});
    assert_eq!(relay.command("folders.request", show, T).await.unwrap()["ok"], true);
    assert!(bridge.status().folder_request.is_some());
    assert_eq!(relay.command("folders.request", commit.clone(), T).await.unwrap()["ok"], false);
    assert_eq!(bridge.status().folders.len(), 1);
    bridge.answer_folder(desktop, id, true).unwrap();
    assert!(bridge.answer_folder(desktop, id, true).is_err());
    assert_eq!(relay.command("folders.request", commit.clone(), T).await.unwrap()["ok"], true);
    assert_eq!(relay.command("folders.request", commit, T).await.unwrap()["ok"], false);
    assert_eq!(bridge.status().folders.len(), 2);
    bridge.folder_removed(&bridge.status().folders[1].id).unwrap();

    for bad in [json!({"agent":"unknown"}),json!({"agent":"codex","command":"x"}),json!({"agent":"agy","url":"x"})] {
        assert_eq!(relay.command("agents.update", bad, T).await.unwrap()["error"]["code"],"invalid_payload");
    }

    // --- agents.detect ---
    let r = relay.command("agents.detect", json!({}), T).await.unwrap();
    assert_eq!(r["ok"], true);
    let agents = r["payload"]["agents"].as_array().unwrap();
    assert_eq!(agents.len(), 4);
    assert_eq!(agents[0]["agent"], "claude-code");
    assert_eq!(agents[0]["login"], "signed_in");
    assert_eq!(agents[2]["installed"], false);

    // --- closed command list ---
    let r = relay.command("shell.exec", json!({"cmd": "id"}), T).await.unwrap();
    assert_eq!((r["ok"].as_bool(), r["error"]["code"].as_str()), (Some(false), Some("unknown_command")));
    let outside = tempfile::tempdir().unwrap();
    let r = relay.command("session.start", start_payload("run_out", "claude-code", outside.path()), T).await.unwrap();
    assert_eq!(r["error"]["code"], "folder_not_allowed");
    let r = relay.command("session.start", json!({"runId": "run_x"}), T).await.unwrap();
    assert_eq!(r["error"]["code"], "invalid_payload");

    // --- session.start -> stream -> permission -> allow -> done ---
    let r = relay.command("session.start", start_payload("run_c1", "claude-code", &fx.repo), T).await.unwrap();
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!(r["payload"]["branch"], "duckbot/run_c1");
    let perm = relay.wait_event(T, |e| e["name"] == "session.permission" && e["payload"]["runId"] == "run_c1").await.unwrap();
    assert_eq!(perm["payload"]["tool"], "Bash");
    assert_eq!(bridge.folder_removed(&folder.id).unwrap_err().to_string(), "folder in use");
    assert_eq!(bridge.status().folders, vec![folder.clone()]);
    let request_id = perm["payload"]["requestId"].as_str().unwrap().to_string();
    let r = relay
        .command("session.input", json!({"runId": "run_c1", "type": "permission", "requestId": request_id, "decision": "allow"}), T)
        .await
        .unwrap();
    assert_eq!(r["payload"]["accepted"], true);
    let done = relay.wait_event(T, |e| e["name"] == "session.done" && e["payload"]["runId"] == "run_c1").await.unwrap();
    assert_eq!(done["payload"]["status"], "succeeded");
    let streamed: Vec<Value> =
        relay.events().into_iter().filter(|e| e["name"] == "session.event" && e["payload"]["runId"] == "run_c1").collect();
    assert!(streamed.iter().any(|e| e["payload"]["text"] == "Working on it"));
    assert!(streamed.iter().any(|e| e["payload"]["text"] == "allowed"));
    assert!(!serde_json::to_string(&relay.events()).unwrap().contains("sk-int-secret"), "secretEnv leaked");

    // --- usage.snapshot: the complete frame has numbers, reset times and the check time only ---
    write_claude_with_usage(&fx, USAGE_ANSWER);
    let mut chat = start_payload("run_u1", "claude-code", &fx.repo);
    chat["auth"] = json!("local_login");
    chat["secretEnv"] = json!({});
    let r = relay.command("session.start", chat, T).await.unwrap();
    assert_eq!(r["ok"], true, "{r}");
    let mut usage = relay.wait_event(T, |e| e["name"] == "usage.snapshot").await.unwrap();
    assert!(usage["at"].take().as_u64().is_some());
    assert_eq!(
        usage,
        json!({"v": 2, "kind": "event", "name": "usage.snapshot", "at": null, "payload": {
            "agent": "claude-code", "source": "cli", "limits": [
                {"name": "5h", "usedPercent": 42.0, "resetsAt": 1_798_394_400_000u64}, {"name": "7d", "usedPercent": 10.0}
            ]
        }})
    );
    relay.wait_event(T, |e| e["name"] == "session.done" && e["payload"]["runId"] == "run_u1").await.unwrap();
    assert!(!serde_json::to_string(&relay.events()).unwrap().contains("canary"), "vendor data left the Desktop");

    // --- session.cancel one Run (kill switch, ≤ 5 s) ---
    let r = relay.command("session.start", start_payload("run_h1", "codex", &fx.repo), T).await.unwrap();
    assert_eq!(r["ok"], true, "{r}");
    relay.wait_event(T, |e| e["name"] == "session.event" && e["payload"]["runId"] == "run_h1").await.unwrap();
    let t0 = Instant::now();
    let r = relay.command("session.cancel", json!({"runId": "run_h1", "reason": "user"}), T).await.unwrap();
    assert_eq!(r["payload"]["stopped"], json!(["run_h1"]));
    let done = relay.wait_event(T, |e| e["name"] == "session.done" && e["payload"]["runId"] == "run_h1").await.unwrap();
    assert_eq!(done["payload"]["status"], "cancelled");
    assert!(t0.elapsed() < Duration::from_secs(5), "cancel took {:?}", t0.elapsed());

    // --- stop-all from the relay ---
    for id in ["run_a1", "run_a2"] {
        assert_eq!(relay.command("session.start", start_payload(id, "codex", &fx.repo), T).await.unwrap()["ok"], true);
    }
    let t0 = Instant::now();
    let r = relay.command("session.cancel", json!({"all": true, "reason": "pause_all"}), T).await.unwrap();
    assert_eq!(r["payload"]["stopped"].as_array().unwrap().len(), 2);
    for id in ["run_a1", "run_a2"] {
        let d = relay.wait_event(T, |e| e["name"] == "session.done" && e["payload"]["runId"] == id).await.unwrap();
        assert_eq!(d["payload"]["status"], "cancelled");
    }
    assert!(t0.elapsed() < Duration::from_secs(5), "stop-all took {:?}", t0.elapsed());

    // --- tray "Pause all Runs": local stop + sessions.stopped + POST /api/runs/pause-all ---
    assert_eq!(relay.command("session.start", start_payload("run_t1", "codex", &fx.repo), T).await.unwrap()["ok"], true);
    let t0 = Instant::now();
    let (stopped, server, missed) = bridge.pause_all_local().await;
    assert!(t0.elapsed() < Duration::from_secs(5));
    assert_eq!(stopped, vec!["run_t1".to_string()]);
    assert_eq!(server, "ok");
    assert_eq!(missed.computers_not_answered, vec!["Mac mini".to_string()]);
    assert_eq!(relay.pause_all_calls(), 1);
    let ev = relay.wait_event(T, |e| e["name"] == "sessions.stopped").await.unwrap();
    assert_eq!(ev["payload"], json!({"runIds": ["run_t1"], "by": "tray"}));

    // --- heartbeat ---
    assert!(until(Duration::from_secs(4), || relay.pings() >= 1).await, "no ping");

    // --- reconnect after a normal close, with backoff ---
    relay.close(1000);
    assert!(until(Duration::from_secs(5), || relay.auth_ok() >= 2).await, "no reconnect");
    assert!(until(T, || bridge.status().connection == Connection::Relay(ConnState::Online { desk_connection: None })).await);

    #[cfg(target_os = "linux")]
    {
        // Simulate PrepareForSleep without touching the system bus.
        bridge.prepare_for_sleep(true).await;
        let sleep = relay.wait_event(T, |e| e["name"] == "presence.update").await.unwrap();
        assert_eq!(sleep["payload"]["state"], "asleep");
        bridge.prepare_for_sleep(false).await;
        assert!(until(T, || relay.auth_ok() >= 3).await);
        assert!(relay.wait_event(T, |e| e["name"] == "presence.update" && e["payload"]["state"] == "online").await.is_some());
    }

    for _ in 0..2 {
        let result = relay.command("folders.remove", json!({"path": folder.path}), T).await.unwrap();
        assert_eq!(result["payload"]["folders"], json!([]));
        assert!(bridge.status().folders.is_empty());
        assert!(fx.repo.is_dir());
    }
    bridge.folder_added(&fx.repo).unwrap();

    // --- revoke: stop, wipe the key and the folder list, show Pair again ---
    assert!(!bridge.status().folders.is_empty());
    relay.revoke();
    assert!(until(T, || bridge.status().connection == Connection::Relay(ConnState::Revoked)).await);
    assert!(!bridge.status().paired);
    assert!(!bridge.has_device_key());
    assert!(until(T, || bridge.status().folders.is_empty()).await, "revoke returns to No access");
    assert!(statuses.lock().unwrap().iter().any(|s| s.connection == Connection::Relay(ConnState::Online { desk_connection: None })));
    // Every event the daemon sent matches the envelope.
    for e in relay.events().iter().filter(|e| e["kind"] == "event") {
        assert_eq!(e["v"], 2);
        assert!(e["at"].as_u64().is_some());
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn automatic_pairing_and_unpair() {
    let relay = FakeRelay::start(0).await.unwrap();
    relay.use_version_one();
    let fx = fixture();
    let data = tempfile::tempdir().unwrap();
    let (ui, _) = ui();
    let cfg = BridgeConfig {
        data_dir: data.path().to_path_buf(),
        api_origin: relay.origin.clone(),
        app_version: "0.1.0".into(),
        device_name: "Test Mac".into(),
        locator: fx.locator.clone(),
    };
    let bridge = Bridge::new(cfg, DeviceKeyStore::new(Box::new(MemoryTokenStore::default())), Arc::new(|| Some("t".into())), ui);
    let status = bridge.pair_start(PairMethod::Auto).await.unwrap();
    assert!(status.paired);
    assert!(relay.wait_connected(T).await);
    assert_eq!(relay.last_hello().unwrap()["protocol"], 1);
    bridge.folder_added(&fx.repo).unwrap();
    let result = relay.command("folders.remove", json!({"path":fx.repo}), T).await.unwrap();
    assert_eq!(result["error"]["code"], "unknown_command");
    assert_eq!(bridge.status().folders.len(), 1);
    let status = bridge.unpair().await.unwrap();
    assert!(!status.paired);
    assert!(status.folders.is_empty(), "unpair returns to No access");
    assert!(!bridge.has_device_key());
    assert!(until(T, || !relay.connected()).await);
    assert!(until(T, || bridge.status().connection == Connection::Unpaired).await, "{:?}", bridge.status().connection);
}

/// A Keychain that does not answer for the first reads, as after `Open at login`.
struct LockedStore {
    inner: Arc<MemoryTokenStore>,
    locked_reads: std::sync::atomic::AtomicU32,
}

impl TokenStore for LockedStore {
    fn get(&self) -> Result<Option<String>, StoreError> {
        use std::sync::atomic::Ordering::SeqCst;
        if self.locked_reads.fetch_update(SeqCst, SeqCst, |n| n.checked_sub(1)).is_ok() {
            return Err(StoreError::Backend("no storage access".into()));
        }
        self.inner.get()
    }
    fn set(&self, token: &str) -> Result<(), StoreError> {
        self.inner.set(token)
    }
    fn clear(&self) -> Result<(), StoreError> {
        self.inner.clear()
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn connects_again_after_a_login_with_a_locked_keychain() {
    let relay = FakeRelay::start(0).await.unwrap();
    let fx = fixture();
    let data = tempfile::tempdir().unwrap();
    let keychain = Arc::new(MemoryTokenStore::default());
    let start = |locked_reads: u32| {
        let cfg = BridgeConfig {
            data_dir: data.path().to_path_buf(),
            api_origin: relay.origin.clone(),
            app_version: "0.1.0".into(),
            device_name: "Test Mac".into(),
            locator: fx.locator.clone(),
        };
        let store = LockedStore { inner: keychain.clone(), locked_reads: locked_reads.into() };
        Bridge::new(cfg, DeviceKeyStore::new(Box::new(store)), Arc::new(|| Some("t".into())), ui().0)
    };
    let first = start(0);
    let desktop_id = first.pair_start(PairMethod::Auto).await.unwrap().desktop_id;
    assert!(desktop_id.is_some());
    assert!(until(T, || first.status().connection == Connection::Relay(ConnState::Online { desk_connection: None })).await);

    let folder = first.folder_added(&fx.repo).unwrap();

    // The Desktop restarts. The first read of the Keychain fails.
    let second = start(1);
    second.resume().await;
    assert_eq!(second.status().desktop_id, desktop_id, "the Pairing stays");
    assert_eq!(second.status().folders, vec![folder]);
    assert!(until(T, || second.status().connection == Connection::Relay(ConnState::Online { desk_connection: None })).await);
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
#[tokio::test]
async fn desktop_upgrade_ignores_legacy_and_other_server_pairings() {
    let data = tempfile::tempdir().unwrap();
    let relay = FakeRelay::start(0).await.unwrap();
    let other = data.path().join(crate::server_scope("https://other.example"));
    std::fs::create_dir_all(&other).unwrap();
    for dir in [data.path(), other.as_path()] {
        std::fs::write(dir.join("bridge.json"), r#"{"desktopId":"dsk_0123456789abcdefghijklmnop"}"#).unwrap();
    }
    // Even with a key, neither file can start a relay on this server.
    let keys = DeviceKeyStore::new(Box::new(MemoryTokenStore::default()));
    keys.load_or_create().unwrap();
    let bridge = Bridge::new(
        BridgeConfig {
            data_dir: data.path().to_owned(),
            api_origin: relay.origin.clone(),
            app_version: "0.1.0".into(),
            device_name: "Linux".into(),
            locator: super::agents::AgentLocator::from_env(),
        },
        keys,
        Arc::new(|| None),
        ui().0,
    );
    bridge.resume().await;
    assert!(!bridge.status().paired);
    assert_eq!(bridge.status().connection, Connection::Unpaired);
    assert_eq!(relay.auth_ok(), 0);
}
