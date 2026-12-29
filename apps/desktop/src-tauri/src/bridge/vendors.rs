//! Per-vendor invocation and stream parsing. Official binaries only, vendor sandbox on.
//!
//! - Claude Code: `claude -p --input-format stream-json --output-format stream-json --verbose
//!   --permission-mode default --permission-prompt-tool stdio` with the sandbox setting on.
//!   Permission prompts arrive as `control_request` (`can_use_tool`) lines on stdout and are
//!   answered with `control_response` lines on stdin (the stream-json host protocol).
//! - Codex uses App Server. Antigravity uses ACP. Both use stdio.
use std::path::{Component, Path};

use serde_json::{json, Value};

use super::protocol::{truncate, Agent, Decision, SessionStart};

/// What one stdout line means.
#[derive(Debug, Clone, PartialEq)]
pub enum Parsed {
    Event {
        kind: &'static str,
        text: Option<String>,
        tool: Option<String>,
        data: Option<Value>,
    },
    Permission {
        vendor_id: String,
        tool: String,
        summary: String,
        /// At most 4000 bytes, for servers that do not know `command`.
        detail: Option<String>,
        /// Full text of the action. `None`: not known.
        command: Option<String>,
        /// Folder of the action, as the vendor reports it.
        cwd: Option<String>,
        /// The other values of the tool call (an object), so that the User sees all of it.
        rest: Option<Value>,
        input: Value,
    },
    /// The vendor finished one turn. `summary` is its final text. `error` marks a failed turn.
    TurnDone {
        summary: Option<String>,
        error: bool,
    },
    Nothing,
}

fn ev(kind: &'static str, text: Option<String>, tool: Option<String>, data: Option<Value>) -> Parsed {
    Parsed::Event { kind, text, tool, data }
}

/// Sandbox on, and each shell command still asks. Without `autoAllowBashIfSandboxed: false`, Claude
/// Code can run a sandboxed command with no `can_use_tool` request, so the Policy never sees it.
const CLAUDE_SETTINGS: &str = r#"{"sandbox":{"enabled":true,"autoAllowBashIfSandboxed":false}}"#;

/// True when a Claude Code tool call cannot change anything outside the Run folder `cwd`. The server
/// allows only these calls without the User (Policy `Act freely`). Everything else asks.
///
/// Shell commands count only on macOS: there the sandbox is part of the system. On other systems
/// Claude Code runs commands with no sandbox when a package is missing, and does not tell us.
pub fn contained(tool: &str, input: &Value, cwd: &Path) -> bool {
    match tool {
        "Bash" => {
            cfg!(target_os = "macos")
                && input.get("dangerouslyDisableSandbox").is_none_or(|v| v == &Value::Bool(false))
                // The server must see the full command.
                && input.get("command").and_then(Value::as_str).is_some_and(|c| c.len() <= 4000)
        }
        "Edit" | "Write" | "MultiEdit" | "NotebookEdit" => input
            .get("file_path")
            .or_else(|| input.get("notebook_path"))
            .and_then(Value::as_str)
            .is_some_and(|p| file_in(Path::new(p), cwd)),
        "WebFetch" | "WebSearch" => true,
        _ => false,
    }
}

/// The file is in `cwd`, also after symlinks, and not in a hidden folder such as `.git` or `.claude`.
fn file_in(file: &Path, cwd: &Path) -> bool {
    let path = cwd.join(file);
    let Ok(rel) = path.strip_prefix(cwd) else { return false };
    let plain = rel
        .components()
        .all(|c| matches!(c, Component::Normal(n) if !n.to_string_lossy().starts_with('.')));
    // The deepest part that exists (a dangling symlink exists, and then does not resolve).
    let existing = path.ancestors().find(|p| p.symlink_metadata().is_ok());
    plain && existing.and_then(|p| p.canonicalize().ok()).is_some_and(|p| p.starts_with(cwd))
}

pub struct Invocation {
    pub args: Vec<String>,
    /// Lines written to stdin right after spawn.
    pub initial_stdin: Vec<String>,
    /// Close stdin after the initial lines (one-shot modes).
    pub close_stdin: bool,
}

