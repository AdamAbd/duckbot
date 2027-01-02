//! Coding Agent runner: one session per Run.
//!
//! State machine per Run: `starting` -> `running` <-> `waiting` (permission open) -> done
//! (`succeeded` | `failed` | `cancelled` | `timed_out`). Exactly one `session.done` per started
//! Run, always after its last `session.event`.
//!
//! - Official binaries only, in a new git worktree, vendor sandbox on, clean environment plus
//!   the per-Run `secretEnv` (never logged, never stored, never sent back).
//! - Each child is the leader of its own process group. Stop = SIGTERM to the group, SIGKILL
//!   after 3 s, so every Run ends within 5 s of a cancel.
//! - Never reads vendor login tokens (ADR 0009, ADR 0010).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::ChildStdin;
use tokio::sync::{oneshot, watch};

use super::agents::{self, AgentLocator, Login};
use super::folders::{is_within, FolderAllowlist, FolderError};
use super::limits::{self, Limits, Snapshot};
use super::protocol::{
    chunk_text, events, now_ms, truncate, Agent, AuthKind, BridgeError, CancelReason, Decision, ErrorCode, RunMode, SessionInput,
    SessionStart, MAX_ACTIVE_RUNS, MAX_EVENT_TEXT,
};
use super::vendors::{self, Parsed};
use super::worktree::{git_env, Git, Worktree};

/// SIGTERM, then SIGKILL after this long (§6.4).
pub const KILL_GRACE: Duration = Duration::from_secs(3);
/// Upper bound for a cancel to finish (§6.4).
pub const STOP_DEADLINE: Duration = Duration::from_secs(5);
/// How long a finished Claude Code Run waits for the answer to `/usage`.
const USAGE_DEADLINE: Duration = Duration::from_secs(5);
const MAX_LINE: u64 = 1024 * 1024;
const MAX_STDERR_EVENTS: u32 = 200;

/// Output of the runner. The Bridge service forwards `Relay` to the relay socket and the rest
/// to the Desktop UI (tray, notifications, SPA events).
#[derive(Debug, Clone)]
pub enum RunnerOut {
    Relay { name: &'static str, payload: Value },
    Usage(Snapshot),
    Started(SessionInfo),
    SessionsChanged,
}

pub type Sink = Arc<dyn Fn(RunnerOut) + Send + Sync>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SessionState {
    Running,
    Waiting,
    Stopping,
}

/// Run metadata shown in the Desktop UI (`bridge_sessions_list`). No prompt, no Secret.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    pub run_id: String,
    pub agent: Agent,
    pub mode: RunMode,
    pub auth: AuthKind,
    pub branch: String,
    pub worktree: String,
    pub started_at: u64,
    pub state: SessionState,
    pub pid: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EndCause {
    Exited,
    Stopped(CancelReason),
    TimedOut,
}

/// Largest command and its other values in one `session.permission`, as JSON (the frame limit is 256 KiB).
const MAX_COMMAND_JSON: usize = 200_000;

/// Folder of an action, for the Approval. `None`: the Run folder. A folder in the worktree of the Run
/// is shown as the same folder of the project.
fn action_folder(project: &str, run: &Path, action: &str) -> Option<String> {
    let real = |p: &Path| p.canonicalize().unwrap_or_else(|_| p.to_path_buf());
    let path = real(&run.join(action));
    match path.strip_prefix(real(run)) {
        Ok(rel) if rel.as_os_str().is_empty() => None,
        Ok(rel) => Some(Path::new(project).join(rel).to_string_lossy().into_owned()),
        Err(_) => Some(path.to_string_lossy().into_owned()),
    }
    .map(|f| truncate(&f, 4096))
}

struct Pending {
    vendor_id: String,
    input: Value,
}

struct Session {
    project: String,
    cwd: PathBuf,
    info: Mutex<SessionInfo>,
    agent: Agent,
    stdin: tokio::sync::Mutex<Option<ChildStdin>>,
    pending: Mutex<HashMap<String, Pending>>,
    perm_counter: AtomicU64,
    seq: Arc<AtomicU64>,
    /// User messages sent minus turns finished (Claude keeps stdin open between turns).
    open_turns: AtomicI64,
    stop_tx: Mutex<Option<oneshot::Sender<CancelReason>>>,
    done_rx: watch::Receiver<bool>,
    summary: Mutex<Option<String>>,
    turn_error: Mutex<bool>,
    pr_url: Mutex<Option<String>>,
    /// Vendor limits seen in this Run. `None` = this Run must not send limits.
    limits: Option<Mutex<Limits>>,
    /// The User has the full answer. The next Claude Code lines answer `/usage`.
    asked_usage: AtomicBool,
}

struct Reservation {
    agent: Agent,
    project: String,
    stopped: bool,
}

pub struct Runner {
    server_scope: String,
    locator: AgentLocator,
    folders: Arc<FolderAllowlist>,
    sink: Sink,
    updating: Mutex<std::collections::HashSet<Agent>>,
    sessions: Mutex<HashMap<String, Arc<Session>>>,
    /// Runs that are starting. Lock `sessions` first, then `reserved`.
    reserved: Mutex<HashMap<String, Reservation>>,
}

fn emit_event(sink: &Sink, run_id: &str, seq: &AtomicU64, kind: &str, text: Option<String>, tool: Option<String>, data: Option<Value>) {
    let chunks = match text {
        Some(t) if t.len() > MAX_EVENT_TEXT => chunk_text(&t, MAX_EVENT_TEXT).into_iter().map(Some).collect(),
        other => vec![other],
    };
    for chunk in chunks {
        let mut payload = json!({ "runId": run_id, "seq": seq.fetch_add(1, Ordering::SeqCst) + 1, "type": kind });
        if let Some(t) = chunk {
            payload["text"] = json!(t);
        }
        if let Some(tool) = &tool {
            payload["tool"] = json!(truncate(tool, 100));
        }
        if let Some(d) = &data {
            payload["data"] = d.clone();
        }
        sink(RunnerOut::Relay {
            name: events::SESSION_EVENT,
            payload,
        });
    }
}

/// Stop the Run's whole process tree (`platform::kill_tree`: `killpg` on Unix, `taskkill /T` on Windows).
fn kill_group(pgid: i32, force: bool) {
    if pgid > 1 {
        super::platform::kill_tree(pgid as u32, force);
    }
}

/// Read lines with a length cap; an over-long line is cut and the rest of it dropped.
async fn read_capped_line<R: AsyncRead + Unpin>(reader: &mut BufReader<R>, buf: &mut Vec<u8>) -> std::io::Result<usize> {
    buf.clear();
    let n = (&mut *reader).take(MAX_LINE).read_until(b'\n', buf).await?;
    if n as u64 == MAX_LINE && buf.last() != Some(&b'\n') {
        let mut sink = Vec::new();
        loop {
            sink.clear();
            let m = (&mut *reader).take(MAX_LINE).read_until(b'\n', &mut sink).await?;
            if m == 0 || sink.last() == Some(&b'\n') {
                break;
            }
        }
    }
    Ok(n)
}

fn stopped_early() -> BridgeError {
    BridgeError::new(ErrorCode::Internal, "the Run was stopped before it started")
}

impl Runner {
    #[cfg(test)]
    fn new(locator: AgentLocator, folders: Arc<FolderAllowlist>, sink: Sink) -> Arc<Self> {
        Self::for_server(locator, folders, sink, "https://first.example")
    }

    pub fn for_server(locator: AgentLocator, folders: Arc<FolderAllowlist>, sink: Sink, origin: &str) -> Arc<Self> {
        Arc::new(Self {
            server_scope: crate::server_scope(origin),
            locator,
            folders,
            sink,
            updating: Mutex::default(),
            sessions: Mutex::new(HashMap::new()),
            reserved: Mutex::new(HashMap::new()),
        })
    }

    pub fn locator(&self) -> &AgentLocator {
        &self.locator
    }

    pub fn list(&self) -> Vec<SessionInfo> {
        let mut out: Vec<SessionInfo> = self
            .sessions
            .lock()
            .unwrap()
            .values()
            .map(|s| s.info.lock().unwrap().clone())
            .collect();
        out.sort_by_key(|s| s.started_at);
        out
    }

