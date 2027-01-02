//! Bridge relay protocol v1 and v2 (docs/architecture/bridge-protocol.md). Rust mirror of the frozen
//! document and of `packages/domain/src/bridge.ts`. The document wins on any disagreement.
//!
//! Closed command list: no arbitrary shell execution exists. Unknown commands are answered
//! with `unknown_command`; unknown frame kinds and fields are ignored.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const PROTOCOL_VERSION: u32 = 2;

pub fn negotiate(versions: &[u32]) -> Option<u32> {
    [PROTOCOL_VERSION, 1].into_iter().find(|v| versions.contains(v))
}

/// Reserved for v2. No payload can reach a handler until the feature ships.
pub const RESERVED_V2: [&str; 7] = [
    "view.start", "view.control", "view.end", "trust.revoke", "desktop.wake",
    "agents.install", "agents.signIn",
];

pub fn refused_command(version: u32, name: &str) -> BridgeError {
    if version == 2 && RESERVED_V2.contains(&name) {
        BridgeError::new(ErrorCode::CommandDisabled, "This command is not available yet.")
    } else {
        BridgeError::new(ErrorCode::UnknownCommand, "Unknown Bridge command.")
    }
}

pub const PING_FRAME: &str = r#"{"v":1,"kind":"ping"}"#;
pub const DEFAULT_HEARTBEAT_MS: u64 = 30_000;
pub const DEFAULT_MAX_FRAME_BYTES: usize = 262_144;
pub const HELLO_TIMEOUT_MS: u64 = 10_000;
pub const PONG_STALE_MS: u64 = 90_000;
/// `session.event.text` limit (16 KiB).
pub const MAX_EVENT_TEXT: usize = 16_384;
pub const MAX_ACTIVE_RUNS: usize = 3;

/// Close codes (§4.3).
pub mod close {
    pub const NORMAL: u16 = 1000;
    pub const BAD_HELLO: u16 = 4400;
    pub const BAD_SIGNATURE: u16 = 4401;
    pub const REVOKED: u16 = 4403;
    pub const REPLACED: u16 = 4409;
    pub const UNSUPPORTED_PROTOCOL: u16 = 4426;
}

/// The exact bytes the daemon signs (§4.2).
pub fn challenge_message(version: u32, desktop_id: &str, nonce: &str) -> String {
    format!("duckbot-relay-v{version}\n{desktop_id}\n{nonce}")
}

/// Commands the daemon accepts from the relay (§6).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RelayCommand {
    AgentsUpdate,
    AgentsDetect,
    SessionStart,
    SessionInput,
    SessionCancel,
    ProjectsList,
    FoldersRemove,
    FoldersRequest,
}

impl RelayCommand {
    pub const ALL: [RelayCommand; 8] = [
        RelayCommand::AgentsUpdate,
        RelayCommand::AgentsDetect,
        RelayCommand::SessionStart,
        RelayCommand::SessionInput,
        RelayCommand::SessionCancel,
        RelayCommand::ProjectsList,
        RelayCommand::FoldersRemove,
        RelayCommand::FoldersRequest,
    ];

    pub fn name(self) -> &'static str {
        match self {
            RelayCommand::AgentsUpdate => "agents.update",
            RelayCommand::AgentsDetect => "agents.detect",
            RelayCommand::SessionStart => "session.start",
            RelayCommand::SessionInput => "session.input",
            RelayCommand::SessionCancel => "session.cancel",
            RelayCommand::FoldersRequest => "folders.request",
            RelayCommand::FoldersRemove => "folders.remove",
            RelayCommand::ProjectsList => "projects.list",
        }
    }

    /// Parse a wire name. Anything outside the allowlist is `None`.
    pub fn parse(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|c| c.name() == name)
    }
}