pub fn invocation(agent: Agent, start: &SessionStart) -> Invocation {
    let mut args: Vec<String> = Vec::new();
    match agent {
        Agent::ClaudeCode => {
            args.push("-p".into());
            if start.auth == super::protocol::AuthKind::ApiKey {
                args.push("--bare".into());
            } else {
                // Use the CLI's own login. Do not load project hooks or external MCP servers.
                args.extend(["--setting-sources", "", "--strict-mcp-config"].map(String::from));
            }
            args.extend(
                [
                    "--input-format",
                    "stream-json",
                    "--output-format",
                    "stream-json",
                    "--verbose",
                    "--permission-mode",
                    "default",
                    "--permission-prompt-tool",
                    "stdio",
                    "--no-session-persistence",
                    "--settings",
                    CLAUDE_SETTINGS,
                ]
                .map(String::from),
            );
            if let Some(effort) = &start.effort {
                args.push("--effort".into());
                args.push(effort.clone());
            }
            if let Some(model) = &start.model {
                args.push("--model".into());
                args.push(model.clone());
            }
            Invocation {
                args,
                initial_stdin: vec![claude_user_message(&start.prompt)],
                close_stdin: false,
            }
        }
        Agent::Codex | Agent::Agy | Agent::OpenCode => {
            let args = if agent == Agent::Codex {
                // An override of the Codex settings for this process only.
                let speed: &[&str] = if start.fast() { &["-c", "service_tier=\"fast\""] } else { &[] };
                speed.iter().chain(&["app-server"]).map(|a| a.to_string()).collect()
            } else if agent == Agent::OpenCode {
                vec!["acp".into()]
            } else {
                vec!["acp".into(), "--sandbox".into()]
            };
            Invocation {
                args,
                initial_stdin: vec![super::rpc::init(agent)],
                close_stdin: false,
            }
        }
    }
}

pub fn claude_user_message(text: &str) -> String {
    json!({ "type": "user", "message": { "role": "user", "content": [{ "type": "text", "text": text }] } }).to_string()
}

/// Asks a Claude Code session for its limits. A command is the start of a plain text prompt, so this
/// line has a string and no content blocks. The answer has a `usage_report` (see `limits`).
pub const CLAUDE_USAGE_LINE: &str = "{\"type\":\"user\",\"message\":{\"role\":\"user\",\"content\":\"/usage\"}}\n";

/// A follow-up message line, if this vendor mode takes one.
pub fn user_message(agent: Agent, text: &str) -> Option<String> {
    match agent {
        Agent::ClaudeCode => Some(claude_user_message(text)),
        Agent::Codex | Agent::Agy | Agent::OpenCode => None,
    }
}

/// The stdin line that answers one permission request. `None` if the vendor has no channel.
pub fn permission_response(agent: Agent, vendor_id: &str, input: &Value, decision: Decision) -> Option<String> {
    match agent {
        Agent::ClaudeCode => {
            let response = match decision {
                Decision::Allow => json!({ "behavior": "allow", "updatedInput": input }),
                Decision::Deny => json!({ "behavior": "deny", "message": "The User denied this action in Duck Bot." }),
                Decision::Cancel => json!({ "behavior": "deny", "message": "The User stopped this Run in Duck Bot.", "interrupt": true }),
            };
            Some(
                json!({ "type": "control_response", "response": { "subtype": "success", "request_id": vendor_id, "response": response } })
                    .to_string(),
            )
        }
        Agent::Codex | Agent::Agy | Agent::OpenCode => super::rpc::permission(agent, vendor_id, input, decision),
    }
}

fn short_json(v: &Value, max: usize) -> String {
    truncate(&v.to_string(), max)
}

/// The main text of a tool call (the first of `keys`, or all of the input) and its other values.
/// `described`: the description is already the summary.
pub fn split_input(input: &Value, keys: &[&str], described: bool) -> (String, Option<Value>) {
    let Some((key, text)) = keys.iter().find_map(|k| str_at(input, &[k]).map(|t| (*k, t))) else {
        return (input.to_string(), None);
    };
    let mut rest = input.as_object().cloned().unwrap_or_default();
    rest.retain(|k, _| k != key && !(described && k == "description"));
    (text.to_string(), (!rest.is_empty()).then(|| Value::Object(rest)))
}

fn str_at<'a>(v: &'a Value, path: &[&str]) -> Option<&'a str> {
    let mut cur = v;
    for p in path {
        cur = cur.get(*p)?;
    }
    cur.as_str()
}

/// Parse one stdout line. Non-JSON lines become plain `text` events.
pub fn parse_line(agent: Agent, line: &str) -> Vec<Parsed> {
    let line = line.trim_end();
    if line.is_empty() {
        return vec![Parsed::Nothing];
    }
    let Ok(v) = serde_json::from_str::<Value>(line) else {
        return vec![ev("text", Some(line.to_string()), None, None)];
    };
    match agent {
        Agent::ClaudeCode => parse_claude(&v),
        Agent::Codex => parse_codex(&v),
        Agent::Agy | Agent::OpenCode => parse_generic(&v),
    }
}

