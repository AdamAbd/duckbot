//! Outbound WebSocket to the `DesktopRelay` Durable Object (protocol §4, §5, §8).
//!
//! - The daemon always dials out (`wss://<api>/api/desktops/<desktopId>/relay`; `ws://` only for a
//!   loopback API origin). It never listens on a port.
//! - Authentication: sign `duckbot-relay-vN\n<desktopId>\n<nonce>` with the device key. No cookie
//!   and no bearer token on this socket.
//! - Closed command list (`protocol::RelayCommand`); reserved v2 commands stay disabled.
//! - Heartbeat `{"v":1,"kind":"ping"}` every `heartbeatMs`; no `pong` for 90 s -> reconnect.
//! - Backoff 1 s doubling to 60 s with ±20% jitter, reset after `hello.ok`.
//! - Linux reports sleep before suspension. For other systems or missed signals, a wall-clock
//!   jump larger than the monotonic clock means the Desktop slept. The
//!   socket is dropped, reconnected at once, and `presence.update` `online` is sent.

use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::sync::{mpsc, watch};
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::{self, Message};

use super::pairing::DeviceKey;
use super::protocol::{
    self, challenge_message, close, events, hello_auth, now_ms, parse_relay_frame, result_err, result_ok, BridgeError,
    RelayCommand, RelayFrame, HELLO_TIMEOUT_MS, PING_FRAME, PONG_STALE_MS, PROTOCOL_VERSION,
};

/// Connection state shown in the Desktop UI.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case", tag = "state")]
pub enum ConnState {
    Connecting,
    Online {
        #[serde(rename = "deskConnection")]
        desk_connection: Option<String>,
    },
    /// Waiting before the next attempt.
    Offline { retry_in_ms: u64 },
    /// The User removed this Desktop (4403 / HTTP 403). The device key is wiped.
    Revoked,
    /// Three signature failures in a row: pair again.
    PairAgain,
    /// 4426: the relay does not speak this protocol version.
    UpdateRequired,
    /// 4409: a newer connection replaced this one.
    Replaced,
    Stopped,
}

impl ConnState {
    pub fn is_terminal(&self) -> bool {
        matches!(self, ConnState::Revoked | ConnState::PairAgain | ConnState::UpdateRequired | ConnState::Replaced | ConnState::Stopped)
    }
}

/// Executes relay commands. Implemented by the Bridge service (and fakes in tests).
pub trait CommandHandler: Send + Sync + 'static {
    fn handle(
        self: Arc<Self>,
        command: RelayCommand,
        payload: Value,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<Value, BridgeError>> + Send>>;
    fn desk_changed(&self) {}
    /// Run ids still active (sent in `hello.auth`).
    fn active_runs(&self) -> Vec<String>;
}

pub struct RelayConfig {
    pub url: String,
    pub desktop_id: String,
    pub app_version: String,
    pub name: Option<String>,
}

/// Build the relay URL from an API origin (§4.1). `None` for a non-https, non-loopback origin.
pub fn relay_url(api_origin: &str, desktop_id: &str) -> Option<String> {
    let url = url::Url::parse(api_origin).ok()?;
    let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    let scheme = match url.scheme() {
        "https" => "wss",
        "http" if loopback => "ws",
        _ => return None,
    };
    if !protocol::is_desktop_id(desktop_id) {
        return None;
    }
    let host = url.host_str()?;
    let port = url.port().map(|p| format!(":{p}")).unwrap_or_default();
    Some(format!("{scheme}://{host}{port}/api/desktops/{desktop_id}/relay"))
}

/// Exponential backoff with ±20% jitter (1 s .. 60 s).
pub struct Backoff {
    attempt: u32,
}

impl Backoff {
    pub fn new() -> Self {
        Self { attempt: 0 }
    }
    pub fn reset(&mut self) {
        self.attempt = 0;
    }
    pub fn next_delay(&mut self) -> Duration {
        let base = 1000u64.saturating_mul(1u64 << self.attempt.min(6)).min(60_000);
        self.attempt = self.attempt.saturating_add(1);
        let mut r = [0u8; 2];
        let _ = getrandom::fill(&mut r);
        let unit = u16::from_le_bytes(r) as f64 / u16::MAX as f64; // 0..1
        let factor = 0.8 + 0.4 * unit;
        Duration::from_millis((base as f64 * factor) as u64)
    }
}