    pub fn active_run_ids(&self) -> Vec<String> {
        self.list().into_iter().map(|s| s.run_id).collect()
    }

    pub async fn update(&self, agent: Agent) -> Result<Value, BridgeError> {
        {
            let sessions = self.sessions.lock().unwrap();
            let reserved = self.reserved.lock().unwrap();
            if sessions.values().any(|s| s.agent == agent)
                || reserved.values().any(|r| r.agent == agent)
                || !self.updating.lock().unwrap().insert(agent)
            {
                return Err(BridgeError::new(ErrorCode::SessionBusy, "Coding Agent in use"));
            }
        }
        let result = agents::update(&self.locator, agent, Duration::from_secs(120)).await;
        self.updating.lock().unwrap().remove(&agent);
        result.map(|version| json!({"version":version}))
            .ok_or_else(|| BridgeError::new(ErrorCode::Internal, "Update failed"))
    }

    fn reserve(&self, run_id: &str, project: &str, agent: Agent) -> Result<(), BridgeError> {
        let sessions = self.sessions.lock().unwrap();
        let mut reserved = self.reserved.lock().unwrap();
        if self.updating.lock().unwrap().contains(&agent) {
            return Err(BridgeError::new(ErrorCode::SessionBusy, "Coding Agent is updating"));
        }
        if sessions.contains_key(run_id) || reserved.contains_key(run_id) {
            return Err(BridgeError::new(ErrorCode::SessionBusy, "this Run is already active"));
        }
        if sessions.len() + reserved.len() >= MAX_ACTIVE_RUNS {
            return Err(BridgeError::new(ErrorCode::SessionBusy, "too many active Runs on this Desktop"));
        }
        reserved.insert(run_id.to_string(), Reservation { agent, project: project.to_owned(), stopped: false });
        Ok(())
    }

    fn unreserve(&self, run_id: &str) {
        self.reserved.lock().unwrap().remove(run_id);
    }

    /// Error when a starting Run was stopped. Called between the start steps.
    fn check_not_stopped(&self, run_id: &str) -> Result<(), BridgeError> {
        match self.reserved.lock().unwrap().get(run_id) {
            Some(r) if r.stopped => Err(stopped_early()),
            _ => Ok(()),
        }
    }

    /// Move a Run from `reserved` to `sessions` in one step, so each Stop sees it in one of them.
    fn register(&self, run_id: &str, session: Arc<Session>) -> Result<(), BridgeError> {
        let mut sessions = self.sessions.lock().unwrap();
        let mut reserved = self.reserved.lock().unwrap();
        if reserved.remove(run_id).is_some_and(|r| r.stopped) {
            return Err(stopped_early());
        }
        sessions.insert(run_id.to_string(), session);
        Ok(())
    }

    /// Keep the same locks as reserve and register until the allowlist change is complete.
    pub fn remove_folder(&self, id: &str) -> Result<bool, FolderError> {
        let sessions = self.sessions.lock().unwrap();
        let reserved = self.reserved.lock().unwrap();
        let Some(folder) = self.folders.list().into_iter().find(|f| f.id == id) else {
            return Ok(false);
        };
        let root = Path::new(&folder.path);
        let uses = |project: &str| {
            let path = Path::new(project);
            path.is_absolute() && (is_within(path, root) || path.canonicalize().is_ok_and(|p| is_within(&p, root)))
        };
        if sessions.values().any(|s| uses(&s.project)) || reserved.values().any(|r| uses(&r.project)) {
            return Err(FolderError::InUse);
        }
        self.folders.remove(id)
    }

    /// Active Runs and Runs that are starting.
    pub fn stoppable_run_ids(&self) -> Vec<String> {
        let sessions = self.sessions.lock().unwrap();
        let reserved = self.reserved.lock().unwrap();
        sessions.keys().chain(reserved.keys()).cloned().collect()
    }

    /// `session.start`. Returns when the process has started (§6.2).
    pub async fn start(self: &Arc<Self>, start: SessionStart) -> Result<Value, BridgeError> {
        if !start.auth_allowed() {
            return Err(BridgeError::new(
                ErrorCode::AuthNotAllowed,
                "this auth is not allowed for this agent and mode",
            ));
        }
        self.reserve(&start.run_id, &start.project_dir, start.agent)?;
        let result = self.start_reserved(start.clone()).await;
        self.unreserve(&start.run_id);
        result
    }

    async fn start_reserved(self: &Arc<Self>, start: SessionStart) -> Result<Value, BridgeError> {
        let not_allowed = || BridgeError::new(ErrorCode::FolderNotAllowed, "projectDir is not inside an allowed folder");
        let bin = self
            .locator
            .find(start.agent.binary())
            .ok_or_else(|| BridgeError::new(ErrorCode::AgentNotInstalled, "the Coding Agent is not installed on this Desktop"))?;
        let isolated = if start.agent == Agent::OpenCode {
            if !cfg!(any(target_os = "macos", target_os = "linux")) {
                return Err(BridgeError::new(ErrorCode::AuthNotAllowed, "OpenCode needs macOS or Linux."));
            }
            let detected = agents::detect_one(&self.locator, start.agent).await;
            if detected.version.as_deref() != Some("2.7.0") {
                return Err(BridgeError::new(ErrorCode::AgentNotInstalled, "Install OpenCode 2.7.0 on this Desktop."));
            }
            Some(super::opencode::prepare().map_err(|_| BridgeError::new(ErrorCode::Internal, "Cannot prepare OpenCode"))?)
        } else { None };
        if start.auth == AuthKind::LocalLogin {
            let detected = agents::detect_one(&self.locator, start.agent).await;
            if detected.login == Login::SignedOut || (start.agent == Agent::ClaudeCode && detected.login != Login::SignedIn) {
                return Err(BridgeError::new(
                    ErrorCode::AgentNotSignedIn,
                    "the Coding Agent is signed out on this Desktop",
                ));
            }
        }
        self.check_not_stopped(&start.run_id)?;
        let private = start.project_dir.strip_prefix("@bot/");
        if start.read_only && start.agent != Agent::Codex {
            return Err(not_allowed());
        }
        let project = if let Some(id) = private {
            if id.len() != 64 || !id.bytes().all(|c| c.is_ascii_hexdigit()) {
                return Err(not_allowed());
            }
            let home = self.locator.home.canonicalize().map_err(|_| not_allowed())?;
            let mut path = home;
            // Never reuse a legacy folder whose server is unknown.
            let scope = (!self.server_scope.is_empty()).then_some(["servers", self.server_scope.as_str()]);
            for name in [".duckbot", "bots"].into_iter().chain(scope.into_iter().flatten()).chain([id]) {
                path.push(name);
                if !path.exists() {
                    std::fs::create_dir(&path).map_err(|_| not_allowed())?;
                }
                if path.canonicalize().ok().as_ref() != Some(&path) || !path.is_dir() {
                    return Err(not_allowed());
                }
            }
            path
        } else {
            self.folders.resolve(&start.project_dir).map_err(|e| match e {
                FolderError::Invalid(_) => BridgeError::new(ErrorCode::InvalidPayload, "projectDir"),
                _ => not_allowed(),
            })?
        };
        let (cwd, wt) = if private.is_some() || start.read_only {
            (project.clone(), None)
        } else {
            let git = Git::new(&self.locator).ok_or_else(|| BridgeError::new(ErrorCode::Internal, "Git is not installed"))?;
            let root = git
                .repo_root(&project)
                .await
                .map_err(|_| BridgeError::new(ErrorCode::NotAGitRepo, "Choose a Git repository to edit code."))?;
            self.folders.resolve(&root.to_string_lossy()).map_err(|_| not_allowed())?;
            let wt = git
                .create(&root, &self.server_scope, &start.run_id, &start.branch, &start.base_ref)
                .await
                .map_err(|e| match e {
                    super::worktree::GitError::Failed("branch is the default branch") => {
                        BridgeError::new(ErrorCode::PushBlocked, "the Run branch cannot be the default branch")
                    }
                    _ => BridgeError::new(ErrorCode::Internal, "could not create the git worktree"),
                })?;
            // Same relative folder inside the worktree as `projectDir` inside the repository.
            let cwd = match project.strip_prefix(&root) {
                Ok(rel) if !rel.as_os_str().is_empty() => wt.path.join(rel),
                _ => wt.path.clone(),
            };
            if !is_within(&cwd, &wt.path) {
                return Err(not_allowed());
            }

            (cwd, Some(wt))
        };
        if private.is_none() {
            self.folders.resolve(&start.project_dir).map_err(|_| not_allowed())?;
        }
        if let Err(e) = self.check_not_stopped(&start.run_id) {
            self.discard(&wt).await;
            return Err(e);
        }
        let inv = vendors::invocation(start.agent, &start);
        let mut cmd = self.locator.command(&bin);
        if let Some(home) = isolated.as_ref() {
            super::opencode::configure(&mut cmd, home.path());
        }
        cmd.args(&inv.args)
            .current_dir(&cwd)
            .envs(wt.as_ref().map(git_env).unwrap_or_default())
            .envs(start.secret_env.0.iter())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        super::platform::own_process_group(&mut cmd);
        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(_) => {
                self.discard(&wt).await;
                return Err(BridgeError::new(ErrorCode::Internal, "the Coding Agent did not start"));
            }
        };
        let pid = child.id().unwrap_or(0);
        let pgid = pid as i32;
        let mut stdin = child.stdin.take();
        if let Some(s) = stdin.as_mut() {
            for line in &inv.initial_stdin {
                let _ = s.write_all(line.as_bytes()).await;
                let _ = s.write_all(b"\n").await;
            }
            let _ = s.flush().await;
        }
        if inv.close_stdin {
            stdin = None;
        }