fn parse_claude(v: &Value) -> Vec<Parsed> {
    let ty = v.get("type").and_then(Value::as_str).unwrap_or("");
    match ty {
        "system" => {
            let subtype = v.get("subtype").and_then(Value::as_str).unwrap_or("");
            vec![ev(
                "status",
                Some(format!("system {subtype}").trim().to_string()),
                None,
                Some(json!({ "type": "system", "subtype": subtype })),
            )]
        }
        "assistant" => {
            let mut out = Vec::new();
            for block in v.pointer("/message/content").and_then(Value::as_array).into_iter().flatten() {
                match block.get("type").and_then(Value::as_str) {
                    Some("text") => {
                        if let Some(t) = block.get("text").and_then(Value::as_str) {
                            out.push(ev("text", Some(t.to_string()), None, Some(json!({ "type": "assistant" }))));
                        }
                    }
                    Some("tool_use") => {
                        let tool = block.get("name").and_then(Value::as_str).unwrap_or("tool").to_string();
                        let input = block.get("input").cloned().unwrap_or(Value::Null);
                        out.push(ev(
                            "tool_call",
                            Some(short_json(&input, 4000)),
                            Some(tool),
                            Some(json!({ "type": "tool_use" })),
                        ));
                    }
                    _ => {}
                }
            }
            out
        }
        "user" => {
            let mut out = Vec::new();
            for block in v.pointer("/message/content").and_then(Value::as_array).into_iter().flatten() {
                if block.get("type").and_then(Value::as_str) == Some("tool_result") {
                    let text = match block.get("content") {
                        Some(Value::String(s)) => s.clone(),
                        Some(other) => short_json(other, 4000),
                        None => String::new(),
                    };
                    out.push(ev(
                        "tool_result",
                        Some(truncate(&text, 4000)),
                        None,
                        Some(json!({ "type": "tool_result" })),
                    ));
                }
            }
            out
        }
        "result" => {
            let error = v.get("is_error").and_then(Value::as_bool).unwrap_or(false)
                || v.get("subtype").and_then(Value::as_str).is_some_and(|s| s != "success");
            vec![Parsed::TurnDone {
                summary: v.get("result").and_then(Value::as_str).map(|s| truncate(s, 2000)),
                error,
            }]
        }
        "control_request" => {
            let request = v.get("request").cloned().unwrap_or(Value::Null);
            let Some(vendor_id) = v.get("request_id").and_then(Value::as_str) else {
                return vec![Parsed::Nothing];
            };
            if request.get("subtype").and_then(Value::as_str) != Some("can_use_tool") {
                return vec![Parsed::Nothing];
            }
            let tool = request.get("tool_name").and_then(Value::as_str).unwrap_or("tool").to_string();
            let input = request.get("input").cloned().unwrap_or(json!({}));
            let summary = str_at(&input, &["description"])
                .map(str::to_string)
                .unwrap_or_else(|| format!("Use {tool}"));
            let (detail, rest) = split_input(&input, &["command", "file_path", "url"], tool == "Bash");
            vec![Parsed::Permission {
                vendor_id: vendor_id.to_string(),
                tool: truncate(&tool, 100),
                summary: truncate(&summary, 500),
                detail: Some(truncate(&detail, 4000)),
                command: Some(detail),
                cwd: None,
                rest,
                input,
            }]
        }
        _ => vec![Parsed::Nothing],
    }
}

