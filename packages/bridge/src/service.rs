//! The Bridge service: owns the device key, Pairing, the folder allowlist, the runner and the
//! relay task, and answers relay commands. Independent of Tauri (tests drive it directly);
//! `bridge::install` wires it to the app (tray, notifications, SPA events).

use std::path::PathBuf;
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::{mpsc, oneshot, watch};

use super::agents::{self, AgentLocator};
use super::folder_request::{Command as FolderCommand, Pending, Question};
use super::folders::{AllowedFolder, FolderAllowlist, FolderError};
use super::pairing::{display_code, DeviceKey, DeviceKeyStore, KeyError};
use super::protocol::{
    self, events, expect_empty_object, now_ms, BridgeError, CancelReason, ErrorCode, RelayCommand, SessionCancel,
    SessionInput, SessionStart,
};
use super::relay::{self, CommandHandler, ConnState, Control, RelayConfig};
use super::runner::{Runner, RunnerOut, SessionInfo, Sink};

/// Events to the Desktop UI (tray, notifications, SPA).
#[derive(Debug, Clone)]
pub enum UiEvent {
    Status(BridgeStatus),
    DeskChanged,
    /// Sessions list changed, or one session produced an event (`name`, `payload`).
    Session { sessions: Vec<SessionInfo>, event: Option<(String, Value)> },
    RunStarted(SessionInfo),
}

pub type UiSink = Arc<dyn Fn(UiEvent) + Send + Sync>;
pub type TokenFn = Arc<dyn Fn() -> Option<String> + Send + Sync>;