        let (stop_tx, stop_rx) = oneshot::channel();
        let (done_tx, done_rx) = watch::channel(false);
        let info = SessionInfo {
            run_id: start.run_id.clone(),
            agent: start.agent,
            mode: start.mode,
            auth: start.auth,
            branch: wt.as_ref().map(|w| w.branch.clone()).unwrap_or_default(),
            worktree: if wt.is_some() {
                cwd.to_string_lossy().into_owned()
            } else {
                String::new()
            },
            started_at: now_ms(),
            state: SessionState::Running,
            pid,
        };
        let session = Arc::new(Session {
            project: start.project_dir.clone(),
            cwd: cwd.clone(),
            info: Mutex::new(info.clone()),
            agent: start.agent,
            stdin: tokio::sync::Mutex::new(stdin),
            pending: Mutex::new(HashMap::new()),
            perm_counter: AtomicU64::new(0),
            seq: Arc::new(AtomicU64::new(0)),
            open_turns: AtomicI64::new(if start.agent == Agent::ClaudeCode { 1 } else { 0 }),
            stop_tx: Mutex::new(Some(stop_tx)),
            done_rx,
            summary: Mutex::new(None),
            turn_error: Mutex::new(start.agent != Agent::ClaudeCode),
            pr_url: Mutex::new(None),
            limits: limits::sends_limits(&start).then(Mutex::default),
            asked_usage: AtomicBool::new(false),
        });
        if let Err(e) = self.register(&start.run_id, session.clone()) {
            kill_group(pgid, true);
            let _ = tokio::time::timeout(KILL_GRACE, child.wait()).await;
            self.discard(&wt).await;
            return Err(e);
        }
        (self.sink)(RunnerOut::Started(info.clone()));
        (self.sink)(RunnerOut::SessionsChanged);
        emit_event(
            &self.sink,
            &start.run_id,
            &session.seq,
            "status",
            Some("started".into()),
            None,
            Some(json!({ "agent": start.agent, "auth": start.auth, "mode": start.mode, "branch": info.branch, "worktree": info.worktree })),
        );

        // stdout -> events
        let stdout = child.stdout.take();
        let out_task = {
            let me = self.clone();
            let s = session.clone();
            let run_id = start.run_id.clone();
            tokio::spawn(async move {
                let Some(stdout) = stdout else { return };
                let mut reader = BufReader::new(stdout);
                let mut held = String::new();
                let mut buf = Vec::new();
                while let Ok(n) = read_capped_line(&mut reader, &mut buf).await {
                    if n == 0 {
                        break;
                    }
                    let line = String::from_utf8_lossy(&buf).into_owned();
                    if s.agent != Agent::ClaudeCode {
                        use super::rpc::Action;
                        for action in super::rpc::receive(
                            s.agent,
                            &line,
                            &cwd.to_string_lossy(),
                            &start.prompt,
                            start.model.as_deref(),
                            start.effort.as_deref(),
                            start.read_only,
                        ) {
                            match action {
                                // An API key Run does not read limits.
                                Action::AskLimits(_) if s.limits.is_none() => {}
                                Action::Write(v) | Action::AskLimits(v) => {
                                    if Self::write_line(&s, &v.to_string()).await.is_err() {
                                        return;
                                    }
                                }
                                Action::Event(mut event) => {
                                    if s.agent == Agent::OpenCode {
                                        if let Parsed::Event {kind:"text", text:Some(text), ..} = &mut event {
                                            *text = super::opencode::redact_chunk(&mut held, text, &start.secret_env.0["ANTHROPIC_API_KEY"]);
                                            if text.is_empty() { continue; }
                                        }
                                    }
                                    me.handle_parsed(&run_id, &s, event).await;
                                }
                                Action::Limits(new) => me.report_limits(&s, new),
                                Action::End(message) => {
                                    if !held.is_empty() {
                                        me.handle_parsed(&run_id, &s, Parsed::Event { kind:"text", text:Some(std::mem::take(&mut held)), tool:None, data:None }).await;
                                    }
                                    *s.turn_error.lock().unwrap() = message.is_some();
                                    *s.summary.lock().unwrap() = message.map(String::from);
                                    *s.stdin.lock().await = None;
                                    return;
                                }
                            }
                        }
                        continue;
                    }
                    if s.asked_usage.load(Ordering::SeqCst) {
                        me.handle_usage_line(&s, &line).await;
                        continue;
                    }
                    for parsed in vendors::parse_line(s.agent, &line) {
                        me.handle_parsed(&run_id, &s, parsed).await;
                    }
                }
            })
        };
        // stderr -> `stderr` events (bounded)
        let stderr = child.stderr.take();
        let err_task = {
            let silent = session.agent == Agent::OpenCode;
            let sink = self.sink.clone();
            let seq = session.seq.clone();
            let run_id = start.run_id.clone();
            tokio::spawn(async move {
                let Some(stderr) = stderr else { return };
                let mut reader = BufReader::new(stderr);
                let mut buf = Vec::new();
                let mut sent = 0u32;
                while let Ok(n) = read_capped_line(&mut reader, &mut buf).await {
                    if n == 0 {
                        break;
                    }
                    if !silent && sent < MAX_STDERR_EVENTS {
                        let line = String::from_utf8_lossy(&buf).trim_end().to_string();
                        if !line.is_empty() && !line.contains("responses_websocket") && !line.contains("401 Unauthorized") {
                            if line.contains("responses_websocket") || line.contains("401 Unauthorized") {
                                continue;
                            }
                            emit_event(&sink, &run_id, &seq, "stderr", Some(truncate(&line, 4000)), None, None);
                            sent += 1;
                        }
                    }
                }
            })
        };

        // Waiter: exit, stop, or timeout -> kill group -> finish -> `session.done`.
        let max = Duration::from_secs(start.budget.max_seconds);
        let me = self.clone();
        let s = session.clone();
        let run_id = start.run_id.clone();
        tokio::spawn(async move {
            let t0 = Instant::now();
            let mut exit_code = None;
            let cause = tokio::select! {
                status = child.wait() => { exit_code = status.ok().and_then(|s| s.code()); EndCause::Exited }
                reason = stop_rx => EndCause::Stopped(reason.unwrap_or(CancelReason::User)),
                _ = tokio::time::sleep(max) => EndCause::TimedOut,
            };
            if cause != EndCause::Exited {
                s.info.lock().unwrap().state = SessionState::Stopping;
                kill_group(pgid, false);
                match tokio::time::timeout(KILL_GRACE, child.wait()).await {
                    Ok(status) => exit_code = status.ok().and_then(|s| s.code()),
                    Err(_) => {
                        kill_group(pgid, true);
                        let _ = tokio::time::timeout(Duration::from_millis(500), child.wait()).await;
                    }
                }
            }
            // Leftover grandchildren (dev servers, watchers) never outlive the Run.
            kill_group(pgid, true);
            *s.stdin.lock().await = None;
            let _ = tokio::time::timeout(Duration::from_millis(300), out_task).await;
            let _ = tokio::time::timeout(Duration::from_millis(100), err_task).await;
            drop(isolated);
            me.finish(&run_id, &s, wt, cause, exit_code, t0.elapsed()).await;
            let _ = done_tx.send(true);
        });