fn parse_codex(v: &Value) -> Vec<Parsed> {
    let ty = v.get("type").and_then(Value::as_str).unwrap_or("");
    match ty {
        "thread.started" | "turn.started" => vec![ev("status", Some(ty.to_string()), None, Some(json!({ "type": ty })))],
        "item.started" | "item.updated" | "item.completed" => {
            let item = v.get("item").cloned().unwrap_or(Value::Null);
            let item_type = item.get("type").and_then(Value::as_str).unwrap_or("");
            let data = Some(json!({ "type": ty, "item": item_type }));
            match (ty, item_type) {
                ("item.completed", "agent_message") | ("item.completed", "reasoning") => {
                    let text = item.get("text").and_then(Value::as_str).unwrap_or("").to_string();
                    let kind = if item_type == "agent_message" { "text" } else { "status" };
                    vec![ev(kind, Some(text), None, data)]
                }
                ("item.started", "command_execution") => {
                    vec![ev(
                        "tool_call",
                        item.get("command").and_then(Value::as_str).map(str::to_string),
                        Some("shell".into()),
                        data,
                    )]
                }
                ("item.completed", "command_execution") => vec![ev(
                    "tool_result",
                    item.get("aggregated_output").and_then(Value::as_str).map(|s| truncate(s, 4000)),
                    Some("shell".into()),
                    data,
                )],
                ("item.completed", "file_change") => vec![ev("diff", Some(short_json(&item, 4000)), None, data)],
                _ => vec![Parsed::Nothing],
            }
        }
        "turn.completed" => vec![Parsed::TurnDone {
            summary: None,
            error: false,
        }],
        "turn.failed" | "error" => {
            let msg = str_at(v, &["error", "message"])
                .or_else(|| str_at(v, &["message"]))
                .unwrap_or("error");
            vec![
                ev("status", Some(truncate(msg, 2000)), None, Some(json!({ "type": ty }))),
                Parsed::TurnDone {
                    summary: None,
                    error: true,
                },
            ]
        }
        _ => vec![Parsed::Nothing],
    }
}

/// Antigravity stream-json (schema not frozen): text-like fields become `text`, `result` ends a turn.
fn parse_generic(v: &Value) -> Vec<Parsed> {
    let ty = v.get("type").and_then(Value::as_str).unwrap_or("");
    if ty == "result" {
        return vec![Parsed::TurnDone {
            summary: v.get("result").and_then(Value::as_str).map(|s| truncate(s, 2000)),
            error: v.get("is_error").and_then(Value::as_bool).unwrap_or(false),
        }];
    }
    let text = ["text", "content", "message", "delta"]
        .iter()
        .find_map(|k| v.get(*k).and_then(Value::as_str));
    match text {
        Some(t) => vec![ev("text", Some(t.to_string()), None, Some(json!({ "type": ty })))],
        None => vec![ev(
            "status",
            Some(truncate(&v.to_string(), 2000)),
            None,
            Some(json!({ "type": ty })),
        )],
    }
}

