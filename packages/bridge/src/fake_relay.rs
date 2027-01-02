//! Local fake of the server side of the Bridge (tests and the manual proof only; feature
//! `fake-relay`). Speaks protocol v2: Pairing HTTP routes (§3), the relay WebSocket with the
//! Ed25519 challenge (§4), commands, results, events, ping/pong, revoke. Plain HTTP on
//! 127.0.0.1, which the daemon accepts only for a loopback API origin.
//!
//! Control routes for scripts (fake only): `POST /fake/command {name,payload}` -> result,
//! `GET /fake/events`, `POST /fake/confirm {code}`, `POST /fake/revoke`, `GET /fake/state`.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, oneshot, Notify};
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::Message;

use super::pairing::verify_b64url;
use super::protocol::challenge_message;

const ALPHABET: &[u8] = b"23456789ABCDEFGHJKMNPQRSTUVWXYZ";

#[derive(Default)]
struct Inner {
    /// desktopId -> public key
    desktops: Mutex<HashMap<String, String>>,
    /// pairingId -> (code, publicKey, Some(desktopId) once confirmed)
    pairings: Mutex<HashMap<String, (String, String, Option<String>)>>,
    conn: Mutex<Option<mpsc::UnboundedSender<Message>>>,
    results: Mutex<HashMap<String, oneshot::Sender<Value>>>,
    events: Mutex<Vec<Value>>,
    notify: Notify,
    next: AtomicU64,
    pings: AtomicU64,
    auth_ok: AtomicU64,
    auth_failed: AtomicU64,
    pause_all_calls: AtomicU64,
    hello: Mutex<Option<Value>>,
    legacy: std::sync::atomic::AtomicBool,
    heartbeat_ms: AtomicU64,
}

#[derive(Clone)]
pub struct FakeRelay {
    inner: Arc<Inner>,
    pub origin: String,
}

fn random_id(prefix: &str, len: usize, alphabet: &[u8]) -> String {
    let mut bytes = vec![0u8; len];
    getrandom::fill(&mut bytes).unwrap();
    let s: String = bytes.iter().map(|b| alphabet[*b as usize % alphabet.len()] as char).collect();
    format!("{prefix}{s}")
}

fn nonce() -> String {
    use base64::Engine;
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).unwrap();
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(b)
}