        Ok(json!({ "runId": start.run_id, "worktree": info.worktree, "branch": info.branch, "agent": start.agent, "auth": start.auth }))
    }

    /// Remove the worktree of a Run that did not start.
    async fn discard(&self, wt: &Option<Worktree>) {
        if let (Some(git), Some(tree)) = (Git::new(&self.locator), wt) {
            git.remove_if_clean(tree).await;
        }
    }

    async fn handle_parsed(&self, run_id: &str, s: &Arc<Session>, parsed: Parsed) {
        match parsed {
            Parsed::Nothing => {}
            Parsed::Event { kind, text, tool, data } => {
                if let Some(url) = text.as_deref().and_then(vendors::find_pull_request_url) {
                    *s.pr_url.lock().unwrap() = Some(url);
                }
                emit_event(&self.sink, run_id, &s.seq, kind, text, tool, data);
            }
            Parsed::Permission {
                vendor_id,
                tool,
                summary,
                detail,
                command,
                cwd,
                rest,
                input,
            } => {
                let contained = s.agent == Agent::ClaudeCode && vendors::contained(&tool, &input, &s.cwd);
                let request_id = format!("perm_{}", s.perm_counter.fetch_add(1, Ordering::SeqCst) + 1);
                s.pending.lock().unwrap().insert(request_id.clone(), Pending { vendor_id, input });
                s.info.lock().unwrap().state = SessionState::Waiting;
                let mut payload = json!({
                    "runId": run_id, "seq": s.seq.fetch_add(1, Ordering::SeqCst) + 1,
                    "requestId": request_id, "tool": tool, "summary": summary,
                });
                if let Some(d) = detail {
                    payload["detail"] = json!(d);
                }
                // The relay refuses a larger frame, and then the User gets no question at all.
                // All or nothing: the server must not take a part for the full action.
                if let Some(c) = command.filter(|c| json!([c, rest]).to_string().len() <= MAX_COMMAND_JSON) {
                    payload["command"] = json!(c);
                    if let Some(rest) = rest {
                        payload["input"] = rest;
                    }
                }
                if let Some(folder) = cwd.and_then(|c| action_folder(&s.project, &s.cwd, &c)) {
                    payload["folder"] = json!(folder);
                }
                if contained {
                    payload["contained"] = json!(true);
                }
                (self.sink)(RunnerOut::Relay {
                    name: events::SESSION_PERMISSION,
                    payload,
                });
                (self.sink)(RunnerOut::SessionsChanged);
            }
            Parsed::TurnDone { summary, error } => {
                if let Some(t) = summary {
                    if let Some(url) = vendors::find_pull_request_url(&t) {
                        *s.pr_url.lock().unwrap() = Some(url);
                    }
                    *s.summary.lock().unwrap() = Some(t);
                }
                *s.turn_error.lock().unwrap() = error;
                // Claude keeps reading stdin: end the session when no follow-up is queued.
                if s.agent == Agent::ClaudeCode && s.open_turns.fetch_sub(1, Ordering::SeqCst) <= 1 {
                    self.end_or_ask_usage(s).await;
                }
            }
        }
    }

    fn report_limits(&self, s: &Session, new: Limits) {
        let Some(limits) = &s.limits else { return };
        let snapshot = {
            let mut limits = limits.lock().unwrap();
            limits.merge(new);
            limits.snapshot(s.agent)
        };
        (self.sink)(RunnerOut::Usage(snapshot));
    }

    /// The last turn is done. Ask Claude Code for its limits in the same session, then end it.
    /// `/usage` is a local command: it starts no Model turn. From here the Run takes no input.
    async fn end_or_ask_usage(&self, s: &Arc<Session>) {
        let mut stdin = s.stdin.lock().await;
        // A follow-up message came in and waits for this lock.
        if s.open_turns.load(Ordering::SeqCst) > 0 {
            return;
        }
        let Some(pipe) = stdin.as_mut().filter(|_| s.limits.is_some()) else {
            *stdin = None;
            return;
        };
        s.asked_usage.store(true, Ordering::SeqCst);
        if pipe.write_all(vendors::CLAUDE_USAGE_LINE.as_bytes()).await.is_err() || pipe.flush().await.is_err() {
            *stdin = None;
        }
        let pid = s.info.lock().unwrap().pid;
        let mut done = s.done_rx.clone();
        tokio::spawn(async move {
            if tokio::time::timeout(USAGE_DEADLINE, done.wait_for(|d| *d)).await.is_err() {
                kill_group(pid as i32, true);
            }
        });
    }

    /// One line after the `/usage` question. It never becomes chat output.
    async fn handle_usage_line(&self, s: &Session, line: &str) {
        let Ok(v) = serde_json::from_str::<Value>(line) else { return };
        if let Some(new) = limits::claude(&v) {
            self.report_limits(s, new);
        }
        if v["type"] == "result" {
            *s.stdin.lock().await = None;
        }
    }

    async fn finish(
        &self,
        run_id: &str,
        s: &Arc<Session>,
        wt: Option<Worktree>,
        cause: EndCause,
        exit_code: Option<i32>,
        elapsed: Duration,
    ) {
        // The result of the last turn is final. `/usage`, a stop, or a timeout after it does not change it.
        let answered = s.asked_usage.load(Ordering::SeqCst);
        let exit_code = exit_code.filter(|code| *code == 0 || !answered);
        let status = match cause {
            _ if answered && cause != EndCause::Stopped(CancelReason::Revoked) => {
                if *s.turn_error.lock().unwrap() {
                    "failed"
                } else {
                    "succeeded"
                }
            }
            EndCause::Stopped(_) => "cancelled",
            EndCause::TimedOut => "timed_out",
            EndCause::Exited if exit_code == Some(0) && !*s.turn_error.lock().unwrap() => "succeeded",
            EndCause::Exited => "failed",
        };
        let mut payload = json!({
            "runId": run_id,
            "status": status,

            "durationMs": elapsed.as_millis() as u64,
        });
        if let (Some(git), Some(wt)) = (Git::new(&self.locator), wt) {
            payload["branch"] = json!(wt.branch);
            if status == "succeeded" {
                git.commit_all(&wt.path, &format!("Duck Bot Run {run_id}")).await;
            }
            if let Some(commit) = git.head_commit(&wt.path).await {
                payload["commit"] = json!(commit);
            }
            git.remove_if_clean(&wt).await;
        }
        if let Some(code) = exit_code {
            payload["exitCode"] = json!(code);
        }
        if let Some(url) = s.pr_url.lock().unwrap().clone() {
            payload["pullRequestUrl"] = json!(url);
        }
        if let Some(summary) = s.summary.lock().unwrap().clone() {
            payload["summary"] = json!(truncate(&summary, 2000));
        }
        payload["seq"] = json!(s.seq.fetch_add(1, Ordering::SeqCst) + 1);
        self.sessions.lock().unwrap().remove(run_id);
        (self.sink)(RunnerOut::Relay {
            name: events::SESSION_DONE,
            payload,
        });
        (self.sink)(RunnerOut::SessionsChanged);
    }

    pub fn stop_revoked(&self) {
        for info in self.list() {
            if let Some(s) = self.get(&info.run_id) {
                if !s.project.starts_with("@bot/") && self.folders.resolve(&s.project).is_err() {
                    *s.summary.lock().unwrap() = Some("Folder access removed.".into());
                    self.signal_stop(&info.run_id, CancelReason::Revoked);
                }
            }
        }
    }
    fn get(&self, run_id: &str) -> Option<Arc<Session>> {
        self.sessions.lock().unwrap().get(run_id).cloned()
    }

