//! Coding Agent detection and updates (`agents.detect`, `agents.update`).
//!
//! Detection runs the official binaries' version and status commands with a clean environment:
//! `claude --version`, `claude auth status --json` (only `loggedIn` is read), `codex --version`,
//! `codex login status` (exit code only), `agy --version`, `agy login --status` (exit code only).
//! Never reads, copies, hashes or sends a vendor token or token file. Status output is parsed
//! in memory and dropped; it is never logged or forwarded.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::Serialize;
use tokio::process::Command;

use super::protocol::{Agent, AuthKind};

const STATUS_TIMEOUT: Duration = Duration::from_secs(4);

/// Where to look for Coding Agent binaries. GUI apps on macOS get a minimal `PATH`, so add the
/// usual install folders.
#[derive(Debug, Clone)]
pub struct AgentLocator {
    pub dirs: Vec<PathBuf>,
    pub home: PathBuf,
}

impl AgentLocator {
    /// `extra` dirs (from `DUCKBOT_BRIDGE_AGENT_PATH`) come first, then `PATH`, then common
    /// install locations.
    pub fn from_env() -> Self {
        let home = super::platform::home_dir();
        let mut dirs: Vec<PathBuf> = Vec::new();
        if let Some(extra) = std::env::var_os("DUCKBOT_BRIDGE_AGENT_PATH") {
            dirs.extend(std::env::split_paths(&extra));
        }
        if let Some(path) = std::env::var_os("PATH") {
            dirs.extend(std::env::split_paths(&path));
        }
        dirs.extend(super::platform::install_dirs(&home));
        Self::new(dirs, home)
    }

    pub fn new(dirs: Vec<PathBuf>, home: PathBuf) -> Self {
        let mut seen = std::collections::HashSet::new();
        let dirs = dirs.into_iter().filter(|d| d.is_absolute() && seen.insert(d.clone())).collect();
        Self { dirs, home }
    }

    /// First executable named `name` in the search folders. Windows also tries `PATHEXT`
    /// (`claude.exe`, then the npm wrapper `claude.cmd`), folder by folder like `cmd.exe`.
    pub fn find(&self, name: &str) -> Option<PathBuf> {
        let pathext = std::env::var("PATHEXT").ok();
        let names = super::platform::executable_candidates(name, cfg!(windows), pathext.as_deref());
        self.dirs
            .iter()
            .flat_map(|d| names.iter().map(move |n| d.join(n)))
            .find(|p| super::platform::is_executable(p))
    }

    /// The `PATH` value for child processes.
    pub fn path_var(&self) -> String {
        std::env::join_paths(&self.dirs).map(|p| p.to_string_lossy().into_owned()).unwrap_or_default()
    }

    /// Clean environment for every child (§6.2 spawn rules). `USER`/`LOGNAME` are kept because
    /// vendor CLIs use them to find their own Keychain items; no other shell variable is inherited.
    pub fn base_env(&self) -> Vec<(String, String)> {
        let mut env = vec![
            ("PATH".to_string(), self.path_var()),
            ("HOME".to_string(), self.home.to_string_lossy().into_owned()),
            ("LANG".to_string(), "en_US.UTF-8".to_string()),
            ("TMPDIR".to_string(), std::env::temp_dir().to_string_lossy().into_owned()),
        ];
        for key in ["USER", "LOGNAME"] {
            if let Ok(v) = std::env::var(key) {
                env.push((key.to_string(), v));
            }
        }
        // Windows: `cmd.exe` (for `.cmd` wrappers) and Node need these to start. No secrets.
        #[cfg(windows)]
        for key in super::platform::WINDOWS_ENV_KEYS {
            if let Ok(v) = std::env::var(key) {
                env.push((key.to_string(), v));
            }
        }
        env
    }