impl Default for Backoff {
    fn default() -> Self {
        Self::new()
    }
}

/// Control messages from the Bridge service to the relay task.
#[derive(Debug)]
pub enum Control {
    #[cfg(target_os = "linux")]
    Sleep(tokio::sync::oneshot::Sender<()>),
    /// Close and stop for good (unpair, quit).
    Stop,
    /// Drop the socket and dial again now (wake, network change).
    Reconnect,
}

enum Outcome {
    Closed(Option<u16>),
    Http(u16),
    Failed,
    Reconnect,
    Stop,
}

type Ws = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

/// Detects sleep: wall clock moved much further than the monotonic clock.
struct WakeDetector {
    wall: SystemTime,
    mono: Instant,
}

impl WakeDetector {
    fn new() -> Self {
        Self { wall: SystemTime::now(), mono: Instant::now() }
    }
    /// True if the machine slept for more than `threshold` since the last call.
    fn slept(&mut self, threshold: Duration) -> bool {
        let wall = SystemTime::now();
        let mono = Instant::now();
        let wall_d = wall.duration_since(self.wall).unwrap_or_default();
        let mono_d = mono.duration_since(self.mono);
        self.wall = wall;
        self.mono = mono;
        wall_d > mono_d + threshold
    }
}

/// Select the envelope version after each handshake, including on reconnect.
pub struct QueuedEvent {
    pub name: String,
    pub payload: Value,
    pub at: u64,
}

/// Run the relay connection until a terminal state. `outbox` carries daemon frames (events)
/// produced elsewhere; `status` reports the connection state.
pub async fn run<H: CommandHandler>(
    cfg: RelayConfig,
    key: Arc<DeviceKey>,
    handler: Arc<H>,
    mut outbox: mpsc::Receiver<QueuedEvent>,
    mut control: mpsc::UnboundedReceiver<Control>,
    status: watch::Sender<ConnState>,
) -> ConnState {
    let mut backoff = Backoff::new();
    let mut bad_signatures = 0u32;
    let mut woke = false;
    loop {
        let _ = status.send(ConnState::Connecting);
        let outcome = connect_once(&cfg, &key, &handler, &mut outbox, &mut control, &status, &mut backoff, woke).await;
        woke = false;
        let terminal = match outcome {
            Outcome::Stop => Some(ConnState::Stopped),
            Outcome::Http(403) | Outcome::Closed(Some(close::REVOKED)) => Some(ConnState::Revoked),
            Outcome::Closed(Some(close::REPLACED)) => Some(ConnState::Replaced),
            Outcome::Closed(Some(close::UNSUPPORTED_PROTOCOL)) => Some(ConnState::UpdateRequired),
            Outcome::Closed(Some(close::BAD_SIGNATURE)) => {
                bad_signatures += 1;
                (bad_signatures >= 3).then_some(ConnState::PairAgain)
            }
            Outcome::Reconnect => {
                woke = true;
                backoff.reset();
                continue;
            }
            Outcome::Closed(_) | Outcome::Http(_) | Outcome::Failed => None,
        };
        if let Some(state) = terminal {
            let _ = status.send(state.clone());
            return state;
        }
        let delay = backoff.next_delay();
        let _ = status.send(ConnState::Offline { retry_in_ms: delay.as_millis() as u64 });
        tokio::select! {
            _ = tokio::time::sleep(delay) => {}
            c = control.recv() => match c {
                #[cfg(target_os = "linux")]
                Some(Control::Sleep(_)) => {}
                Some(Control::Reconnect) => { backoff.reset(); }
                Some(Control::Stop) | None => { let _ = status.send(ConnState::Stopped); return ConnState::Stopped; }
            }
        }
    }
}

async fn send_text(ws: &mut Ws, text: String) -> bool {
    ws.send(Message::text(text)).await.is_ok()
}