    async fn write_line(s: &Session, line: &str) -> Result<(), BridgeError> {
        let mut guard = s.stdin.lock().await;
        let stdin = guard
            .as_mut()
            .filter(|_| !s.asked_usage.load(Ordering::SeqCst))
            .ok_or_else(|| BridgeError::new(ErrorCode::SessionNotFound, "the Run no longer takes input"))?;
        let ok = stdin.write_all(line.as_bytes()).await.is_ok() && stdin.write_all(b"\n").await.is_ok() && stdin.flush().await.is_ok();
        if ok {
            Ok(())
        } else {
            Err(BridgeError::new(ErrorCode::SessionNotFound, "the Run no longer takes input"))
        }
    }

    /// `session.input`.
    pub async fn input(&self, input: SessionInput) -> Result<Value, BridgeError> {
        let s = self
            .get(input.run_id())
            .ok_or_else(|| BridgeError::new(ErrorCode::SessionNotFound, "no active Run with this runId"))?;
        match input {
            SessionInput::Message { text, .. } => {
                let line = vendors::user_message(s.agent, &text).ok_or_else(|| {
                    BridgeError::new(ErrorCode::InvalidPayload, "this Coding Agent mode does not take follow-up messages")
                })?;
                s.open_turns.fetch_add(1, Ordering::SeqCst);
                if let Err(e) = Self::write_line(&s, &line).await {
                    s.open_turns.fetch_sub(1, Ordering::SeqCst);
                    return Err(e);
                }
            }
            SessionInput::Permission { request_id, decision, .. } => {
                let pending = s
                    .pending
                    .lock()
                    .unwrap()
                    .remove(&request_id)
                    .ok_or_else(|| BridgeError::new(ErrorCode::RequestNotFound, "no open permission request with this requestId"))?;
                let line = vendors::permission_response(s.agent, &pending.vendor_id, &pending.input, decision)
                    .ok_or_else(|| BridgeError::new(ErrorCode::Internal, "this Coding Agent has no permission channel"))?;
                Self::write_line(&s, &line).await?;
                if s.pending.lock().unwrap().is_empty() {
                    s.info.lock().unwrap().state = SessionState::Running;
                }
                (self.sink)(RunnerOut::SessionsChanged);
                if decision == Decision::Cancel && s.agent != Agent::ClaudeCode {
                    let run_id = s.info.lock().unwrap().run_id.clone();
                    self.signal_stop(&run_id, CancelReason::User);
                }
            }
        }
        Ok(json!({ "accepted": true }))
    }

    /// Signal a Run to stop without waiting. Returns true if it was active or starting.
    pub fn signal_stop(&self, run_id: &str, reason: CancelReason) -> bool {
        let sessions = self.sessions.lock().unwrap();
        if let Some(s) = sessions.get(run_id) {
            let tx = s.stop_tx.lock().unwrap().take();
            return tx.map(|tx| tx.send(reason).is_ok()).unwrap_or(false);
        }
        match self.reserved.lock().unwrap().get_mut(run_id) {
            Some(r) if !r.stopped => {
                r.stopped = true;
                true
            }
            _ => false,
        }
    }

    /// Stop one Run. Returns true if it was active. Waits until it ended (at most ~5 s).
    pub async fn cancel(&self, run_id: &str, reason: CancelReason) -> bool {
        let sent = self.signal_stop(run_id, reason);
        let _ = tokio::time::timeout(STOP_DEADLINE, async {
            // A starting Run ends at its next start step.
            while self.reserved.lock().unwrap().contains_key(run_id) {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
            if let Some(s) = self.get(run_id) {
                let _ = s.done_rx.clone().wait_for(|d| *d).await;
            }
        })
        .await;
        sent
    }

    /// Stop every active Run in parallel (tray "Pause all Runs", relay stop-all).
    pub async fn stop_all(&self, reason: CancelReason) -> Vec<String> {
        let ids = self.stoppable_run_ids();
        let futures = ids.iter().map(|id| self.cancel(id, reason));
        let results = futures_util::future::join_all(futures).await;
        ids.into_iter().zip(results).filter(|(_, ok)| *ok).map(|(id, _)| id).collect()
    }
}

// Unix-only tests (shell scripts, symlinks, process groups). Windows CI runs the rest.
#[cfg(all(test, unix))]
pub(crate) mod tests {
    use super::*;
    use crate::agents::tests::write_script;
    use crate::worktree::tests::init_repo;

    /// Fake `claude`: answers `--version`/`auth status`, then speaks stream-json: one text line,
    /// one permission request, waits for the decision on stdin, reports it, ends the turn and
    /// exits when stdin closes.
    pub const FAKE_CLAUDE: &str = r#"
case "$1" in
  --version) echo "9.9.9 (Claude Code)"; exit 0;;
  auth) echo '{"loggedIn":true}'; exit 0;;
esac
read first
echo '{"type":"system","subtype":"init"}'
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"Working on it"}]}}'
echo "secret=$ANTHROPIC_API_KEY" > /dev/null
echo '{"type":"control_request","request_id":"req1","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"echo hi","description":"Say hi"}}}'
read decision
case "$decision" in
  *'"behavior":"allow"'*) echo '{"type":"assistant","message":{"content":[{"type":"text","text":"allowed"}]}}';;
  *) echo '{"type":"assistant","message":{"content":[{"type":"text","text":"denied"}]}}';;
esac
echo "line on stderr" >&2
echo '{"type":"result","subtype":"success","is_error":false,"result":"All done https://github.com/acme/app/pull/7"}'
while read more; do :; done
exit 0
"#;

    /// Fake `codex` that hangs (and starts a grandchild that also hangs) until killed.
    pub const FAKE_HANG: &str = r#"
case "$1" in
  --version) echo "codex-cli 0.0.1"; exit 0;;
  login) exit 0;;