/// First GitHub-style pull request URL in a text.
pub fn find_pull_request_url(text: &str) -> Option<String> {
    text.split(|c: char| c.is_whitespace() || c == '(' || c == ')' || c == '"' || c == '<' || c == '>')
        .find(|t| t.starts_with("https://") && t.contains("/pull/"))
        .map(|t| t.trim_end_matches(['.', ',', ';']).to_string())
        .filter(|t| t.len() <= 500)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contained_calls_stay_in_the_run_folder() {
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let cwd = dir.path().canonicalize().unwrap();
        std::fs::create_dir(cwd.join("src")).unwrap();
        let ok = |tool: &str, input: Value| contained(tool, &input, &cwd);

        assert_eq!(ok("Bash", json!({"command": "pnpm test"})), cfg!(target_os = "macos"));
        assert!(!ok("Bash", json!({"command": "pnpm test", "dangerouslyDisableSandbox": true})));
        assert!(!ok("Bash", json!({"command": "x".repeat(4001)})));
        assert!(!ok("Bash", json!({})));
        assert!(ok("Write", json!({"file_path": cwd.join("src/new/a.ts")})));
        assert!(ok("Edit", json!({"file_path": "src/a.ts"})));
        for path in ["/etc/hosts", "../a.ts", "src/../../a.ts", ".git/hooks/pre-commit", ".claude/settings.json"] {
            assert!(!ok("Write", json!({ "file_path": path })), "{path}");
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(outside.path(), cwd.join("link")).unwrap();
            std::os::unix::fs::symlink(outside.path().join("missing"), cwd.join("dangling")).unwrap();
            assert!(!ok("Write", json!({"file_path": "link/a.ts"})));
            assert!(!ok("Write", json!({"file_path": "dangling"})));
        }
        assert!(ok("WebFetch", json!({"url": "https://example.com"})));
        assert!(!ok("SandboxNetworkAccess", json!({"host": "example.com"})));
    }

    /// EG-03: a sandboxed shell command must still ask for permission.
    #[test]
    fn claude_asks_for_each_shell_command() {
        for auth in ["api_key", "local_login"] {
            let start = SessionStart::parse(json!({
                "runId": "run_1", "agent": "claude-code", "projectDir": "/tmp", "prompt": "Fix it",
                "mode": "interactive", "auth": auth, "secretEnv": {},
                "budget": {"maxSeconds": 60}, "branch": "duckbot/run_1"
            }))
            .unwrap();
            let args = invocation(Agent::ClaudeCode, &start).args;
            let value = |flag: &str| args[args.iter().position(|a| a == flag).unwrap() + 1].clone();
            let settings: Value = serde_json::from_str(&value("--settings")).unwrap();
            assert_eq!(settings["sandbox"]["enabled"], true);
            assert_eq!(settings["sandbox"]["autoAllowBashIfSandboxed"], false);
            assert_eq!(value("--permission-mode"), "default");
        }
    }

    #[test]
    fn claude_stream_lines() {
        let p = parse_line(
            Agent::ClaudeCode,
            r#"{"type":"assistant","message":{"content":[{"type":"text","text":"Hi"},{"type":"tool_use","name":"Bash","input":{"command":"ls"}}]}}"#,
        );
        assert!(matches!(&p[0], Parsed::Event { kind: "text", text: Some(t), .. } if t == "Hi"));
        assert!(matches!(&p[1], Parsed::Event { kind: "tool_call", tool: Some(t), .. } if t == "Bash"));
        let perm = parse_line(
            Agent::ClaudeCode,
            r#"{"type":"control_request","request_id":"abc","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"pnpm i","description":"Install"}}}"#,
        );
        assert!(
            matches!(&perm[0], Parsed::Permission { vendor_id, summary, detail: Some(d), .. } if vendor_id == "abc" && summary == "Install" && d == "pnpm i")
        );
        // Each value that is not the main text is in `rest`.
        let input = json!({"command":"ls","description":"List","dangerouslyDisableSandbox":true});
        assert_eq!(
            split_input(&input, &["command"], true),
            ("ls".into(), Some(json!({"dangerouslyDisableSandbox":true})))
        );
        assert_eq!(split_input(&json!({"command":"ls","description":"List"}), &["command"], true), ("ls".into(), None));
        // A long command is whole in `command`, and cut in `detail`.
        let long = format!("echo {} && echo end", "x".repeat(9000));
        let line = json!({"type":"control_request","request_id":"abc","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":long}}});
        let perm = parse_line(Agent::ClaudeCode, &line.to_string());
        assert!(
            matches!(&perm[0], Parsed::Permission { command: Some(c), detail: Some(d), .. } if *c == long && d.len() == 4000)
        );
        let done = parse_line(
            Agent::ClaudeCode,
            r#"{"type":"result","subtype":"success","is_error":false,"result":"Done"}"#,
        );
        assert_eq!(
            done,
            vec![Parsed::TurnDone {
                summary: Some("Done".into()),
                error: false
            }]
        );
        assert!(matches!(
            &parse_line(Agent::ClaudeCode, "plain")[0],
            Parsed::Event { kind: "text", .. }
        ));
    }

    #[test]
    fn claude_permission_responses() {
        let input = json!({"command":"ls"});
        let allow: Value = serde_json::from_str(&permission_response(Agent::ClaudeCode, "abc", &input, Decision::Allow).unwrap()).unwrap();
        assert_eq!(allow["type"], "control_response");
        assert_eq!(allow["response"]["request_id"], "abc");
        assert_eq!(allow["response"]["response"]["behavior"], "allow");
        assert_eq!(allow["response"]["response"]["updatedInput"], input);
        let cancel: Value =
            serde_json::from_str(&permission_response(Agent::ClaudeCode, "abc", &input, Decision::Cancel).unwrap()).unwrap();
        assert_eq!(cancel["response"]["response"]["behavior"], "deny");
        assert_eq!(cancel["response"]["response"]["interrupt"], true);
        assert!(permission_response(Agent::Codex, "x", &input, Decision::Allow).is_none());
    }

    #[test]
    fn codex_stream_lines() {
        let msg = parse_line(
            Agent::Codex,
            r#"{"type":"item.completed","item":{"id":"1","type":"agent_message","text":"Fixed"}}"#,
        );
        assert!(matches!(&msg[0], Parsed::Event { kind: "text", text: Some(t), .. } if t == "Fixed"));
        let failed = parse_line(Agent::Codex, r#"{"type":"turn.failed","error":{"message":"boom"}}"#);
        assert_eq!(
            failed[1],
            Parsed::TurnDone {
                summary: None,
                error: true
            }
        );
    }

    #[test]
    fn pr_url() {
        assert_eq!(
            find_pull_request_url("Opened https://github.com/acme/app/pull/12.").as_deref(),
            Some("https://github.com/acme/app/pull/12")
        );
        assert_eq!(find_pull_request_url("no link"), None);
    }
}