async fn recv_frame(ws: &mut Ws, timeout_ms: u64, version: u32) -> Result<RelayFrame, Outcome> {
    let deadline = Instant::now() + Duration::from_millis(timeout_ms);
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        match tokio::time::timeout(left, ws.next()).await {
            Err(_) => return Err(Outcome::Failed),
            Ok(None) => return Err(Outcome::Closed(None)),
            Ok(Some(Err(_))) => return Err(Outcome::Failed),
            Ok(Some(Ok(Message::Close(frame)))) => return Err(Outcome::Closed(frame.map(|f| u16::from(f.code)))),
            Ok(Some(Ok(Message::Text(t)))) => match parse_relay_frame(t.as_str(), version) {
                Ok(RelayFrame::Ignored) | Err(_) => continue,
                Ok(frame) => return Ok(frame),
            },
            Ok(Some(Ok(_))) => continue,
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn connect_once<H: CommandHandler>(
    cfg: &RelayConfig,
    key: &Arc<DeviceKey>,
    handler: &Arc<H>,
    outbox: &mut mpsc::Receiver<QueuedEvent>,
    control: &mut mpsc::UnboundedReceiver<Control>,
    status: &watch::Sender<ConnState>,
    backoff: &mut Backoff,
    after_wake: bool,
) -> Outcome {
    let config = tungstenite::protocol::WebSocketConfig::default()
        .max_message_size(Some(4 * 1024 * 1024))
        .max_frame_size(Some(4 * 1024 * 1024));
    let connect = tokio_tungstenite::connect_async_with_config(cfg.url.as_str(), Some(config), false);
    let mut ws = match tokio::time::timeout(Duration::from_secs(15), connect).await {
        Ok(Ok((ws, _))) => ws,
        Ok(Err(tungstenite::Error::Http(resp))) => return Outcome::Http(resp.status().as_u16()),
        _ => return Outcome::Failed,
    };

    // §4.2 handshake
    let (nonce, version) = match recv_frame(&mut ws, HELLO_TIMEOUT_MS, 1).await {
        Ok(RelayFrame::Challenge { nonce, protocols }) => match protocol::negotiate(&protocols) {
            Some(version) => (nonce, version),
            None => return Outcome::Closed(Some(close::UNSUPPORTED_PROTOCOL)),
        },
        Ok(_) => return Outcome::Failed,
        Err(o) => return o,
    };
    let signature = key.sign_b64url(challenge_message(version, &cfg.desktop_id, &nonce).as_bytes());
    let auth = hello_auth(version, &cfg.desktop_id, &signature, &cfg.app_version, cfg.name.as_deref(), &handler.active_runs());
    if !send_text(&mut ws, auth).await {
        return Outcome::Failed;
    }
    let (heartbeat_ms, max_frame, desk_connection) = loop {
        match recv_frame(&mut ws, HELLO_TIMEOUT_MS, version).await {
            Ok(RelayFrame::Ok { desktop_id, heartbeat_ms, max_frame_bytes, desk_connection }) if desktop_id == cfg.desktop_id => {
                break (heartbeat_ms, max_frame_bytes, desk_connection)
            }
            Ok(RelayFrame::Revoked) => return Outcome::Closed(Some(close::REVOKED)),
            Ok(_) => continue,
            Err(o) => return o,
        }
    };
    backoff.reset();
    let _ = status.send(ConnState::Online { desk_connection });
    if after_wake {
        let _ = send_text(&mut ws, protocol::event_frame(version, events::PRESENCE_UPDATE, json!({ "state": "online" }), now_ms())).await;
    }

    let (result_tx, mut result_rx) = mpsc::unbounded_channel::<String>();
    let mut heartbeat = tokio::time::interval(Duration::from_millis(heartbeat_ms));
    heartbeat.tick().await;
    let mut wake_check = tokio::time::interval(Duration::from_secs(5));
    let mut wake = WakeDetector::new();
    let mut last_pong = Instant::now();

    loop {
        tokio::select! {
            msg = ws.next() => match msg {
                None => return Outcome::Closed(None),
                Some(Err(_)) => return Outcome::Failed,
                Some(Ok(Message::Close(frame))) => return Outcome::Closed(frame.map(|f| u16::from(f.code))),
                Some(Ok(Message::Text(t))) => match parse_relay_frame(t.as_str(), version) {
                    Ok(RelayFrame::Desk) => handler.desk_changed(),
                    Ok(RelayFrame::Pong) => last_pong = Instant::now(),
                    Ok(RelayFrame::Revoked) => {
                        // The relay closes with 4403 next; treat it as revoked even if the close is lost.
                        let _ = ws.close(None).await;
                        return Outcome::Closed(Some(close::REVOKED));
                    }
                    Ok(RelayFrame::Command { id, name, payload, .. }) => {
                        let tx = result_tx.clone();
                        match RelayCommand::parse(&name).filter(|cmd| version == 2 || !matches!(cmd, RelayCommand::AgentsUpdate | RelayCommand::FoldersRemove | RelayCommand::FoldersRequest)) {
                            None => {
                                let err = protocol::refused_command(version, &name);
                                let _ = tx.send(result_err(version, &id, &err));
                            }
                            Some(cmd) => {
                                let h = handler.clone();
                                tokio::spawn(async move {
                                    let frame = match h.handle(cmd, payload).await {
                                        Ok(v) => result_ok(version, &id, v),
                                        Err(e) => result_err(version, &id, &e),
                                    };
                                    let _ = tx.send(frame);
                                });
                            }
                        }
                    }
                    // hello.* after the handshake, unknown kinds, bad frames: ignore.
                    _ => {}
                },
                Some(Ok(Message::Ping(p))) => { let _ = ws.send(Message::Pong(p)).await; }
                Some(Ok(_)) => {} // binary frames are not part of the protocol
            },
            Some(frame) = result_rx.recv() => {
                if !send_text(&mut ws, frame).await { return Outcome::Failed; }
            }
            Some(event) = outbox.recv() => {
                let frame = protocol::event_frame(version, &event.name, event.payload, event.at);
                if frame.len() > max_frame { continue; } // never happens: events are chunked to 16 KiB
                if !send_text(&mut ws, frame).await { return Outcome::Failed; }
            }
            _ = heartbeat.tick() => {
                if last_pong.elapsed() > Duration::from_millis(PONG_STALE_MS) {
                    let _ = ws.close(None).await;
                    return Outcome::Failed;
                }
                if !send_text(&mut ws, PING_FRAME.to_string()).await { return Outcome::Failed; }
            }
            _ = wake_check.tick() => {
                if wake.slept(Duration::from_secs(20)) {
                    let _ = ws.close(None).await;
                    return Outcome::Reconnect;
                }
            }
            c = control.recv() => match c {
                #[cfg(target_os = "linux")]
                Some(Control::Sleep(done)) => {
                    // Never replay a sleep event from a previous connection on wake.
                    if !done.is_closed() {
                        let frame = protocol::event_frame(version, events::PRESENCE_UPDATE, json!({ "state": "asleep" }), now_ms());
                        let sent = tokio::time::timeout(Duration::from_millis(900), send_text(&mut ws, frame)).await;
                        let _ = done.send(());
                        if !matches!(sent, Ok(true)) { return Outcome::Failed; }
                    }
                }
                Some(Control::Reconnect) => { let _ = ws.close(None).await; return Outcome::Reconnect; }
                Some(Control::Stop) | None => {
                    let _ = ws.close(Some(CloseFrame { code: CloseCode::Normal, reason: "stop".into() })).await;
                    return Outcome::Stop;
                }
            },
        }
    }
}

/// Protocol version this daemon speaks (for the UI).
pub const fn protocol_version() -> u32 {
    PROTOCOL_VERSION
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relay_urls() {
        let id = "dsk_0123456789abcdefghijklmnop";
        assert_eq!(relay_url("https://api.example.com", id).unwrap(), format!("wss://api.example.com/api/desktops/{id}/relay"));
        assert_eq!(relay_url("http://127.0.0.1:3000", id).unwrap(), format!("ws://127.0.0.1:3000/api/desktops/{id}/relay"));
        assert!(relay_url("http://evil.example.com", id).is_none());
        assert!(relay_url("https://api.example.com", "dsk_../x").is_none());
    }

    #[test]
    fn backoff_doubles_to_sixty_seconds_with_jitter() {
        let mut b = Backoff::new();
        let delays: Vec<u64> = (0..9).map(|_| b.next_delay().as_millis() as u64).collect();
        assert!((800..=1200).contains(&delays[0]), "{delays:?}");
        assert!((1600..=2400).contains(&delays[1]), "{delays:?}");
        assert!(delays[8] <= 72_000 && delays[8] >= 48_000, "{delays:?}");
        b.reset();
        assert!(b.next_delay() <= Duration::from_millis(1200));
    }
}