esac
echo '{"method":"item/started","params":{"item":{"type":"commandExecution"}}}'
sleep 600 &
trap '' TERM
while true; do sleep 1; done
"#;

    pub struct Fixture {
        pub _dirs: Vec<tempfile::TempDir>,
        pub repo: PathBuf,
        pub bin: PathBuf,
        pub folders: Arc<FolderAllowlist>,
        pub locator: AgentLocator,
    }

    pub fn fixture() -> Fixture {
        let bin_dir = tempfile::tempdir().unwrap();
        let repo_dir = tempfile::tempdir().unwrap();
        let repo = std::fs::canonicalize(repo_dir.path()).unwrap();
        init_repo(&repo);
        write_script(bin_dir.path(), "claude", FAKE_CLAUDE);
        write_script(bin_dir.path(), "codex", FAKE_HANG);
        let locator = AgentLocator::new(vec![bin_dir.path().to_path_buf(), "/usr/bin".into(), "/bin".into()], repo.clone());
        let folders = Arc::new(FolderAllowlist::in_memory());
        folders.add(&repo).unwrap();
        Fixture {
            bin: bin_dir.path().to_path_buf(),
            repo,
            folders,
            locator,
            _dirs: vec![bin_dir, repo_dir],
        }
    }

    pub fn collect() -> (Sink, Arc<Mutex<Vec<(String, Value)>>>) {
        let seen: Arc<Mutex<Vec<(String, Value)>>> = Arc::default();
        let s2 = seen.clone();
        let sink: Sink = Arc::new(move |out| {
            let event = match out {
                RunnerOut::Relay { name, payload } => (name.to_string(), payload),
                RunnerOut::Usage(snapshot) => (events::USAGE_SNAPSHOT.to_string(), json!(snapshot)),
                _ => return,
            };
            s2.lock().unwrap().push(event);
        });
        (sink, seen)
    }

    pub fn start_payload(run_id: &str, agent: &str, dir: &Path) -> SessionStart {
        SessionStart::parse(json!({
            "runId": run_id, "agent": agent, "projectDir": dir.to_str().unwrap(), "prompt": "Fix it",
            "mode": "interactive", "auth": "api_key", "secretEnv": {"ANTHROPIC_API_KEY": "sk-test-secret"},
            "budget": {"maxSeconds": 60}, "branch": format!("duckbot/{run_id}")
        }))
        .unwrap()
    }

    /// Waits up to 15 s. A Run that times out can need almost 5 s: its limit, `KILL_GRACE`, and the last output.
    async fn wait_for(seen: &Arc<Mutex<Vec<(String, Value)>>>, pred: impl Fn(&(String, Value)) -> bool) -> Value {
        for _ in 0..600 {
            if let Some(found) = seen.lock().unwrap().iter().find(|e| pred(e)) {
                return found.1.clone();
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        panic!("event not seen: {:#?}", seen.lock().unwrap());
    }

    #[test]
    fn names_the_folder_of_an_action() {
        let dir = tempfile::tempdir().unwrap();
        let run = dir.path().join("run");
        std::fs::create_dir_all(run.join("app")).unwrap();
        let at = |p: &Path| action_folder("/code/duckbot", &run, p.to_str().unwrap());
        assert_eq!(at(&run), None);
        assert_eq!(at(&run.join("app")).as_deref(), Some("/code/duckbot/app"));
        // A folder outside the Run is never shown as a folder of the project.
        let outside = dir.path().canonicalize().unwrap();
        assert_eq!(at(&run.join("..")).as_deref(), outside.to_str());
    }

    #[tokio::test]
    async fn streams_permission_and_finishes() {
        let fx = fixture();
        let (sink, seen) = collect();
        let runner = Runner::new(fx.locator.clone(), fx.folders.clone(), sink);
        let result = runner.start(start_payload("run_s1", "claude-code", &fx.repo)).await.unwrap();
        assert_eq!(result["branch"], "duckbot/run_s1");
        let tree = PathBuf::from(result["worktree"].as_str().unwrap());
        assert!(tree.ends_with("worktrees/run_s1"));
        assert!(tree.is_dir());
        assert_eq!(runner.list().len(), 1);

        let perm = wait_for(&seen, |(n, _)| n == "session.permission").await;
        assert_eq!(perm["requestId"], "perm_1");
        assert_eq!(perm["tool"], "Bash");
        assert_eq!(perm["detail"], "echo hi");
        assert_eq!(perm["command"], "echo hi");
        assert!(perm.get("folder").is_none());
        assert_eq!(perm["contained"] == true, cfg!(target_os = "macos"));
        assert_eq!(runner.list()[0].state, SessionState::Waiting);
        // Unknown request id.
        let err = runner
            .input(SessionInput::Permission {
                run_id: "run_s1".into(),
                request_id: "perm_9".into(),
                decision: Decision::Allow,
            })
            .await
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::RequestNotFound);
        runner
            .input(SessionInput::Permission {
                run_id: "run_s1".into(),
                request_id: "perm_1".into(),
                decision: Decision::Allow,
            })
            .await
            .unwrap();

        let done = wait_for(&seen, |(n, _)| n == "session.done").await;
        assert_eq!(done["status"], "succeeded");
        assert_eq!(done["branch"], "duckbot/run_s1");
        assert_eq!(done["pullRequestUrl"], "https://github.com/acme/app/pull/7");
        assert!(done["commit"].is_string());
        let events = seen.lock().unwrap().clone();
        assert!(events.iter().any(|(n, p)| n == "session.event" && p["text"] == "allowed"));
        assert!(events.iter().any(|(n, p)| n == "session.event" && p["type"] == "stderr"));
        // seq is 1..=n with no gap, and done is last.
        let seqs: Vec<u64> = events.iter().map(|(_, p)| p["seq"].as_u64().unwrap()).collect();
        assert_eq!(seqs, (1..=seqs.len() as u64).collect::<Vec<_>>());
        assert_eq!(events.last().unwrap().0, "session.done");
        // The secret never appears in any event.
        assert!(!serde_json::to_string(&events).unwrap().contains("sk-test-secret"));
        assert!(runner.list().is_empty());
        // Clean worktree removed after the Run; the branch stays.
        assert!(!tree.exists());
    }

    /// Fake `claude` that answers one prompt, then runs `$on_usage` for `/usage`. It writes each
    /// `/usage` prompt to the file `asked` beside the script.
    pub fn write_claude_with_usage(fx: &Fixture, on_usage: &str) -> PathBuf {
        let asked = fx.bin.join("asked");
        let body = r#"
case "$1" in
  --version) echo "9.9.9 (Claude Code)"; exit 0;;
  auth) echo '{"loggedIn":true,"email":"canary@example.com"}'; exit 0;;
esac
while read -r line; do
  case "$line" in
    *'"/usage"'*) echo x >> 'ASKED'
ON_USAGE
      ;;
    *) echo '{"type":"assistant","message":{"content":[{"type":"text","text":"Hello"}]}}'
      echo '{"type":"result","subtype":"success","is_error":false,"result":"Hello"}';;
  esac
done
"#;
        let body = body.replace("ASKED", &asked.to_string_lossy()).replace("ON_USAGE", on_usage);
        write_script(&fx.bin, "claude", &body);
        asked
    }

    /// The answer of Claude Code to `/usage`, with account data that must stay on the Desktop.
    pub const USAGE_ANSWER: &str = r#"