/// Event names the daemon sends (§7).
pub mod events {
    pub const SESSION_EVENT: &str = "session.event";
    pub const SESSION_PERMISSION: &str = "session.permission";
    pub const SESSION_DONE: &str = "session.done";
    pub const USAGE_SNAPSHOT: &str = "usage.snapshot";
    pub const PRESENCE_UPDATE: &str = "presence.update";
    pub const FOLDERS_CHANGED: &str = "folders.changed";
    pub const SESSIONS_STOPPED: &str = "sessions.stopped";
}

/// Error codes (§10). Messages are short English text with no Secret, token, outside path or output.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    UnknownCommand,
    CommandDisabled,
    InvalidPayload,
    FolderNotAllowed,
    NotAGitRepo,
    AgentNotInstalled,
    AgentNotSignedIn,
    AuthNotAllowed,
    SessionBusy,
    SessionNotFound,
    RequestNotFound,
    PushBlocked,
    Internal,
}

impl ErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            ErrorCode::CommandDisabled => "command_disabled",
            ErrorCode::UnknownCommand => "unknown_command",
            ErrorCode::InvalidPayload => "invalid_payload",
            ErrorCode::FolderNotAllowed => "folder_not_allowed",
            ErrorCode::NotAGitRepo => "not_a_git_repo",
            ErrorCode::AgentNotInstalled => "agent_not_installed",
            ErrorCode::AgentNotSignedIn => "agent_not_signed_in",
            ErrorCode::AuthNotAllowed => "auth_not_allowed",
            ErrorCode::SessionBusy => "session_busy",
            ErrorCode::SessionNotFound => "session_not_found",
            ErrorCode::RequestNotFound => "request_not_found",
            ErrorCode::PushBlocked => "push_blocked",
            ErrorCode::Internal => "internal",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BridgeError {
    pub code: ErrorCode,
    pub message: String,
}

impl BridgeError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        let message: String = message.into().chars().take(200).collect();
        Self { code, message }
    }
}

impl std::fmt::Display for BridgeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code.as_str(), self.message)
    }
}