/// Part of the `POST /api/runs/pause-all` answer. An older server sends neither list.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NotAnswered {
    pub computers_not_answered: Vec<String>,
    pub bots_not_answered: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PairingCode {
    /// `ABCD-2345`
    pub code: String,
    pub expires_at: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", tag = "state")]
pub enum Connection {
    Unpaired,
    Pairing,
    #[serde(untagged)]
    Relay(ConnState),
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BridgeStatus {
    pub paired: bool,
    pub desktop_id: Option<String>,
    pub device_name: String,
    pub connection: Connection,
    pub pairing: Option<PairingCode>,
    /// Short English text for the last Pairing problem (no secret, no server body).
    pub pairing_error: Option<String>,
    pub folders: Vec<AllowedFolder>,
    pub folder_request: Option<Question>,
    pub active_runs: usize,
    pub api_origin: String,
    /// Highest local version. The relay reports the version of the current connection.
    pub protocol: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum PairMethod {
    /// Automatic Pairing with the signed-in session (§3.2), else the code.
    #[default]
    Auto,
    /// 8-character Pairing code (§3.3).
    Code,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Persisted {
    desktop_id: Option<String>,
}

/// First wait before the next read of a Keychain that does not answer. Each wait is two times longer.
const KEYCHAIN_RETRY: Duration = Duration::from_secs(1);
/// Eight minutes in total. The longer waits keep the Keychain question of the system rare.
const KEYCHAIN_RETRIES: u32 = 9;

pub struct BridgeConfig {
    pub data_dir: PathBuf,
    pub api_origin: String,
    pub app_version: String,
    pub device_name: String,
    pub locator: AgentLocator,
}

struct RelayHandle {
    control: mpsc::UnboundedSender<Control>,
}

struct PairingTask {
    code: PairingCode,
    cancel: Option<oneshot::Sender<()>>,
}

pub struct Bridge {
    server: Option<Arc<dyn CommandHandler>>,
    cfg: BridgeConfig,
    keys: DeviceKeyStore,
    token: TokenFn,
    http: reqwest::Client,
    pub folders: Arc<FolderAllowlist>,
    request: Mutex<Option<Pending>>,
    runner: Mutex<Option<Arc<Runner>>>,
    ui: UiSink,
    outbox: Mutex<Option<mpsc::Sender<relay::QueuedEvent>>>,
    relay: Mutex<Option<RelayHandle>>,
    conn: Mutex<Connection>,
    pairing: Mutex<Option<PairingTask>>,
    pairing_error: Mutex<Option<String>>,
    persisted: Mutex<Persisted>,
}

/// `POST /api/desktops` and `/api/desktops/pairing` body.
fn pair_body(key: &DeviceKey, cfg: &BridgeConfig) -> Value {
    json!({
        "publicKey": key.public_key_b64url(),
        "name": protocol::truncate(&cfg.device_name, 80),
        "platform": std::env::consts::OS,
        "appVersion": protocol::truncate(&cfg.app_version, 40),
    })
}

impl Bridge {
    pub fn new(cfg: BridgeConfig, keys: DeviceKeyStore, token: TokenFn, ui: UiSink) -> Arc<Self> {
        Self::build(cfg, keys, token, ui, None)
    }

    /// No vendor process or folder approval may run under the key owner.
    pub fn server(cfg: BridgeConfig, keys: DeviceKeyStore, runs: Arc<dyn CommandHandler>) -> Arc<Self> {
        Self::build(cfg, keys, Arc::new(|| None), Arc::new(|_| {}), Some(runs))
    }

    fn build(mut cfg: BridgeConfig, keys: DeviceKeyStore, token: TokenFn, ui: UiSink, server: Option<Arc<dyn CommandHandler>>) -> Arc<Self> {
        if cfg!(any(target_os = "linux", target_os = "macos")) {
            cfg.data_dir.push(crate::server_scope(&cfg.api_origin));
        }
        let folders = Arc::new(FolderAllowlist::load(cfg.data_dir.join("bridge-folders.json")));
        let persisted = std::fs::read(cfg.data_dir.join("bridge.json"))
            .ok()
            .and_then(|b| serde_json::from_slice::<Persisted>(&b).ok())
            .filter(|p| p.desktop_id.as_deref().is_none_or(protocol::is_desktop_id))
            .unwrap_or_default();
        let http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(15))
            .build()
            .expect("http client");
        let bridge = Arc::new(Self {
            server,
            cfg,
            keys,
            token,
            http,
            folders,
            request: Mutex::new(None),
            runner: Mutex::new(None),
            ui,
            outbox: Mutex::new(None),
            relay: Mutex::new(None),
            conn: Mutex::new(Connection::Unpaired),
            pairing: Mutex::new(None),
            pairing_error: Mutex::new(None),
            persisted: Mutex::new(persisted),
        });
        let weak = Arc::downgrade(&bridge);
        let sink: Sink = Arc::new(move |out| {
            if let Some(b) = weak.upgrade() {
                b.on_runner(out);
            }
        });
        *bridge.runner.lock().unwrap() = Some(Runner::for_server(
            bridge.cfg.locator.clone(),
            bridge.folders.clone(),
            sink,
            &bridge.cfg.api_origin,
        ));
        bridge
    }

    pub fn has_device_key(&self) -> bool {
        matches!(self.keys.load(), Ok(Some(_)))
    }

    pub fn runner(&self) -> Arc<Runner> {
        self.runner.lock().unwrap().clone().expect("runner")
    }

    fn on_runner(&self, out: RunnerOut) {
        match out {
            RunnerOut::Relay { name, payload } => {
                self.send_event(name, payload.clone());
                (self.ui)(UiEvent::Session { sessions: self.runner().list(), event: Some((name.to_string(), payload)) });
            }
            // Only the relay gets the limits. Usage reads them from the server.
            RunnerOut::Usage(snapshot) => {
                if let Ok(payload) = serde_json::to_value(snapshot) {
                    self.send_event(events::USAGE_SNAPSHOT, payload);
                }
            }
            RunnerOut::Started(info) => (self.ui)(UiEvent::RunStarted(info)),
            RunnerOut::SessionsChanged => {
                (self.ui)(UiEvent::Session { sessions: self.runner().list(), event: None });
                self.emit_status();
            }
        }
    }

    /// Queue a daemon event for the relay. Dropped when not paired, or when the queue is full.
    pub fn send_event(&self, name: &str, payload: Value) {
        if let Some(tx) = self.outbox.lock().unwrap().as_ref() {
            let _ = tx.try_send(relay::QueuedEvent { name: name.into(), payload, at: now_ms() });
        }
    }

    pub fn status(&self) -> BridgeStatus {
        let desktop_id = self.persisted.lock().unwrap().desktop_id.clone();
        BridgeStatus {
            paired: desktop_id.is_some(),
            desktop_id,
            device_name: self.cfg.device_name.clone(),
            connection: self.conn.lock().unwrap().clone(),
            pairing: self.pairing.lock().unwrap().as_ref().map(|p| p.code.clone()),
            pairing_error: self.pairing_error.lock().unwrap().clone(),
            folders: self.folders.list(),
            folder_request: self.request.lock().unwrap().as_ref().filter(|p| !p.armed).map(|p| p.question.clone()),
            active_runs: self.runner().list().len(),
            api_origin: self.cfg.api_origin.clone(),
            protocol: protocol::PROTOCOL_VERSION,
        }
    }

    fn emit_status(&self) {
        (self.ui)(UiEvent::Status(self.status()));
    }

    fn set_conn(&self, c: Connection) {
        if !matches!(&c, Connection::Relay(ConnState::Online { .. })) {
            self.request.lock().unwrap().take();
        }
        *self.conn.lock().unwrap() = c;
        self.emit_status();
    }

    fn save(&self) {
        let body = serde_json::to_vec_pretty(&*self.persisted.lock().unwrap()).unwrap_or_default();
        let _ = std::fs::create_dir_all(&self.cfg.data_dir);
        let _ = std::fs::write(self.cfg.data_dir.join("bridge.json"), body);
    }

    /// App start: reconnect if this Desktop is already paired and still has its key.
    ///
    /// After `Open at login`, the Keychain can still be locked or not ready. That is not a removed
    /// key: this reads it again for some time, and the Pairing stays for the next start.
    pub async fn resume(self: &Arc<Self>) {
        let mut tries = 0;
        let (id, key) = loop {
            // Pairing or Unpair during the wait has its own connection state.
            if self.relay.lock().unwrap().is_some() || self.pairing.lock().unwrap().is_some() {
                return;
            }
            let id = self.persisted.lock().unwrap().desktop_id.clone();
            match self.keys.load() {
                Err(KeyError::Store(_)) if id.is_some() => {
                    if tries == KEYCHAIN_RETRIES {
                        return self.set_conn(Connection::Relay(ConnState::Stopped));
                    }
                    self.set_conn(Connection::Relay(ConnState::Connecting));
                    tokio::time::sleep(KEYCHAIN_RETRY * 2u32.pow(tries)).await;
                    tries += 1;
                }
                key => break (id, key),
            }
        };
        match (id, key) {
            (Some(id), Ok(Some(key))) => self.start_relay(id, key),
            (Some(_), _) => {
                // Paired id without a key: the key was removed; the User must pair again.
                self.persisted.lock().unwrap().desktop_id = None;
                self.save();
                self.set_conn(Connection::Unpaired);
            }
            _ => self.set_conn(Connection::Unpaired),
        }
    }

    fn start_relay(self: &Arc<Self>, desktop_id: String, key: DeviceKey) {
        let Some(url) = relay::relay_url(&self.cfg.api_origin, &desktop_id) else {
            *self.pairing_error.lock().unwrap() = Some("The API origin is not https".into());
            return self.set_conn(Connection::Unpaired);
        };
        self.stop_relay();
        self.set_conn(Connection::Relay(ConnState::Connecting));
        let (out_tx, out_rx) = mpsc::channel(4096);
        let (ctl_tx, ctl_rx) = mpsc::unbounded_channel();
        let (st_tx, mut st_rx) = watch::channel(ConnState::Connecting);
        *self.outbox.lock().unwrap() = Some(out_tx);
        *self.relay.lock().unwrap() = Some(RelayHandle { control: ctl_tx });
        let cfg = RelayConfig {
            url,
            desktop_id,
            app_version: self.cfg.app_version.clone(),
            name: Some(self.cfg.device_name.clone()),
        };
        let handler = self.clone();
        let me = self.clone();
        tokio::spawn(async move {
            let watcher = {
                let me = me.clone();
                tokio::spawn(async move {
                    while st_rx.changed().await.is_ok() {
                        let state = st_rx.borrow().clone();
                        // Terminal states become visible after cleanup in on_relay_end.
                        if !state.is_terminal() {
                            me.set_conn(Connection::Relay(state));
                        }
                    }
                })
            };
            // Only a paired Desktop needs a logind delay lock.
            #[cfg(target_os = "linux")]
            let power = (!cfg!(test)).then(|| tokio::spawn(super::sleep::watch(me.clone())));
            let end = relay::run(cfg, Arc::new(key), handler, out_rx, ctl_rx, st_tx).await;
            #[cfg(target_os = "linux")]
            if let Some(task) = power {
                task.abort();
            }
            watcher.abort();
            me.on_relay_end(end).await;
        });
    }

    async fn on_relay_end(self: &Arc<Self>, end: ConnState) {
        match end {
            ConnState::Revoked => {
                // §4.3 4403: stop Runs, delete the device key and the folder list, show "Pair again".
                // The next Pairing starts at `No access`, as after Unpair.
                self.request.lock().unwrap().take();
                if let Some(server) = &self.server {
                    let _ = server.clone().handle(RelayCommand::SessionCancel, json!({"all":true,"reason":"revoked"})).await;
                }
                self.runner().stop_all(CancelReason::Revoked).await;
                let _ = self.keys.wipe();
                let _ = self.folders.clear();
                self.persisted.lock().unwrap().desktop_id = None;
                self.save();
                *self.outbox.lock().unwrap() = None;
                self.set_conn(Connection::Relay(ConnState::Revoked));
            }
            ConnState::PairAgain => {
                self.persisted.lock().unwrap().desktop_id = None;
                self.save();
                *self.outbox.lock().unwrap() = None;
                self.set_conn(Connection::Relay(ConnState::PairAgain));
            }
            // Unpair stopped the relay on purpose: show `unpaired`, not `stopped`.
            _ if self.persisted.lock().unwrap().desktop_id.is_none() => self.set_conn(Connection::Unpaired),
            other => self.set_conn(Connection::Relay(other)),
        }
    }

    fn stop_relay(&self) {
        if let Some(h) = self.relay.lock().unwrap().take() {
            let _ = h.control.send(Control::Stop);
        }
        *self.outbox.lock().unwrap() = None;
    }

    #[cfg(target_os = "linux")]
    pub(super) async fn prepare_for_sleep(&self, sleeping: bool) {
        if !sleeping {
            return self.reconnect_now();
        }
        let (done, sent) = oneshot::channel();
        {
            let relay = self.relay.lock().unwrap();
            let Some(handle) = relay.as_ref() else { return };
            if handle.control.send(Control::Sleep(done)).is_err() {
                return;
            }
        }
        // The relay acknowledges the flush. Never hold up logind for a slow connection.
        let _ = tokio::time::timeout(Duration::from_secs(1), sent).await;
    }

    /// Drop the socket and dial again now (system wake).
    pub fn reconnect_now(&self) {
        if let Some(h) = self.relay.lock().unwrap().as_ref() {
            let _ = h.control.send(Control::Reconnect);
        }
    }

    fn paired(self: &Arc<Self>, desktop_id: String, key: DeviceKey) {
        *self.pairing.lock().unwrap() = None;
        *self.pairing_error.lock().unwrap() = None;
        self.persisted.lock().unwrap().desktop_id = Some(desktop_id.clone());
        self.save();
        self.start_relay(desktop_id, key);
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.cfg.api_origin, path)
    }

    /// Start Pairing (§3.2 automatic, §3.3 code fallback). Returns the new status.
    pub async fn pair_start(self: &Arc<Self>, method: PairMethod) -> Result<BridgeStatus, String> {
        if self.persisted.lock().unwrap().desktop_id.is_some() {
            return Ok(self.status());
        }
        self.pair_cancel();
        *self.pairing_error.lock().unwrap() = None;
        let key = self.keys.load_or_create().map_err(|e| e.to_string())?;
        if method == PairMethod::Auto {
            if let Some(token) = (self.token)() {
                let res = self.http.post(self.url("/api/desktops")).bearer_auth(token).json(&pair_body(&key, &self.cfg)).send().await;
                match res {
                    Ok(r) if r.status().is_success() => {
                        let body: Value = r.json().await.map_err(|_| "Pairing answer was not JSON".to_string())?;
                        let id = body.get("desktopId").and_then(Value::as_str).filter(|id| protocol::is_desktop_id(id));
                        let id = id.ok_or("Pairing answer had no desktopId")?.to_string();
                        self.paired(id, key);
                        return Ok(self.status());
                    }
                    // Signed out or expired session: fall back to the code.
                    Ok(r) if r.status().as_u16() == 401 => {}
                    Ok(r) => return Err(format!("Pairing failed (HTTP {})", r.status().as_u16())),
                    Err(_) => return Err("Duck Bot is not reachable".into()),
                }
            }
        }
        self.pair_with_code(key).await
    }

    async fn pair_with_code(self: &Arc<Self>, key: DeviceKey) -> Result<BridgeStatus, String> {
        let res = self.http.post(self.url("/api/desktops/pairing")).json(&pair_body(&key, &self.cfg)).send().await;
        let r = res.map_err(|_| "Duck Bot is not reachable".to_string())?;
        if !r.status().is_success() {
            return Err(format!("Pairing failed (HTTP {})", r.status().as_u16()));
        }
        let body: Value = r.json().await.map_err(|_| "Pairing answer was not JSON".to_string())?;
        let pairing_id = body.get("pairingId").and_then(Value::as_str).ok_or("Pairing answer had no pairingId")?.to_string();
        let code = body.get("code").and_then(Value::as_str).ok_or("Pairing answer had no code")?;
        let expires_at = body.get("expiresAt").and_then(Value::as_u64).unwrap_or(now_ms() + 600_000);
        let poll_ms = body.get("pollAfterMs").and_then(Value::as_u64).unwrap_or(2000).clamp(500, 30_000);
        if !pairing_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') || pairing_id.len() > 100 {
            return Err("Pairing answer had a bad pairingId".into());
        }
        let (cancel_tx, mut cancel_rx) = oneshot::channel();
        *self.pairing.lock().unwrap() =
            Some(PairingTask { code: PairingCode { code: display_code(code), expires_at }, cancel: Some(cancel_tx) });
        self.set_conn(Connection::Pairing);

        let me = self.clone();
        tokio::spawn(async move {
            let url = me.url(&format!("/api/desktops/pairing/{pairing_id}"));
            loop {
                tokio::select! {
                    _ = tokio::time::sleep(Duration::from_millis(poll_ms)) => {}
                    _ = &mut cancel_rx => return,
                }
                if now_ms() > expires_at + 5_000 {
                    me.pairing_failed("The Pairing code expired");
                    return;
                }
                let Ok(r) = me.http.get(&url).send().await else { continue };
                let Ok(body) = r.json::<Value>().await else { continue };
                match body.get("status").and_then(Value::as_str) {
                    Some("paired") => {
                        let Some(id) = body.get("desktopId").and_then(Value::as_str).filter(|id| protocol::is_desktop_id(id)) else {
                            me.pairing_failed("Pairing answer had no desktopId");
                            return;
                        };
                        me.paired(id.to_string(), key);
                        return;
                    }
                    Some("expired") => {
                        me.pairing_failed("The Pairing code expired");
                        return;
                    }
                    _ => {}
                }
            }
        });
        Ok(self.status())
    }

    fn pairing_failed(&self, why: &str) {
        *self.pairing.lock().unwrap() = None;
        *self.pairing_error.lock().unwrap() = Some(why.into());
        self.set_conn(Connection::Unpaired);
    }

    pub fn pair_cancel(&self) {
        if let Some(mut p) = self.pairing.lock().unwrap().take() {
            if let Some(tx) = p.cancel.take() {
                let _ = tx.send(());
            }
        }
        if *self.conn.lock().unwrap() == Connection::Pairing {
            *self.conn.lock().unwrap() = Connection::Unpaired;
        }
        self.emit_status();
    }

    /// Unpair: stop every Run, close the relay, tell the server (best effort), wipe the device
    /// key and the folder list. The next Pairing starts at `No access` with a new key.
    pub async fn unpair(self: &Arc<Self>) -> Result<BridgeStatus, String> {
        self.pair_cancel();
        self.request.lock().unwrap().take();
        self.runner().stop_all(CancelReason::Revoked).await;
        self.stop_relay();
        let id = self.persisted.lock().unwrap().desktop_id.take();
        self.save();
        if let (Some(id), Some(token)) = (id, (self.token)()) {
            let _ = self.http.delete(self.url(&format!("/api/desktops/{id}"))).bearer_auth(token).send().await;
        }
        self.keys.wipe().map_err(|e| e.to_string())?;
        self.folders.clear().map_err(|e| e.to_string())?;
        self.set_conn(Connection::Unpaired);
        Ok(self.status())
    }

    pub fn answer_folder(&self, desktop: &str, id: &str, allow: bool) -> Result<(), String> {
        let stale = "Folder request expired";
        {
            let paired = self.persisted.lock().unwrap();
            if paired.desktop_id.as_deref() != Some(desktop) { return Err(stale.into()); }
            let mut slot = self.request.lock().unwrap();
            let pending = slot.as_mut().filter(|p| !p.armed && p.current(desktop, id, now_ms())).ok_or(stale)?;
            if allow { pending.armed = true; } else { slot.take(); }
        }
        self.send_event("folders.answer", json!({"id":id, "allow":allow}));
        self.emit_status();
        Ok(())
    }

    fn folder_command(&self, payload: Value) -> Result<Value, BridgeError> {
        let denied = || BridgeError::new(ErrorCode::FolderNotAllowed, "Check the request on Desktop");
        let command: FolderCommand = serde_json::from_value(payload).map_err(|_| denied())?;
        let paired = self.persisted.lock().unwrap();
        let desktop = paired.desktop_id.as_deref().ok_or_else(denied)?;
        let mut slot = self.request.lock().unwrap();
        match command {
            FolderCommand::Show { desktop_id, id, path, surface, created_at } => {
                if desktop_id != desktop { return Err(denied()); }
                let question = Question { id: id.clone(), path, surface, created_at };
                let pending = Pending::new(desktop_id, question, &self.folders, now_ms()).ok_or_else(denied)?;
                let ready = pending.armed;
                *slot = Some(pending);
                if ready { self.send_event("folders.answer", json!({"id":id,"allow":true})); }
            }
            FolderCommand::Cancel { desktop_id, id } => {
                if desktop_id != desktop { return Err(denied()); }
                if slot.as_ref().is_some_and(|p| p.question.id == id) { slot.take(); }
            }
            FolderCommand::Commit { desktop_id, id } => {
                if desktop_id != desktop || !slot.as_ref().is_some_and(|p| p.armed && p.current(desktop, &id, now_ms())) {
                    return Err(denied());
                }
                if !slot.take().unwrap().grant(&self.folders) { return Err(denied()); }
                self.send_event(events::FOLDERS_CHANGED, self.projects_payload());
            }
        }
        drop(slot);
        drop(paired);
        self.emit_status();
        Ok(self.projects_payload())
    }

    pub fn projects_payload(&self) -> Value {
        let (entries, updated_at) = self.folders.snapshot();
        let folders: Vec<Value> = entries.iter().map(|f| {
            let mut value = json!({ "path": f.path, "name": f.name });
            if let Some(root) = f.parent.as_ref().and_then(|id| entries.iter().find(|p| &p.id == id)) {
                value["inheritedFrom"] = json!(root.path);
            }
            value
        }).collect();
        json!({ "canRequest": self.server.is_none(), "canRemove": true, "folders": folders, "updatedAt": updated_at })
    }

    /// Add a folder picked in the native picker. Never called with a path from the relay.
    pub fn folder_added(&self, path: &std::path::Path) -> Result<AllowedFolder, FolderError> {
        let folder = self.folders.add(path)?;
        self.send_event(events::FOLDERS_CHANGED, self.projects_payload());
        self.emit_status();
        Ok(folder)
    }

    pub fn folder_removed(&self, id: &str) -> Result<bool, FolderError> {
        let removed = self.runner().remove_folder(id)?;
        if removed {
            self.runner().stop_revoked();
            self.send_event(events::FOLDERS_CHANGED, self.projects_payload());
            self.emit_status();
        }
        Ok(removed)
    }

    /// Tray "Pause all Runs": stop every local Run (≤ 5 s), tell the relay, and call the server
    /// kill switch `POST /api/runs/pause-all` with the Desktop session (best effort).
    pub async fn pause_all_local(self: &Arc<Self>) -> (Vec<String>, &'static str, NotAnswered) {
        let runner = self.runner();
        let stop = runner.stop_all(CancelReason::PauseAll);
        let server = async {
            let none = NotAnswered::default;
            let Some(token) = (self.token)() else { return ("signed_out", none()) };
            match self.http.post(self.url("/api/runs/pause-all")).bearer_auth(token).send().await {
                Ok(r) if r.status().is_success() => match r.json::<NotAnswered>().await {
                    Ok(missed) => ("ok", missed),
                    Err(_) => ("failed", none()),
                },
                Ok(r) if r.status().as_u16() == 401 => ("signed_out", none()),
                Ok(r) if r.status().as_u16() == 404 => ("not_available", none()),
                Ok(_) => ("failed", none()),
                Err(_) => ("unreachable", none()),
            }
        };
        let (stopped, (server, missed)) = tokio::join!(stop, server);
        if !stopped.is_empty() {
            self.send_event(events::SESSIONS_STOPPED, json!({ "runIds": stopped, "by": "tray" }));
        }
        (stopped, server, missed)
    }

    async fn dispatch(self: Arc<Self>, command: RelayCommand, payload: Value) -> Result<Value, BridgeError> {
        if let Some(server) = &self.server {
            if command != RelayCommand::ProjectsList {
                return server.clone().handle(command, payload).await;
            }
        }
        match command {
            RelayCommand::AgentsUpdate => {
                #[derive(serde::Deserialize)]
                #[serde(deny_unknown_fields)]
                struct Update { agent: super::protocol::Agent }
                let request: Update = serde_json::from_value(payload)
                    .map_err(|_| BridgeError::new(ErrorCode::InvalidPayload, "Expected a Coding Agent"))?;
                self.runner().update(request.agent).await
            }
            RelayCommand::AgentsDetect => {
                expect_empty_object(&payload)?;
                let agents = agents::detect_all(self.runner().locator()).await;
                Ok(json!({ "agents": agents }))
            }
            RelayCommand::FoldersRequest => self.folder_command(payload),
            RelayCommand::FoldersRemove => {
                let path = payload.get("path").and_then(Value::as_str)
                    .filter(|p| !p.is_empty() && payload.as_object().is_some_and(|o| o.len() == 1))
                    .ok_or_else(|| BridgeError::new(ErrorCode::InvalidPayload, "Expected an allowed folder"))?;
                if let Some(folder) = self.folders.list().iter().find(|f| f.path == path) {
                    self.folder_removed(&folder.id).map_err(|_| BridgeError::new(ErrorCode::SessionBusy, "Cannot remove folder"))?;
                }
                Ok(self.projects_payload())
            }
            RelayCommand::ProjectsList => {
                expect_empty_object(&payload)?;
                Ok(self.projects_payload())
            }
            RelayCommand::SessionStart => {
                let start = SessionStart::parse(payload)?;
                self.runner().start(start).await
            }
            RelayCommand::SessionInput => self.runner().input(SessionInput::parse(payload)?).await,
            RelayCommand::SessionCancel => {
                let runner = self.runner();
                // Signal now and answer at once; `session.done` (`cancelled`) follows per Run.
                let stopped: Vec<String> = match SessionCancel::parse(payload)? {
                    SessionCancel::One { run_id, reason } => {
                        if runner.signal_stop(&run_id, reason) { vec![run_id] } else { vec![] }
                    }
                    SessionCancel::All { reason } => {
                        runner.stoppable_run_ids().into_iter().filter(|id| runner.signal_stop(id, reason)).collect()
                    }
                };
                Ok(json!({ "stopped": stopped }))
            }
        }
    }
}

impl CommandHandler for Bridge {
    fn desk_changed(&self) {
        (self.ui)(UiEvent::DeskChanged);
    }

    fn handle(
        self: Arc<Self>,
        command: RelayCommand,
        payload: Value,
    ) -> Pin<Box<dyn std::future::Future<Output = Result<Value, BridgeError>> + Send>> {
        Box::pin(async move {
            let fut = self.dispatch(command, payload);
            // A panic in a handler must still give exactly one result.
            match tokio::spawn(fut).await {
                Ok(r) => r,
                Err(_) => Err(BridgeError::new(ErrorCode::Internal, "internal error")),
            }
        })
    }

    fn active_runs(&self) -> Vec<String> {
        self.server.as_ref().map_or_else(|| self.runner().active_run_ids(), |s| s.active_runs())
    }
}