echo '{"type":"assistant","session_id":"canary-session","message":{"content":[{"type":"text","text":"canary-report"}]},"usage_report":{"session":{"total_cost_usd":1},"rate_limits":{"account_id":"canary-account","limits":[{"kind":"session","percent":42,"resets_at":"2026-12-27T18:00:00Z","token":"canary-token"},{"kind":"weekly_all","percent":10,"resets_at":null}]}}}'
echo '{"type":"result","subtype":"success","is_error":false,"result":"canary-report"}'
"#;

    fn local_login(run_id: &str, agent: &str, dir: &Path) -> SessionStart {
        let mut start = start_payload(run_id, agent, dir);
        start.auth = AuthKind::LocalLogin;
        start.secret_env.0.clear();
        start
    }

    #[tokio::test]
    async fn claude_sends_its_limits_after_the_answer() {
        let fx = fixture();
        let asked = write_claude_with_usage(&fx, USAGE_ANSWER);
        let (sink, seen) = collect();
        let runner = Runner::new(fx.locator.clone(), fx.folders.clone(), sink);
        runner.start(local_login("run_u1", "claude-code", &fx.repo)).await.unwrap();
        let done = wait_for(&seen, |(n, _)| n == "session.done").await;
        assert_eq!((done["status"].as_str(), done["summary"].as_str()), (Some("succeeded"), Some("Hello")));
        assert_eq!(std::fs::read_to_string(asked).unwrap(), "x\n");
        let usage = wait_for(&seen, |(n, _)| n == "usage.snapshot").await;
        assert_eq!(
            usage,
            json!({"agent": "claude-code", "source": "cli", "limits": [
                {"name": "5h", "usedPercent": 42.0, "resetsAt": 1_798_394_400_000u64}, {"name": "7d", "usedPercent": 10.0}
            ]})
        );
        assert!(!format!("{:?}", seen.lock().unwrap()).contains("canary"), "vendor data left the Desktop");
    }

    /// The Run waits for `/usage`: it takes no input, and Stop does not change the result.
    #[tokio::test]
    async fn an_answered_run_keeps_its_result() {
        let fx = fixture();
        let asked = write_claude_with_usage(&fx, "sleep 600");
        let (sink, seen) = collect();
        let runner = Runner::new(fx.locator.clone(), fx.folders.clone(), sink);
        for (run_id, stop) in [("run_w1", true), ("run_w2", false)] {
            seen.lock().unwrap().clear();
            let _ = std::fs::remove_file(&asked);
            runner.start(local_login(run_id, "claude-code", &fx.repo)).await.unwrap();
            for _ in 0..200 {
                if asked.exists() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(25)).await;
            }
            let follow_up = SessionInput::Message { run_id: run_id.into(), text: "More".into() };
            assert_eq!(runner.input(follow_up).await.unwrap_err().code, ErrorCode::SessionNotFound);
            let t0 = Instant::now();
            if stop {
                runner.cancel(run_id, CancelReason::User).await;
            }
            while !runner.list().is_empty() && t0.elapsed() < Duration::from_secs(20) {
                tokio::time::sleep(Duration::from_millis(25)).await;
            }
            assert!(t0.elapsed() < USAGE_DEADLINE + Duration::from_secs(3), "took {:?}", t0.elapsed());
            let done = wait_for(&seen, |(n, _)| n == "session.done").await;
            assert_eq!((done["status"].as_str(), done["summary"].as_str()), (Some("succeeded"), Some("Hello")));
        }
    }

    #[tokio::test]
    async fn a_run_without_limits_still_succeeds() {
        // An old version with no report that then exits with an error, and one that never answers.
        let old = r#"echo '{"type":"result","subtype":"success","is_error":true,"result":"Unknown command"}'; exit 1"#;
        for (i, on_usage) in [old, "      :"].into_iter().enumerate() {
            let fx = fixture();
            write_claude_with_usage(&fx, on_usage);
            let (sink, seen) = collect();
            let runner = Runner::new(fx.locator.clone(), fx.folders.clone(), sink);
            runner.start(local_login(&format!("run_n{i}"), "claude-code", &fx.repo)).await.unwrap();
            for _ in 0..400 {
                if runner.list().is_empty() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(25)).await;
            }
            let done = wait_for(&seen, |(n, _)| n == "session.done").await;
            assert_eq!((done["status"].as_str(), done["summary"].as_str()), (Some("succeeded"), Some("Hello")), "{on_usage}");
            assert!(!seen.lock().unwrap().iter().any(|(n, _)| n == "usage.snapshot"));
        }
    }

    #[tokio::test]
    async fn a_routine_or_an_api_key_run_sends_no_limits() {
        let fx = fixture();
        let asked = write_claude_with_usage(&fx, USAGE_ANSWER);
        let (sink, seen) = collect();
        let runner = Runner::new(fx.locator.clone(), fx.folders.clone(), sink);
        let mut routine = local_login("run_r1", "claude-code", &fx.repo);
        routine.mode = RunMode::Scheduled;
        assert_eq!(runner.start(routine).await.unwrap_err().code, ErrorCode::AuthNotAllowed);
        runner.start(start_payload("run_k1", "claude-code", &fx.repo)).await.unwrap();
        let done = wait_for(&seen, |(n, _)| n == "session.done").await;
        assert_eq!(done["status"], "succeeded");
        assert!(!asked.exists(), "`/usage` was sent");
        assert!(!seen.lock().unwrap().iter().any(|(n, _)| n == "usage.snapshot"));
    }

    #[cfg(any(target_os = "linux", target_os = "macos"))]
    #[tokio::test]
    async fn same_run_id_on_two_servers_keeps_project_worktrees_and_hooks_separate() {
        let fx = fixture();
        write_script(&fx.bin, "claude", &format!("git config core.hooksPath > hook-path\n{FAKE_CLAUDE}"));
        let start = |origin, branch: &str| {
            let (sink, seen) = collect();
            let runner = Runner::for_server(fx.locator.clone(), fx.folders.clone(), sink, origin);
            let mut req = start_payload("run_shared", "claude-code", &fx.repo);
            req.branch = branch.to_string();
            async move {
                let result = runner.start(req).await.unwrap();
                wait_for(&seen, |(name, _)| name == "session.permission").await;
                let tree = PathBuf::from(result["worktree"].as_str().unwrap());
                let hooks = std::fs::read_to_string(tree.join("hook-path")).unwrap();
                (runner, tree, PathBuf::from(hooks.trim()))
            }
        };
        let (first, a, hook_a) = start("https://first.example", "duckbot/first").await;
        let (second, b, hook_b) = start("https://second.example", "duckbot/second").await;
        assert_ne!(a, b);
        assert_ne!(hook_a, hook_b);
        assert!(hook_a.join("pre-push").is_file());
        assert!(hook_b.join("pre-push").is_file());
        first.stop_all(CancelReason::PauseAll).await;
        second.stop_all(CancelReason::PauseAll).await;
    }

    #[cfg(any(target_os = "linux", target_os = "macos"))]
    #[tokio::test]
    async fn private_chat_rejects_links_to_another_server_and_keeps_the_allowlist_empty() {
        let fx = fixture();
        let servers = fx.repo.join(".duckbot/bots/servers");
        let first = servers.join(crate::server_scope("https://first.example"));
        let second = servers.join(crate::server_scope("https://second.example"));
        std::fs::create_dir_all(&first).unwrap();
        std::os::unix::fs::symlink(&first, &second).unwrap();
        let (sink, _) = collect();
        let runner = Runner::for_server(
            fx.locator.clone(),
            Arc::new(FolderAllowlist::in_memory()),
            sink,
            "https://second.example",
        );
        let mut req = start_payload("run_link", "claude-code", &fx.repo);
        assert_eq!(runner.start(req.clone()).await.unwrap_err().code, ErrorCode::FolderNotAllowed);
        req.project_dir = format!("@bot/{}", "a".repeat(64));
        assert_eq!(runner.start(req).await.unwrap_err().code, ErrorCode::FolderNotAllowed);
        assert!(!first.join("a".repeat(64)).exists());
    }

    #[tokio::test]
    async fn private_chat_uses_native_account_without_project_or_git() {
        let fx = fixture();
        write_script(
            &fx.bin,
            "codex",
            r#"
case "$1" in
--version) echo 'codex-cli 1'; exit 0;;
login) exit 0;;
app-server) ;;
*) exit 1;;
esac
read -r init
echo '{"id":1,"result":{}}'
read -r initialized
read -r account
echo '{"id":2,"result":{"account":{"type":"chatgpt"}}}'
read -r thread
read -r limits
echo '{"id":3,"result":{"thread":{"id":"t"}}}'
case "$limits" in *account/rateLimits/read*) ;; *) exit 1;; esac
echo '{"id":5,"result":{"accountId":"private-account","rateLimits":{"limitId":"codex","planType":"pro","primary":{"usedPercent":25,"windowDurationMins":300,"resetsAt":1798394400},"secondary":null}}}'
read -r turn
echo '{"method":"account/rateLimits/updated","params":{"rateLimits":{"primary":{"usedPercent":26,"windowDurationMins":300,"resetsAt":1798394400}}}}'
echo '{"method":"item/completed","params":{"item":{"type":"agentMessage","phase":"commentary","text":"Checking"}}}'
echo '{"method":"item/completed","params":{"item":{"type":"agentMessage","phase":"final_answer","text":"hello"}}}'
echo '{"method":"turn/completed","params":{"turn":{"status":"completed"}}}'
cat >/dev/null
"#,
        );
        let (sink, seen) = collect();
        let runner = Runner::new(fx.locator.clone(), Arc::new(FolderAllowlist::in_memory()), sink);
        let mut req = start_payload("run_private", "codex", &fx.repo);
        req.project_dir = format!("@bot/{}", "a".repeat(64));
        req.auth = AuthKind::LocalLogin;
        req.secret_env.0.clear();
        let result = runner.start(req).await.unwrap();
        assert_eq!(result["worktree"], "");
        let done = wait_for(&seen, |(n, _)| n == "session.done").await;
        assert_eq!(done["status"], "succeeded");
        let seen = seen.lock().unwrap();
        let messages: Vec<_> = seen
            .iter()
            .filter(|(name, p)| name == "session.event" && p["text"].is_string())
            .map(|(_, p)| (p["type"].as_str().unwrap(), p["text"].as_str().unwrap()))
            .collect();
        assert_eq!(messages, [("status", "started"), ("status", "Checking"), ("text", "hello")]);
        let usage: Vec<&Value> = seen.iter().filter(|(n, _)| n == "usage.snapshot").map(|(_, p)| p).collect();
        assert_eq!(usage.len(), 2);
        assert_eq!(
            usage[1],
            &json!({"agent": "codex", "source": "app_server", "limits": [
                {"name": "5h", "usedPercent": 26.0, "resetsAt": 1_798_394_400_000u64}
            ]})
        );
        assert!(!format!("{seen:?}").contains("private-account"));
        let bots = fx.repo.join(".duckbot/bots");
        let scope = crate::server_scope("https://first.example");
        let root = if cfg!(any(target_os = "linux", target_os = "macos")) { bots.join("servers").join(scope) } else { bots };
        assert!(root.join("a".repeat(64)).is_dir());
    }

    #[tokio::test]
    async fn opencode_checks_version_and_stops_within_five_seconds() {
        let fx = fixture();
        let (sink, seen) = collect();
        let runner = Runner::new(fx.locator.clone(), fx.folders.clone(), sink);
        write_script(&fx.bin, "opencode", "#!/bin/sh\necho 2.7.1\n");
        assert!(runner.start(start_payload("run_oc0", "opencode", &fx.repo)).await.is_err());
        write_script(&fx.bin, "opencode", r#"#!/bin/sh
case "$1" in
  --version) echo 2.7.0; exit 0;;
  auth) echo '[]'; exit 0;;
  acp) test "$OPENCODE_CONFIG_PROJECT_DISABLE" = 1 || exit 1;;
  *) exit 1;;