/// Frames from the relay that the daemon understands. Anything else is `Ignored`.
#[derive(Debug, Clone, PartialEq)]
pub enum RelayFrame {
    Challenge { nonce: String, protocols: Vec<u32> },
    Ok { desktop_id: String, desk_connection: Option<String>, heartbeat_ms: u64, max_frame_bytes: usize },
    Command { id: String, name: String, payload: Value, deadline_ms: Option<u64> },
    Desk,
    Pong,
    Revoked,
    Ignored,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FrameError {
    NotJson,
    WrongVersion,
    Malformed(&'static str),
}

pub fn parse_relay_frame(text: &str, version: u32) -> Result<RelayFrame, FrameError> {
    let value: Value = serde_json::from_str(text).map_err(|_| FrameError::NotJson)?;
    let obj = value.as_object().ok_or(FrameError::Malformed("not an object"))?;
    // The runtime answers the fixed transport heartbeat even while the relay sleeps.
    let expected = if obj.get("kind").and_then(Value::as_str) == Some("pong") { 1 } else { version };
    if obj.get("v").and_then(Value::as_u64) != Some(expected as u64) {
        return Err(FrameError::WrongVersion);
    }
    let kind = obj.get("kind").and_then(Value::as_str).ok_or(FrameError::Malformed("kind"))?;
    let str_field = |k: &'static str| obj.get(k).and_then(Value::as_str).map(str::to_owned).ok_or(FrameError::Malformed(k));
    Ok(match kind {
        "hello.challenge" => {
            let nonce = str_field("nonce")?;
            if !is_b64url(&nonce, 43) {
                return Err(FrameError::Malformed("nonce"));
            }
            let protocols = obj
                .get("protocols")
                .and_then(Value::as_array)
                .map(|a| a.iter().filter_map(Value::as_u64).filter_map(|n| u32::try_from(n).ok()).collect())
                .unwrap_or_default();
            RelayFrame::Challenge { nonce, protocols }
        }
        "hello.ok" => RelayFrame::Ok {
            desktop_id: str_field("desktopId")?,
            desk_connection: str_field("deskConnection").ok(),
            heartbeat_ms: obj.get("heartbeatMs").and_then(Value::as_u64).filter(|n| *n >= 1000).unwrap_or(DEFAULT_HEARTBEAT_MS),
            max_frame_bytes: obj
                .get("maxFrameBytes")
                .and_then(Value::as_u64)
                .map(|n| n as usize)
                .filter(|n| *n >= 4096)
                .unwrap_or(DEFAULT_MAX_FRAME_BYTES),
        },
        "desk" if str_field("deskItemId").is_ok() && str_field("itemKind").is_ok() => RelayFrame::Desk,
        "command" => {
            let id = str_field("id")?;
            if id.is_empty() || id.len() > 64 {
                return Err(FrameError::Malformed("id"));
            }
            RelayFrame::Command {
                id,
                name: str_field("name")?,
                payload: obj.get("payload").cloned().unwrap_or(Value::Object(Default::default())),
                deadline_ms: obj.get("deadlineMs").and_then(Value::as_u64),
            }
        }
        "pong" => RelayFrame::Pong,
        "revoked" => RelayFrame::Revoked,
        _ => RelayFrame::Ignored,
    })
}

pub fn hello_auth(version: u32, desktop_id: &str, signature: &str, app_version: &str, name: Option<&str>, active_runs: &[String]) -> String {
    let mut frame = json!({
        "v": version,
        "kind": "hello.auth",
        "platform": std::env::consts::OS,
        "capabilities": { "screenView": false, "screenInput": false, "terminal": false, "runOutput": false },
        "desktopId": desktop_id,
        "signature": signature,
        "protocol": version,
        "appVersion": truncate(app_version, 40),
        "activeRuns": active_runs.iter().take(50).collect::<Vec<_>>(),
    });
    if let Some(name) = name.filter(|n| !n.trim().is_empty()) {
        frame["name"] = json!(truncate(name, 80));
    }
    frame.to_string()
}

pub fn result_ok(version: u32, id: &str, payload: Value) -> String {
    json!({ "v": version, "kind": "result", "id": id, "ok": true, "payload": payload }).to_string()
}

pub fn result_err(version: u32, id: &str, err: &BridgeError) -> String {
    json!({ "v": version, "kind": "result", "id": id, "ok": false, "error": { "code": err.code.as_str(), "message": err.message } })
        .to_string()
}

pub fn event_frame(version: u32, name: &str, payload: Value, at: u64) -> String {
    json!({ "v": version, "kind": "event", "name": name, "payload": payload, "at": at }).to_string()
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

pub fn truncate(s: &str, max_bytes: usize) -> String {
    if s.len() <= max_bytes {
        return s.to_string();
    }
    let mut end = max_bytes;
    while !s.is_char_boundary(end) {
        end -= 1;
    }
    s[..end].to_string()
}

/// Split text into chunks of at most `max_bytes`, on char boundaries.
pub fn chunk_text(s: &str, max_bytes: usize) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = s;
    while !rest.is_empty() {
        let mut end = rest.len().min(max_bytes);
        while !rest.is_char_boundary(end) {
            end -= 1;
        }
        out.push(rest[..end].to_string());
        rest = &rest[end..];
    }
    out
}

fn is_b64url(s: &str, len: usize) -> bool {
    s.len() == len && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub fn is_desktop_id(s: &str) -> bool {
    s.len() == 30 && s.starts_with("dsk_") && s[4..].bytes().all(|b| b.is_ascii_digit() || b.is_ascii_lowercase())
}

pub fn is_run_id(s: &str) -> bool {
    let Some(rest) = s.strip_prefix("run_") else { return false };
    (1..=60).contains(&rest.len()) && rest.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

// --- Command payloads -------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Agent {
    #[serde(rename = "claude-code")]
    ClaudeCode,
    #[serde(rename = "codex")]
    Codex,
    #[serde(rename = "agy")]
    Agy,
    #[serde(rename = "opencode")]
    OpenCode,
}

impl Agent {
    pub const ALL: [Agent; 4] = [Agent::ClaudeCode, Agent::Codex, Agent::Agy, Agent::OpenCode];
    pub fn wire(self) -> &'static str {
        match self {
            Agent::ClaudeCode => "claude-code",
            Agent::Codex => "codex",
            Agent::Agy => "agy",
            Agent::OpenCode => "opencode",
        }
    }
    pub fn binary(self) -> &'static str {
        match self {
            Agent::ClaudeCode => "claude",
            Agent::Codex => "codex",
            Agent::Agy => "agy",
            Agent::OpenCode => "opencode",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AuthKind {
    ApiKey,
    LocalLogin,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RunMode {
    Interactive,
    Scheduled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Budget {
    pub max_seconds: u64,
    #[serde(default)]
    pub max_turns: Option<u32>,
}

/// Per-Run environment. `Debug` never prints values.
#[derive(Clone, Default, Deserialize)]
#[serde(transparent)]
pub struct SecretEnv(pub BTreeMap<String, String>);

impl std::fmt::Debug for SecretEnv {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "SecretEnv({:?})", self.0.keys().collect::<Vec<_>>())
    }
}

/// Variables a Run may never set through `secretEnv` (they change how binaries and git load).
const FORBIDDEN_ENV: &[&str] = &[
    "PATH", "HOME", "TMPDIR", "SHELL", "USER", "LOGNAME", "LANG", "DYLD_INSERT_LIBRARIES", "DYLD_LIBRARY_PATH",
    "DYLD_FRAMEWORK_PATH", "LD_PRELOAD", "LD_LIBRARY_PATH", "NODE_OPTIONS", "GIT_DIR", "GIT_WORK_TREE",
    "GIT_CONFIG_COUNT", "GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM", "GIT_EXEC_PATH",
];

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionStart {
    pub run_id: String,
    pub agent: Agent,
    pub project_dir: String,
    #[serde(default)]
    pub read_only: bool,
    pub prompt: String,
    pub mode: RunMode,
    pub auth: AuthKind,
    #[serde(default)]
    pub secret_env: SecretEnv,
    pub budget: Budget,
    pub branch: String,
    #[serde(default = "default_base_ref")]
    pub base_ref: String,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub effort: Option<String>,
    /// Used in place of `effort: "high"`. `parse` moves it to `effort`.
    #[serde(default)]
    exact_effort: Option<String>,
    /// Codex only: `fast`.
    #[serde(default)]
    speed: Option<String>,
}

fn default_base_ref() -> String {
    "HEAD".into()
}

/// A safe git ref name for `branch` and `baseRef` (subset of `git check-ref-format`).
pub fn is_safe_ref(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 200
        && !s.starts_with('-')
        && !s.starts_with('/')
        && !s.ends_with('/')
        && !s.ends_with(".lock")
        && !s.ends_with('.')
        && !s.contains("..")
        && !s.contains("//")
        && !s.contains("@{")
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'/' | b'_' | b'-' | b'.' | b'~' | b'^'))
}

impl SessionStart {
    pub fn parse(payload: Value) -> Result<Self, BridgeError> {
        let invalid = |m: &str| BridgeError::new(ErrorCode::InvalidPayload, m);
        let mut s: SessionStart = serde_json::from_value(payload).map_err(|_| invalid("session.start payload does not match"))?;
        if !is_run_id(&s.run_id) {
            return Err(invalid("runId"));
        }
        if s.project_dir.is_empty() || s.project_dir.len() > 1024 {
            return Err(invalid("projectDir"));
        }
        if s.prompt.is_empty() || s.prompt.len() > 100_000 {
            return Err(invalid("prompt"));
        }
        if !(10..=6 * 3600).contains(&s.budget.max_seconds) {
            return Err(invalid("budget.maxSeconds"));
        }
        if s.budget.max_turns.is_some_and(|t| !(1..=500).contains(&t)) {
            return Err(invalid("budget.maxTurns"));
        }
        if !is_safe_ref(&s.branch) || s.branch.contains('~') || s.branch.contains('^') {
            return Err(invalid("branch"));
        }
        if !is_safe_ref(&s.base_ref) {
            return Err(invalid("baseRef"));
        }
        if s.effort.as_deref().is_some_and(|v| !matches!(v, "low" | "medium" | "high")) {
            return Err(invalid("effort"));
        }
        // A newer server can send a value that this version does not know. The Run then uses `effort`.
        if s.effort.as_deref() == Some("high") && matches!(s.exact_effort.as_deref(), Some("xhigh" | "max")) {
            s.effort = s.exact_effort.take();
        }
        if s.model.as_ref().is_some_and(|m| m.len() > 100 || m.starts_with('-') || m.chars().any(char::is_whitespace)) {
            return Err(invalid("model"));
        }
        for key in s.secret_env.0.keys() {
            let shape = key.bytes().next().is_some_and(|b| b.is_ascii_uppercase() || b == b'_')
                && key.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_');
            if !shape || FORBIDDEN_ENV.contains(&key.as_str()) || key.starts_with("DYLD_") || key.starts_with("GIT_CONFIG") {
                return Err(invalid("secretEnv key"));
            }
        }
        Ok(s)
    }

    pub fn fast(&self) -> bool {
        self.speed.as_deref() == Some("fast")
    }

    /// Only direct chat can start a CLI. A local Claude login never accepts injected credentials.
    pub fn auth_allowed(&self) -> bool {
        match (self.auth, self.agent, self.mode) {
            (_, _, RunMode::Scheduled) => false,
            (auth, Agent::OpenCode, _) => auth == AuthKind::ApiKey
                && self.secret_env.0.len() == 1
                && self.secret_env.0.get("ANTHROPIC_API_KEY").is_some_and(|key| !key.trim().is_empty()),
            (AuthKind::ApiKey, _, _) => true,
            (AuthKind::LocalLogin, Agent::ClaudeCode, _) => self.secret_env.0.is_empty(),
            (AuthKind::LocalLogin, Agent::Agy, _) => true,
            (AuthKind::LocalLogin, _, RunMode::Interactive) => true,

        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Decision {
    Allow,
    Deny,
    Cancel,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum SessionInput {
    #[serde(rename = "message", rename_all = "camelCase")]
    Message { run_id: String, text: String },
    #[serde(rename = "permission", rename_all = "camelCase")]
    Permission { run_id: String, request_id: String, decision: Decision },
}

impl SessionInput {
    pub fn parse(payload: Value) -> Result<Self, BridgeError> {
        let invalid = |m: &str| BridgeError::new(ErrorCode::InvalidPayload, m);
        let s: SessionInput = serde_json::from_value(payload).map_err(|_| invalid("session.input payload does not match"))?;
        match &s {
            SessionInput::Message { run_id, text } => {
                if !is_run_id(run_id) || text.is_empty() || text.len() > 100_000 {
                    return Err(invalid("message"));
                }
            }
            SessionInput::Permission { run_id, request_id, .. } => {
                if !is_run_id(run_id) || request_id.is_empty() || request_id.len() > 128 {
                    return Err(invalid("permission"));
                }
            }
        }
        Ok(s)
    }
    pub fn run_id(&self) -> &str {
        match self {
            SessionInput::Message { run_id, .. } | SessionInput::Permission { run_id, .. } => run_id,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CancelReason {
    User,
    PauseAll,
    Budget,
    Revoked,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SessionCancel {
    One { run_id: String, reason: CancelReason },
    All { reason: CancelReason },
}

impl SessionCancel {
    pub fn parse(payload: Value) -> Result<Self, BridgeError> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Raw {
            run_id: Option<String>,
            all: Option<bool>,
            reason: CancelReason,
        }
        let invalid = || BridgeError::new(ErrorCode::InvalidPayload, "session.cancel payload does not match");
        let raw: Raw = serde_json::from_value(payload).map_err(|_| invalid())?;
        match (raw.run_id, raw.all) {
            (_, Some(true)) => Ok(SessionCancel::All { reason: raw.reason }),
            (Some(run_id), None | Some(false)) if is_run_id(&run_id) => Ok(SessionCancel::One { run_id, reason: raw.reason }),
            _ => Err(invalid()),
        }
    }
}

/// Command payloads for `agents.detect` and `projects.list` must be objects (`{}`).
pub fn expect_empty_object(payload: &Value) -> Result<(), BridgeError> {
    if payload.is_object() {
        Ok(())
    } else {
        Err(BridgeError::new(ErrorCode::InvalidPayload, "payload must be an object"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NONCE: &str = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

    #[test]
    fn allowlist_round_trips_and_rejects_unknown() {
        assert_eq!(
            RelayCommand::ALL.map(RelayCommand::name),
            ["agents.update", "agents.detect", "session.start", "session.input", "session.cancel", "projects.list", "folders.remove", "folders.request"]
        );
        for c in RelayCommand::ALL {
            assert_eq!(RelayCommand::parse(c.name()), Some(c));
        }
        assert_eq!(RelayCommand::parse("shell.exec"), None);
        assert_eq!(RelayCommand::parse("SESSION.START"), None);
    }

    #[test]
    fn negotiates_before_dispatch() {
        assert_eq!(negotiate(&[1]), Some(1));
        assert_eq!(negotiate(&[1, 2]), Some(2));
        assert_eq!(negotiate(&[3]), None);
        assert_eq!(challenge_message(2, "dsk_a", "n"), "duckbot-relay-v2\ndsk_a\nn");
        for name in RESERVED_V2 {
            assert_eq!(RelayCommand::parse(name), None);
            assert_eq!(refused_command(1, name).code, ErrorCode::UnknownCommand);
            assert_eq!(refused_command(2, name).code, ErrorCode::CommandDisabled);
        }
        let frame = r#"{"v":1,"kind":"command","name":"session.start","id":"c"}"#;
        assert_eq!(parse_relay_frame(frame, 2), Err(FrameError::WrongVersion));
    }

    #[test]
    fn parses_relay_frames() {
        let c = parse_relay_frame(&format!(r#"{{"v":1,"kind":"hello.challenge","nonce":"{NONCE}","serverTime":1,"protocols":[1]}}"#), 1).unwrap();
        assert_eq!(c, RelayFrame::Challenge { nonce: NONCE.into(), protocols: vec![1] });
        let ok = parse_relay_frame(r#"{"v":1,"kind":"hello.ok","desktopId":"dsk_x","heartbeatMs":30000,"maxFrameBytes":262144,"extra":1}"#, 1).unwrap();
        assert_eq!(ok, RelayFrame::Ok { desktop_id: "dsk_x".into(), desk_connection: None, heartbeat_ms: 30000, max_frame_bytes: 262144 });
        let cmd = parse_relay_frame(r#"{"v":1,"kind":"command","id":"c1","name":"agents.detect","payload":{},"deadlineMs":10000}"#, 1).unwrap();
        assert!(matches!(cmd, RelayFrame::Command { ref name, deadline_ms: Some(10000), .. } if name == "agents.detect"));
        let live = r#"{"v":2,"kind":"hello.ok","desktopId":"dsk_x","deskConnection":"connection"}"#;
        assert!(matches!(parse_relay_frame(live, 2), Ok(RelayFrame::Ok { desk_connection: Some(key), .. }) if key == "connection"));
        let desk = r#"{"v":2,"kind":"desk","deskItemId":"desk_1","itemKind":"approval"}"#;
        assert_eq!(parse_relay_frame(desk, 2), Ok(RelayFrame::Desk));
        assert_eq!(parse_relay_frame(r#"{"v":1,"kind":"pong"}"#, 1).unwrap(), RelayFrame::Pong);
        assert_eq!(parse_relay_frame(r#"{"v":1,"kind":"revoked"}"#, 1).unwrap(), RelayFrame::Revoked);
        assert_eq!(parse_relay_frame(r#"{"v":1,"kind":"future.thing"}"#, 1).unwrap(), RelayFrame::Ignored);
        assert_eq!(parse_relay_frame(r#"{"v":2,"kind":"pong"}"#, 1), Err(FrameError::WrongVersion));
        assert_eq!(parse_relay_frame("nope", 1), Err(FrameError::NotJson));
        assert!(parse_relay_frame(r#"{"v":1,"kind":"hello.challenge","nonce":"short"}"#, 1).is_err());
        assert!(parse_relay_frame(&format!(r#"{{"v":1,"kind":"command","id":"{}","name":"x"}}"#, "a".repeat(65)), 1).is_err());
    }

    #[test]
    fn builds_daemon_frames() {
        let auth: Value = serde_json::from_str(&hello_auth(1, "dsk_a", "sig", "0.1.0", Some("Mac"), &["run_1".into()])).unwrap();
        assert_eq!(auth["kind"], "hello.auth");
        assert_eq!(auth["platform"], std::env::consts::OS);
        assert_eq!(auth["capabilities"], json!({ "screenView": false, "screenInput": false, "terminal": false, "runOutput": false }));
        assert_eq!(auth["protocol"], 1);
        assert_eq!(auth["activeRuns"][0], "run_1");
        let err: Value = serde_json::from_str(&result_err(1, "c1", &BridgeError::new(ErrorCode::UnknownCommand, "nope"))).unwrap();
        assert_eq!(err["ok"], false);
        assert_eq!(err["error"]["code"], "unknown_command");
        let ev: Value = serde_json::from_str(&event_frame(1, "session.event", json!({"seq":1}), 5)).unwrap();
        assert_eq!((ev["kind"].as_str(), ev["at"].as_u64()), (Some("event"), Some(5)));
        assert_eq!(challenge_message(1, "dsk_a", "n"), "duckbot-relay-v1\ndsk_a\nn");
        assert_eq!(PING_FRAME, r#"{"v":1,"kind":"ping"}"#);
    }

    fn start(extra: Value) -> Value {
        let mut base = json!({
            "runId": "run_abc", "agent": "claude-code", "projectDir": "/tmp/x", "prompt": "hi",
            "mode": "interactive", "auth": "api_key", "secretEnv": {"ANTHROPIC_API_KEY": "sk-secret"},
            "budget": {"maxSeconds": 60}, "branch": "duckbot/run_abc"
        });
        for (k, v) in extra.as_object().unwrap() {
            base[k] = v.clone();
        }
        base
    }

    #[test]
    fn session_start_validation() {
        let s = SessionStart::parse(start(json!({}))).unwrap();
        assert_eq!(s.base_ref, "HEAD");
        assert!(!format!("{s:?}").contains("sk-secret"));
        for bad in [
            json!({"runId": "abc"}),
            json!({"agent": "gemini"}),
            json!({"budget": {"maxSeconds": 1}}),
            json!({"branch": "--upload-pack=x"}),
            json!({"branch": "a..b"}),
            json!({"baseRef": "-x"}),
            json!({"secretEnv": {"PATH": "/evil"}}),
            json!({"secretEnv": {"DYLD_INSERT_LIBRARIES": "x"}}),
            json!({"secretEnv": {"lower": "x"}}),
            json!({"model": "--dangerously-skip-permissions"}),
            json!({"mode": "background"}),
        ] {
            assert_eq!(SessionStart::parse(start(bad.clone())).unwrap_err().code, ErrorCode::InvalidPayload, "{bad}");
        }
    }

    #[test]
    fn exact_effort_and_speed() {
        let args = |agent: &str, extra: Value| {
            let mut payload = start(json!({"agent": agent}));
            for (k, v) in extra.as_object().unwrap() {
                payload[k] = v.clone();
            }
            let s = SessionStart::parse(payload).unwrap();
            crate::vendors::invocation(s.agent, &s).args
        };
        let effort = |extra: Value| {
            let args = args("claude-code", extra);
            args.iter().position(|a| a == "--effort").map(|i| args[i + 1].clone())
        };
        for level in ["xhigh", "max"] {
            assert_eq!(effort(json!({"effort": "high", "exactEffort": level})).as_deref(), Some(level));
        }
        assert_eq!(effort(json!({"effort": "high"})).as_deref(), Some("high"));
        assert_eq!(effort(json!({})), None);
        // Values from a newer server.
        assert_eq!(effort(json!({"effort": "high", "exactEffort": "--ultra"})).as_deref(), Some("high"));
        assert_eq!(effort(json!({"effort": "low", "exactEffort": "max"})).as_deref(), Some("low"));
        assert!(SessionStart::parse(start(json!({"effort": "xhigh"}))).is_err());

        assert_eq!(args("codex", json!({"speed": "fast"})), ["-c", "service_tier=\"fast\"", "app-server"]);
        for speed in [json!({}), json!({"speed": "ultrafast"})] {
            assert_eq!(args("codex", speed), ["app-server"]);
        }
        assert!(!args("claude-code", json!({"speed": "fast"})).iter().any(|a| a.contains("service_tier")));
    }

    #[test]
    fn auth_policy() {
        let s = |agent: &str, mode: &str, auth: &str| {
            SessionStart::parse(start(json!({"agent": agent, "mode": mode, "auth": auth}))).unwrap().auth_allowed()
        };
        assert!(!s("claude-code", "scheduled", "api_key"));
        assert!(!s("claude-code", "scheduled", "local_login"));
        assert!(!s("claude-code", "interactive", "local_login")); // Injected credential.
        let local=SessionStart::parse(start(json!({"agent":"claude-code","mode":"interactive","auth":"local_login","secretEnv":{}}))).unwrap();
        assert!(local.auth_allowed());
        let inv=crate::vendors::invocation(Agent::ClaudeCode,&local);
        assert!(!inv.args.iter().any(|a|a=="--bare"));
        assert!(inv.args.iter().any(|a|a=="--permission-prompt-tool"));
        assert!(!s("codex", "scheduled", "local_login"));
        assert!(!s("agy", "scheduled", "local_login"));
    }

    #[test]
    fn session_input_and_cancel() {
        assert_eq!(
            SessionInput::parse(json!({"runId":"run_a","type":"permission","requestId":"perm_1","decision":"deny"})).unwrap(),
            SessionInput::Permission { run_id: "run_a".into(), request_id: "perm_1".into(), decision: Decision::Deny }
        );
        assert!(SessionInput::parse(json!({"runId":"run_a","type":"permission","requestId":"p","decision":"allow_session"})).is_err());
        assert!(SessionInput::parse(json!({"runId":"run_a","type":"message","text":""})).is_err());
        assert_eq!(
            SessionCancel::parse(json!({"all":true,"reason":"pause_all"})).unwrap(),
            SessionCancel::All { reason: CancelReason::PauseAll }
        );
        assert_eq!(
            SessionCancel::parse(json!({"runId":"run_a","reason":"user"})).unwrap(),
            SessionCancel::One { run_id: "run_a".into(), reason: CancelReason::User }
        );
        assert!(SessionCancel::parse(json!({"reason":"user"})).is_err());
    }

    #[test]
    fn ids_and_chunks() {
        assert!(is_desktop_id("dsk_0123456789abcdefghijklmnop"));
        assert!(!is_desktop_id("dsk_0123456789ABCDEFGHIJKLMNOP"));
        assert!(is_run_id("run_A-b_1"));
        assert!(!is_run_id("run_"));
        assert!(!is_run_id("run_a/b"));
        let chunks = chunk_text(&"é".repeat(10), 5);
        assert!(chunks.iter().all(|c| c.len() <= 5));
        assert_eq!(chunks.concat(), "é".repeat(10));
        assert_eq!(truncate("héllo", 2), "h");
    }
}