impl FakeRelay {
    /// Listen on `127.0.0.1:port` (0 = any free port).
    pub async fn start(port: u16) -> std::io::Result<Self> {
        let listener = TcpListener::bind(("127.0.0.1", port)).await?;
        let origin = format!("http://127.0.0.1:{}", listener.local_addr()?.port());
        let inner = Arc::new(Inner::default());
        inner.heartbeat_ms.store(30_000, Ordering::SeqCst);
        let relay = Self { inner, origin };
        let me = relay.clone();
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                let me = me.clone();
                tokio::spawn(async move { me.serve(stream).await });
            }
        });
        Ok(relay)
    }

    pub fn use_version_one(&self) {
        self.inner.legacy.store(true, Ordering::SeqCst);
    }
    fn version(&self) -> u32 {
        if self.inner.legacy.load(Ordering::SeqCst) { 1 } else { 2 }
    }

    pub fn set_heartbeat_ms(&self, ms: u64) {
        self.inner.heartbeat_ms.store(ms, Ordering::SeqCst);
    }

    pub fn pings(&self) -> u64 {
        self.inner.pings.load(Ordering::SeqCst)
    }
    pub fn auth_ok(&self) -> u64 {
        self.inner.auth_ok.load(Ordering::SeqCst)
    }
    pub fn pause_all_calls(&self) -> u64 {
        self.inner.pause_all_calls.load(Ordering::SeqCst)
    }
    pub fn connected(&self) -> bool {
        self.inner.conn.lock().unwrap().is_some()
    }
    pub fn last_hello(&self) -> Option<Value> {
        self.inner.hello.lock().unwrap().clone()
    }
    pub fn events(&self) -> Vec<Value> {
        self.inner.events.lock().unwrap().clone()
    }

    /// Confirm a Pairing code (what web does, §3.3 step 3).
    pub fn confirm(&self, code: &str) -> Option<String> {
        let code: String = code.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_uppercase();
        let mut pairings = self.inner.pairings.lock().unwrap();
        let entry = pairings.values_mut().find(|(c, _, d)| *c == code && d.is_none())?;
        let desktop_id = random_id("dsk_", 26, b"0123456789abcdefghijklmnopqrstuvwxyz");
        entry.2 = Some(desktop_id.clone());
        self.inner.desktops.lock().unwrap().insert(desktop_id.clone(), entry.1.clone());
        Some(desktop_id)
    }

    /// Wait for an event matching `pred` (up to `timeout`).
    pub async fn wait_event(&self, timeout: Duration, pred: impl Fn(&Value) -> bool) -> Option<Value> {
        let deadline = tokio::time::Instant::now() + timeout;
        loop {
            let notified = self.inner.notify.notified();
            if let Some(e) = self.inner.events.lock().unwrap().iter().find(|e| pred(e)) {
                return Some(e.clone());
            }
            if tokio::time::timeout_at(deadline, notified).await.is_err() {
                return None;
            }
        }
    }

    pub async fn wait_connected(&self, timeout: Duration) -> bool {
        let deadline = tokio::time::Instant::now() + timeout;
        while tokio::time::Instant::now() < deadline {
            if self.connected() {
                return true;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        false
    }

    /// Send a command frame and wait for its `result` frame.
    pub async fn command(&self, name: &str, payload: Value, timeout: Duration) -> Option<Value> {
        let id = format!("c{}", self.inner.next.fetch_add(1, Ordering::SeqCst));
        let (tx, rx) = oneshot::channel();
        self.inner.results.lock().unwrap().insert(id.clone(), tx);
        let frame = json!({ "v": self.version(), "kind": "command", "id": id, "name": name, "payload": payload, "deadlineMs": timeout.as_millis() as u64 });
        self.send(Message::text(frame.to_string()))?;
        tokio::time::timeout(timeout, rx).await.ok()?.ok()
    }

    fn send(&self, msg: Message) -> Option<()> {
        self.inner.conn.lock().unwrap().as_ref()?.send(msg).ok()
    }

    /// `revoked` then close 4403 (the User removed this Desktop).
    pub fn revoke(&self) {
        self.inner.desktops.lock().unwrap().clear();
        let _ = self.send(Message::text(r#"{"v":2,"kind":"revoked"}"#));
        let _ = self.send(Message::Close(Some(CloseFrame { code: CloseCode::from(4403), reason: "revoked".into() })));
    }

    /// Close the socket with a code (to test reconnect).
    pub fn close(&self, code: u16) {
        let _ = self.send(Message::Close(Some(CloseFrame { code: CloseCode::from(code), reason: "".into() })));
    }

    async fn serve(&self, mut stream: TcpStream) {
        let mut peek = [0u8; 4096];
        let Ok(n) = stream.peek(&mut peek).await else { return };
        let head = String::from_utf8_lossy(&peek[..n]).to_string();
        let first = head.lines().next().unwrap_or("").to_string();
        let mut parts = first.split_whitespace();
        let (method, path) = (parts.next().unwrap_or("").to_string(), parts.next().unwrap_or("").to_string());
        if head.to_ascii_lowercase().contains("upgrade: websocket") {
            let desktop_id = path.strip_prefix("/api/desktops/").and_then(|p| p.strip_suffix("/relay")).unwrap_or("").to_string();
            let known = self.inner.desktops.lock().unwrap().get(&desktop_id).cloned();
            match known {
                Some(pk) => self.relay_socket(stream, desktop_id, pk).await,
                None => {
                    let _ = stream.write_all(b"HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\nconnection: close\r\n\r\n").await;
                }
            }
            return;
        }
        // Plain HTTP: read the whole request (small bodies only).
        let mut buf = Vec::new();
        let mut tmp = [0u8; 8192];
        loop {
            let Ok(n) = stream.read(&mut tmp).await else { return };
            if n == 0 {
                break;
            }
            buf.extend_from_slice(&tmp[..n]);
            if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                let head = String::from_utf8_lossy(&buf[..pos]).to_ascii_lowercase();
                let len = head
                    .lines()
                    .find_map(|l| l.strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap_or(0)))
                    .unwrap_or(0);
                if buf.len() >= pos + 4 + len {
                    let body = buf[pos + 4..pos + 4 + len].to_vec();
                    let authed = head.contains("authorization: bearer ");
                    let (status, resp) = self.http(&method, &path, &body, authed).await;
                    let body = resp.to_string();
                    let out = format!(
                        "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    let _ = stream.write_all(out.as_bytes()).await;
                    return;
                }
            }
        }
    }

    async fn http(&self, method: &str, path: &str, body: &[u8], authed: bool) -> (&'static str, Value) {
        let body: Value = serde_json::from_slice(body).unwrap_or(Value::Null);
        match (method, path) {
            ("POST", "/api/desktops") => {
                if !authed {
                    return ("401 Unauthorized", json!({ "error": "unauthorized" }));
                }
                let pk = body["publicKey"].as_str().unwrap_or("").to_string();
                let mut desktops = self.inner.desktops.lock().unwrap();
                if let Some((id, _)) = desktops.iter().find(|(_, k)| **k == pk) {
                    return ("200 OK", json!({ "desktopId": id, "status": "paired" }));
                }
                let id = random_id("dsk_", 26, b"0123456789abcdefghijklmnopqrstuvwxyz");
                desktops.insert(id.clone(), pk);
                ("201 Created", json!({ "desktopId": id, "status": "paired" }))
            }
            ("POST", "/api/desktops/pairing") => {
                let pk = body["publicKey"].as_str().unwrap_or("").to_string();
                let pairing_id = random_id("pair_", 16, b"abcdefghijklmnopqrstuvwxyz0123456789");
                let code = random_id("", 8, ALPHABET);
                self.inner.pairings.lock().unwrap().insert(pairing_id.clone(), (code.clone(), pk, None));
                let expires = super::protocol::now_ms() + 600_000;
                ("201 Created", json!({ "pairingId": pairing_id, "code": code, "expiresAt": expires, "pollAfterMs": 500 }))
            }
            ("POST", "/api/desktops/pairing/confirm") | ("POST", "/fake/confirm") => match self.confirm(body["code"].as_str().unwrap_or("")) {
                Some(id) => ("200 OK", json!({ "desktop": { "desktopId": id } })),
                None => ("400 Bad Request", json!({ "error": "invalid_code" })),
            },
            ("GET", p) if p.starts_with("/api/desktops/pairing/") => {
                let id = &p["/api/desktops/pairing/".len()..];
                match self.inner.pairings.lock().unwrap().get(id) {
                    Some((_, _, Some(d))) => ("200 OK", json!({ "status": "paired", "desktopId": d })),
                    Some(_) => ("200 OK", json!({ "status": "pending" })),
                    None => ("200 OK", json!({ "status": "expired" })),
                }
            }
            ("DELETE", p) if p.starts_with("/api/desktops/") => {
                self.inner.desktops.lock().unwrap().remove(&p["/api/desktops/".len()..]);
                ("200 OK", json!({ "ok": true }))
            }
            ("POST", "/api/runs/pause-all") => {
                self.inner.pause_all_calls.fetch_add(1, Ordering::SeqCst);
                ("200 OK", json!({ "stopped": 0, "computersNotAnswered": ["Mac mini"], "botsNotAnswered": [] }))
            }
            ("POST", "/fake/command") => {
                let name = body["name"].as_str().unwrap_or("").to_string();
                let timeout = Duration::from_millis(body["timeoutMs"].as_u64().unwrap_or(20_000));
                match self.command(&name, body.get("payload").cloned().unwrap_or(json!({})), timeout).await {
                    Some(r) => ("200 OK", r),
                    None => ("504 Gateway Timeout", json!({ "error": "timeout or offline" })),
                }
            }
            ("GET", "/fake/events") => ("200 OK", Value::Array(self.events())),
            ("POST", "/fake/revoke") => {
                self.revoke();
                ("200 OK", json!({ "ok": true }))
            }
            ("GET", "/fake/state") => (
                "200 OK",
                json!({
                    "connected": self.connected(), "authOk": self.auth_ok(),
                    "authFailed": self.inner.auth_failed.load(Ordering::SeqCst), "pings": self.pings(),
                    "pauseAllCalls": self.pause_all_calls(), "hello": self.last_hello(),
                    "desktops": self.inner.desktops.lock().unwrap().keys().cloned().collect::<Vec<_>>(),
                    "pairings": self.inner.pairings.lock().unwrap().values().map(|(c, _, d)| json!({"code": c, "desktopId": d})).collect::<Vec<_>>(),
                }),
            ),
            _ => ("404 Not Found", json!({ "error": "not_found" })),
        }
    }

    async fn relay_socket(&self, stream: TcpStream, desktop_id: String, public_key: String) {
        let Ok(ws) = tokio_tungstenite::accept_async(stream).await else { return };
        let (mut sink, mut source) = ws.split();
        let n = nonce();
        let challenge = json!({ "v": 1, "kind": "hello.challenge", "nonce": n, "serverTime": super::protocol::now_ms(), "protocols": (1..=self.version()).collect::<Vec<_>>() });
        if sink.send(Message::text(challenge.to_string())).await.is_err() {
            return;
        }
        // hello.auth within 10 s
        let auth = tokio::time::timeout(Duration::from_secs(10), async {
            while let Some(Ok(msg)) = source.next().await {
                if let Message::Text(t) = msg {
                    if let Ok(v) = serde_json::from_str::<Value>(t.as_str()) {
                        if v["kind"] == "hello.auth" {
                            return Some(v);
                        }
                    }
                }
            }
            None
        })
        .await;
        let Ok(Some(auth)) = auth else {
            let _ = sink.send(Message::Close(Some(CloseFrame { code: CloseCode::from(4400), reason: "bad_hello".into() }))).await;
            return;
        };
        let sig = auth["signature"].as_str().unwrap_or("");
        if auth["desktopId"] != desktop_id.as_str() || !verify_b64url(&public_key, challenge_message(self.version(), &desktop_id, &n).as_bytes(), sig) {
            self.inner.auth_failed.fetch_add(1, Ordering::SeqCst);
            let _ = sink.send(Message::Close(Some(CloseFrame { code: CloseCode::from(4401), reason: "bad_signature".into() }))).await;
            return;
        }
        if auth["protocol"] != self.version() || auth["v"] != self.version() {
            let _ = sink.send(Message::Close(Some(CloseFrame { code: CloseCode::from(4426), reason: "unsupported_protocol".into() }))).await;
            return;
        }
        self.inner.auth_ok.fetch_add(1, Ordering::SeqCst);
        *self.inner.hello.lock().unwrap() = Some(auth);
        let ok = json!({ "v": self.version(), "kind": "hello.ok", "desktopId": desktop_id, "heartbeatMs": self.inner.heartbeat_ms.load(Ordering::SeqCst), "maxFrameBytes": 262144 });
        if sink.send(Message::text(ok.to_string())).await.is_err() {
            return;
        }
        let (tx, mut rx) = mpsc::unbounded_channel::<Message>();
        // A newer connection replaces the old one (4409).
        if let Some(old) = self.inner.conn.lock().unwrap().replace(tx.clone()) {
            let _ = old.send(Message::Close(Some(CloseFrame { code: CloseCode::from(4409), reason: "replaced".into() })));
        }
        let writer = tokio::spawn(async move {
            while let Some(m) = rx.recv().await {
                let closing = matches!(m, Message::Close(_));
                if sink.send(m).await.is_err() || closing {
                    break;
                }
            }
        });
        // §4.2 step 4: projects.list after hello.ok.
        let me = self.clone();
        tokio::spawn(async move {
            if let Some(r) = me.command("projects.list", json!({}), Duration::from_secs(10)).await {
                me.record(json!({ "kind": "result:projects.list", "payload": r }));
            }
        });
        while let Some(Ok(msg)) = source.next().await {
            let Message::Text(t) = msg else { continue };
            if t.as_str() == r#"{"v":1,"kind":"ping"}"# {
                self.inner.pings.fetch_add(1, Ordering::SeqCst);
                let _ = tx.send(Message::text(r#"{"v":1,"kind":"pong"}"#));
                continue;
            }
            let Ok(v) = serde_json::from_str::<Value>(t.as_str()) else { continue };
            match v["kind"].as_str() {
                Some("result") => {
                    let id = v["id"].as_str().unwrap_or("").to_string();
                    if let Some(waiter) = self.inner.results.lock().unwrap().remove(&id) {
                        let _ = waiter.send(v);
                    }
                }
                Some("event") => self.record(v),
                _ => {}
            }
        }
        writer.abort();
        let mut conn = self.inner.conn.lock().unwrap();
        if conn.as_ref().is_some_and(|c| c.same_channel(&tx)) {
            *conn = None;
        }
    }

    fn record(&self, v: Value) {
        self.inner.events.lock().unwrap().push(v);
        self.inner.notify.notify_waiters();
    }
}