esac
test -f "$OPENCODE_CONFIG_DIR/opencode.json" || exit 1
grep -q experimental.tool.auto "$OPENCODE_CONFIG_DIR/opencode.json" || exit 1
echo '{"method":"session/request_permission","id":4,"params":{"toolCall":{"title":"Run","rawInput":{"command":"ls"}},"options":[{"kind":"reject_once","optionId":"reject"}]}}'
sleep 600
"#);
        runner.start(start_payload("run_oc1", "opencode", &fx.repo)).await.unwrap();
        wait_for(&seen, |(n, _)| n == "session.permission").await;
        let now = Instant::now();
        assert!(runner.cancel("run_oc1", CancelReason::User).await);
        wait_for(&seen, |(n, _)| n == "session.done").await;
        assert!(now.elapsed() < Duration::from_secs(5));
    }

    #[tokio::test]
    async fn cancel_stops_a_hanging_agent_within_five_seconds() {
        let fx = fixture();
        let (sink, seen) = collect();
        let runner = Runner::new(fx.locator.clone(), fx.folders.clone(), sink);
        runner.start(start_payload("run_h1", "codex", &fx.repo)).await.unwrap();
        let pid = runner.list()[0].pid as i32;
        wait_for(&seen, |(n, p)| n == "session.event" && p["type"] == "tool_call").await;
        let t0 = Instant::now();
        let stopped = runner.stop_all(CancelReason::PauseAll).await;
        assert_eq!(stopped, vec!["run_h1".to_string()]);
        assert!(t0.elapsed() < STOP_DEADLINE, "took {:?}", t0.elapsed());
        let done = wait_for(&seen, |(n, _)| n == "session.done").await;
        assert_eq!(done["status"], "cancelled");
        // The whole process group is gone (the grandchild `sleep 600` too).
        assert_ne!(unsafe { libc::killpg(pid, 0) }, 0, "process group still alive");
        // Cancel of a finished Run is not an error.
        assert!(!runner.cancel("run_h1", CancelReason::User).await);
    }

    /// EG-09: Stop while the Run still starts (login check, worktree) must leave no Coding Agent.
    #[tokio::test]
    async fn stop_during_startup_leaves_no_agent() {
        let fx = fixture();
        let started = fx.bin.join("started");
        write_script(
            &fx.bin,
            "codex",
            &format!(
                "case \"$1\" in\n--version) echo 'codex-cli 1'; exit 0;;\nlogin) sleep 1; exit 0;;\nesac\ntouch '{}'\nsleep 600\n",
                started.display()
            ),
        );
        let (sink, _seen) = collect();
        let runner = Runner::new(fx.locator.clone(), fx.folders.clone(), sink);
        let mut p = start_payload("run_early", "codex", &fx.repo);
        p.auth = AuthKind::LocalLogin;
        p.secret_env.0.clear();
        let starting = tokio::spawn({
            let runner = runner.clone();
            async move { runner.start(p).await }
        });
        while runner.stoppable_run_ids().is_empty() {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        assert!(runner.list().is_empty(), "the Run is still starting");
        let folder = &fx.folders.list()[0];
        assert_eq!(runner.remove_folder(&folder.id), Err(FolderError::InUse));
        let t0 = Instant::now();
        assert_eq!(runner.stop_all(CancelReason::PauseAll).await, vec!["run_early".to_string()]);
        assert!(t0.elapsed() < STOP_DEADLINE, "took {:?}", t0.elapsed());
        assert!(starting.await.unwrap().is_err());
        assert_eq!(runner.remove_folder(&folder.id), Ok(true));
        assert!(runner.stoppable_run_ids().is_empty());
        assert!(!started.exists(), "the Coding Agent started after Stop");
        let mut base = fx.repo.join(".duckbot");
        if !runner.server_scope.is_empty() {
            base = base.join("servers").join(&runner.server_scope);
        }
        assert!(!base.join("worktrees/run_early").exists());
    }

    /// EG-09: Stop between the spawn and the registration kills the new process.
    #[tokio::test]
    async fn register_refuses_a_stopped_run() {
        let fx = fixture();
        let (sink, _seen) = collect();
        let runner = Runner::new(fx.locator.clone(), fx.folders.clone(), sink);
        runner.reserve("run_r", fx.repo.to_str().unwrap(), Agent::Codex).unwrap();
        assert_eq!(runner.update(Agent::Codex).await.unwrap_err().code, ErrorCode::SessionBusy);
        assert!(runner.check_not_stopped("run_r").is_ok());
        assert!(runner.signal_stop("run_r", CancelReason::User));
        assert!(!runner.signal_stop("run_r", CancelReason::User), "one Stop counts once");
        assert!(runner.check_not_stopped("run_r").is_err());
        assert_eq!(runner.stoppable_run_ids(), vec!["run_r".to_string()]);
    }

    #[tokio::test]
    async fn timeout_ends_with_timed_out() {
        let fx = fixture();
        let (sink, seen) = collect();
        let runner = Runner::new(fx.locator.clone(), fx.folders.clone(), sink);
        let mut p = start_payload("run_t1", "codex", &fx.repo);
        p.budget.max_seconds = 1; // below the wire minimum, allowed for the test
        runner.start(p).await.unwrap();
        let done = wait_for(&seen, |(n, _)| n == "session.done").await;
        assert_eq!(done["status"], "timed_out");
    }

    #[tokio::test]
    async fn start_errors() {
        let fx = fixture();
        let (sink, _seen) = collect();
        let runner = Runner::new(fx.locator.clone(), fx.folders.clone(), sink);
        let outside = tempfile::tempdir().unwrap();
        let err = runner
            .start(start_payload("run_e1", "claude-code", outside.path()))
            .await
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::FolderNotAllowed);
        // Allowed folder that is not a git repository.
        let plain = tempfile::tempdir().unwrap();
        fx.folders.add(plain.path()).unwrap();
        let err = runner
            .start(start_payload("run_e2", "claude-code", plain.path()))
            .await
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::NotAGitRepo);
        let err = runner.start(start_payload("run_e3", "agy", &fx.repo)).await.unwrap_err();
        assert_eq!(err.code, ErrorCode::AgentNotInstalled);
        let mut sched = start_payload("run_e4", "claude-code", &fx.repo);
        sched.mode = RunMode::Scheduled;
        sched.auth = AuthKind::LocalLogin;
        assert_eq!(runner.start(sched).await.unwrap_err().code, ErrorCode::AuthNotAllowed);
        let err = runner
            .input(SessionInput::Message {
                run_id: "run_none".into(),
                text: "x".into(),
            })
            .await
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::SessionNotFound);
    }

    #[tokio::test]
    async fn at_most_three_active_runs() {
        let fx = fixture();
        let (sink, _seen) = collect();
        let runner = Runner::new(fx.locator.clone(), fx.folders.clone(), sink);
        for i in 0..3 {
            runner.start(start_payload(&format!("run_b{i}"), "codex", &fx.repo)).await.unwrap();
        }
        let err = runner.start(start_payload("run_b3", "codex", &fx.repo)).await.unwrap_err();
        assert_eq!(err.code, ErrorCode::SessionBusy);
        let err = runner.start(start_payload("run_b0", "codex", &fx.repo)).await.unwrap_err();
        assert_eq!(err.code, ErrorCode::SessionBusy);
        let t0 = Instant::now();
        assert_eq!(runner.stop_all(CancelReason::User).await.len(), 3);
        assert!(t0.elapsed() < STOP_DEADLINE);
        let _ = &fx.bin;
    }
}