    pub fn command(&self, program: &Path) -> Command {
        let mut cmd = Command::new(program);
        cmd.env_clear().envs(self.base_env()).stdin(Stdio::null()).kill_on_drop(true);
        cmd
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Login {
    SignedIn,
    SignedOut,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedAgent {
    pub agent: Agent,
    pub installed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_version: Option<String>,
    pub login: Login,
    pub auth_methods: Vec<AuthKind>,
}

struct Output {
    code: Option<i32>,
    stdout: Vec<u8>,
}

async fn run(locator: &AgentLocator, program: &Path, args: &[&str]) -> Option<Output> {
    let mut cmd = locator.command(program);
    cmd.args(args).stdout(Stdio::piped()).stderr(Stdio::null());
    let child = cmd.spawn().ok()?;
    match tokio::time::timeout(STATUS_TIMEOUT, child.wait_with_output()).await {
        Ok(Ok(out)) => Some(Output { code: out.status.code(), stdout: out.stdout }),
        _ => None, // timeout: the child is killed on drop
    }
}

/// First token that looks like a version (`2.1.345 (Claude Code)` -> `2.1.345`).
pub fn parse_version(stdout: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(stdout);
    text.split_whitespace()
        .map(|t| t.trim_start_matches('v'))
        .find(|t| numbers(t).is_some())
        .map(|t| t.chars().take(40).collect())
}

/// `claude auth status --json`: read only the `loggedIn` boolean.
pub fn parse_claude_status(stdout: &[u8]) -> Login {
    match serde_json::from_slice::<serde_json::Value>(stdout).ok().and_then(|v| v.get("loggedIn").and_then(|b| b.as_bool())) {
        Some(true) => Login::SignedIn,
        Some(false) => Login::SignedOut,
        None => Login::Unknown,
    }
}

fn exit_login(out: Option<Output>) -> Login {
    match out.and_then(|o| o.code) {
        Some(0) => Login::SignedIn,
        Some(1) => Login::SignedOut,
        _ => Login::Unknown,
    }
}

pub async fn detect_one(locator: &AgentLocator, agent: Agent) -> DetectedAgent {
    let Some(bin) = locator.find(agent.binary()) else {
        return DetectedAgent { agent, latest_version: None, installed: false, version: None, login: Login::Unknown, auth_methods: vec![] };
    };
    let version = run(locator, &bin, &["--version"]).await.and_then(|o| parse_version(&o.stdout));
    if agent == Agent::OpenCode {
        let supported = cfg!(any(target_os = "macos", target_os = "linux")) && version.as_deref() == Some("2.7.0");
        let mut login = Login::Unknown;
        if supported {
            if let Some(out) = run(locator, &bin, &["auth", "list", "--format", "json", "--standalone"]).await {
                if out.code == Some(0) {
                    if let Ok(rows) = serde_json::from_slice::<Vec<serde_json::Value>>(&out.stdout) {
                        login = if rows.iter().any(|r| r["connections"].as_array().is_some_and(|v| !v.is_empty())) {
                            Login::SignedIn
                        } else { Login::SignedOut };
                    }
                }
            }
        }
        return DetectedAgent { agent, latest_version: None, installed: true, version, login, auth_methods: if supported { vec![AuthKind::ApiKey] } else { vec![] } };
    }
    let login = match agent {
        Agent::OpenCode => unreachable!(),
        Agent::ClaudeCode => match run(locator, &bin, &["auth", "status", "--json"]).await {
            Some(o) => parse_claude_status(&o.stdout),
            None => Login::Unknown,
        },
        Agent::Codex => exit_login(run(locator, &bin, &["login", "status"]).await),
        Agent::Agy => exit_login(run(locator, &bin, &["login", "--status"]).await),
    };
    // `api_key` works whenever the binary exists (the key arrives per Run in `secretEnv`).
    let mut auth_methods = Vec::new();
    if login == Login::SignedIn {
        auth_methods.push(AuthKind::LocalLogin);
    }
    if agent != Agent::Agy {
        auth_methods.push(AuthKind::ApiKey);
    }
    DetectedAgent { agent, latest_version: None, installed: true, version, login, auth_methods }
}

fn numbers(text: &str) -> Option<[u32; 3]> {
    let mut parts = text.split('.');
    let mut result = [0; 3];
    for n in &mut result {
        let part = parts.next()?;
        if part.len() > 9 || !part.bytes().all(|b| b.is_ascii_digit()) { return None; }
        *n = part.parse().ok()?;
    }
    parts.next().is_none().then_some(result)
}

pub async fn version(locator: &AgentLocator, agent: Agent) -> Option<String> {
    let out = run(locator, &locator.find(agent.binary())?, &["--version"]).await?;
    if out.code != Some(0) { return None; }
    let value = parse_version(&out.stdout)?;
    numbers(&value)?;
    Some(value)
}

/// Never pass a release tag, path or argument from the relay to a child.
pub(crate) async fn update(locator: &AgentLocator, agent: Agent, timeout: Duration) -> Option<String> {
    if cfg!(all(feature = "fake-relay", not(test))) { return None; }
    let before = numbers(&version(locator, agent).await?)?;
    let args: &[&str] = match agent {
        Agent::ClaudeCode | Agent::Agy | Agent::Codex => &["update"],
        // Only this OpenCode release has a tested permission adapter.
        Agent::OpenCode if before < [2, 7, 0] => &["upgrade", "2.7.0"],
        Agent::OpenCode => return None,
    };
    let mut cmd = locator.command(&locator.find(agent.binary())?);
    cmd.args(args).current_dir(&locator.home).stdout(Stdio::null()).stderr(Stdio::null());
    super::platform::own_process_group(&mut cmd);
    let mut child = cmd.spawn().ok()?;
    let pid = child.id()?;
    match tokio::time::timeout(timeout, child.wait()).await {
        Ok(Ok(status)) if status.success() => {}
        Ok(Ok(_)) => return None,
        _ => {
            super::platform::kill_tree(pid, true);
            let _ = child.wait().await;
            return None;
        }
    }
    let after = version(locator, agent).await?;
    (numbers(&after)? > before && (agent != Agent::OpenCode || after == "2.7.0")).then_some(after)
}

async fn latest(agent: Agent) -> Option<String> {
    // GitHub permits only 60 requests per hour and address. Use it only for the vendor without an npm package.
    let (url, field) = match agent {
        Agent::ClaudeCode => ("https://registry.npmjs.org/@anthropic-ai/claude-code/latest", "version"),
        Agent::Codex => ("https://registry.npmjs.org/@openai/codex/latest", "version"),
        Agent::Agy => ("https://api.github.com/repos/google-antigravity/antigravity-cli/releases/latest", "tag_name"),
        Agent::OpenCode => return Some("2.7.0".into()),
    };
    if cfg!(any(test, feature = "fake-relay")) { return None; }
    let client = reqwest::Client::builder().user_agent("DuckBot-Bridge").timeout(Duration::from_secs(3)).build().ok()?;
    let release = client.get(url)
        .send().await.ok()?.error_for_status().ok()?.json::<serde_json::Value>().await.ok()?;
    Some(release[field].as_str()?.trim_start_matches('v').to_owned())
}

async fn check(locator: &AgentLocator, agent: Agent) -> DetectedAgent {
    let mut found = detect_one(locator, agent).await;
    if let Some(current) = found.version.as_deref().and_then(numbers) {
        found.latest_version = latest(agent).await.filter(|v| numbers(v).is_some_and(|n| n > current));
    }
    found
}

pub async fn detect_all(locator: &AgentLocator) -> Vec<DetectedAgent> {
    let (a, b, c, d) = tokio::join!(
        check(locator, Agent::ClaudeCode),
        check(locator, Agent::Codex),
        check(locator, Agent::Agy),
        check(locator, Agent::OpenCode)
    );
    vec![a, b, c, d]
}

// Unix-only tests (shell scripts, symlinks, process groups). Windows CI runs the rest.
#[cfg(all(test, unix))]
pub(crate) mod tests {
    use super::*;

    /// Write an executable shell script.
    pub fn write_script(dir: &Path, name: &str, body: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.join(name);
        // A test on another thread can fork while this process has the script open for writing. The
        // child keeps that descriptor until its exec, and Linux then refuses to start the script
        // (ETXTBSY). Only `cp` opens the script for writing, so no fork of this process inherits it.
        let source = dir.join(format!("{name}.source"));
        std::fs::write(&source, format!("#!/bin/sh\n{body}\n")).unwrap();
        assert!(std::process::Command::new("cp").arg(&source).arg(&path).status().unwrap().success());
        std::fs::remove_file(&source).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    #[tokio::test]
    async fn updater_checks_version_and_drops_output() {
        let dir = tempfile::tempdir().unwrap();
        let locator = AgentLocator::new(vec![dir.path().into()], dir.path().into());
        for (body, expected) in [
            ("echo private >&2; exit 1", None),
            ("exit 0", None),
            ("while :; do :; done", None),
            ("echo 2.0.0 > \"$HOME/new\"", Some("2.0.0")),
        ] {
            write_script(dir.path(), "codex", &format!(r#"
                if [ "$*" = "--version" ]; then
                    if [ -f "$HOME/new" ]; then echo 2.0.0; else echo 1.0.0; fi
                    exit 0
                fi
                [ "$*" = update ] || exit 1
                {body}"#));
            // Only the endless script needs a short limit. A busy machine can need longer for the others.
            let limit = if body.starts_with("while") { Duration::from_millis(250) } else { STATUS_TIMEOUT };
            assert_eq!(update(&locator, Agent::Codex, limit).await.as_deref(), expected);
        }
    }

    #[tokio::test]
    async fn opencode_updates_only_to_the_tested_version() {
        let dir = tempfile::tempdir().unwrap();
        let locator = AgentLocator::new(vec![dir.path().into()], dir.path().into());
        write_script(dir.path(), "opencode", r#"
            if [ "$*" = "--version" ]; then
                if [ -f "$HOME/new" ]; then echo 2.7.0; else echo 2.6.9; fi
            elif [ "$*" = "upgrade 2.7.0" ]; then echo updated >> "$HOME/new"; else exit 1; fi"#);
        assert_eq!(check(&locator, Agent::OpenCode).await.latest_version.as_deref(), Some("2.7.0"));
        assert_eq!(update(&locator, Agent::OpenCode, STATUS_TIMEOUT).await.as_deref(), Some("2.7.0"));
        assert_eq!(check(&locator, Agent::OpenCode).await.latest_version, None);
        assert_eq!(update(&locator, Agent::OpenCode, STATUS_TIMEOUT).await, None);
        assert_eq!(std::fs::read_to_string(dir.path().join("new")).unwrap(), "updated\n");
    }

    #[test]
    fn version_parsing() {
        assert_eq!(parse_version(b"1.2.3/secret"), None);
        assert_eq!(parse_version(b"v1.2.3-beta"), None);
        assert_eq!(parse_version(b"2.1.345 (Claude Code)\n").as_deref(), Some("2.1.345"));
        assert_eq!(parse_version(b"codex-cli 0.177.1").as_deref(), Some("0.177.1"));
        assert_eq!(parse_version(b"v1.5.29").as_deref(), Some("1.5.29"));
        assert_eq!(parse_version(b"no version"), None);
    }

    #[test]
    fn claude_status_reads_only_logged_in() {
        assert_eq!(parse_claude_status(br#"{"loggedIn":true,"email":"x"}"#), Login::SignedIn);
        assert_eq!(parse_claude_status(br#"{"loggedIn":false}"#), Login::SignedOut);
        assert_eq!(parse_claude_status(b"garbage"), Login::Unknown);
    }

    #[tokio::test]
    async fn detects_fake_binaries_on_a_temp_path() {
        let dir = tempfile::tempdir().unwrap();
        write_script(
            dir.path(),
            "claude",
            r#"if [ "$1" = "--version" ]; then echo "9.9.9 (Claude Code)"; else echo '{"loggedIn":true}'; fi"#,
        );
        write_script(dir.path(), "codex", r#"if [ "$1" = "--version" ]; then echo "codex-cli 1.2.3"; else exit 1; fi"#);
        let locator = AgentLocator::new(vec![dir.path().to_path_buf()], dir.path().to_path_buf());
        let agents = detect_all(&locator).await;
        assert_eq!(agents[0].version.as_deref(), Some("9.9.9"));
        assert_eq!(agents[0].login, Login::SignedIn);
        assert_eq!(agents[0].auth_methods, vec![AuthKind::LocalLogin, AuthKind::ApiKey]);
        assert_eq!(agents[1].login, Login::SignedOut);
        assert_eq!(agents[1].auth_methods, vec![AuthKind::ApiKey]);
        assert!(!agents[2].installed);
        let json = serde_json::to_value(&agents[2]).unwrap();
        assert!(json.get("version").is_none());
        assert_eq!(json["agent"], "agy");
    }

    #[tokio::test]
    async fn child_env_is_clean() {
        let dir = tempfile::tempdir().unwrap();
        // Prints its environment as the "version" so the test can inspect it.
        write_script(dir.path(), "claude", r#"env | tr '\n' ' '"#);
        std::env::set_var("DUCKBOT_TEST_LEAK", "leak");
        let locator = AgentLocator::new(vec![dir.path().to_path_buf(), "/usr/bin".into(), "/bin".into()], dir.path().to_path_buf());
        let out = run(&locator, &locator.find("claude").unwrap(), &[]).await.unwrap();
        let env = String::from_utf8(out.stdout).unwrap();
        assert!(!env.contains("DUCKBOT_TEST_LEAK"), "{env}");
        assert!(env.contains("HOME="));
    }
}
