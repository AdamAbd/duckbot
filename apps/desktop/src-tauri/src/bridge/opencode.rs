//! Per-Run OpenCode configuration. See docs/analysis/opencode-vendor-policy.md.
use serde_json::json;
use std::path::Path;
use tokio::process::Command;

pub fn prepare() -> std::io::Result<tempfile::TempDir> {
    let home = tempfile::tempdir()?;
    let deny = |action: &str| json!({"action":action,"resource":"*","effect":"deny"});
    let mut rules = vec![json!({"action":"*","resource":"*","effect":"ask"})];
    rules.extend(["execute", "browser", "skill", "opencode_session_*", "opencode_models",
        "opencode_worktree_*", "automation_*"].into_iter().map(deny));
    let policies: Vec<_> = ["experimental.tool.auto", "experimental.permission.save", "experimental.server.pair",
        "plugin.use", "mcp.use"].into_iter().map(deny).collect();
    let mut agents = serde_json::Map::new();
    for name in ["build", "plan", "general", "explore"] {
        agents.insert(name.into(), json!({"permissions":rules}));
    }
    let config = json!({
        "model":"anthropic/claude-sonnet-4-6", "default_agent":"build",
        "permissions":rules, "agents":agents, "policies":policies, "automations":false,
        "formatter":false, "snapshots":false, "share":"disabled", "update":"disable"
    });
    let dir = home.path().join("config");
    std::fs::create_dir(&dir)?;
    std::fs::write(dir.join("opencode.json"), config.to_string())?;
    Ok(home)
}

pub fn configure(cmd: &mut Command, home: &Path) {
    cmd.env("HOME", home).env("USERPROFILE", home)
        .env("OPENCODE_CONFIG_DIR", home.join("config"))
        .env("OPENCODE_CONFIG_PROJECT_DISABLE", "1")
        .env("OPENCODE_DISABLE_CLAUDE_CODE", "1")
        .env("OPENCODE_DISABLE_AUTOUPDATE", "1")
        .env("OPENCODE_DISABLE_MODELS_FETCH", "1")
        .env("OPENCODE_DISABLE_FREE_MODELS", "1");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bridge::protocol::{Agent, Decision};
    use crate::bridge::rpc::{permission, receive, Action};

    #[test]
    fn only_one_action_and_only_on_the_tested_version() {
        let options = json!({"options":[{"kind":"allow_once","optionId":"once"},{"kind":"reject_once","optionId":"reject"}]});
        for (decision, answer) in [(Decision::Allow, "once"), (Decision::Deny, "reject")] {
            let line = permission(Agent::OpenCode, "4", &options, decision).unwrap();
            let msg: serde_json::Value = serde_json::from_str(&line).unwrap();
            assert_eq!(msg["result"]["outcome"]["optionId"], answer);
        }
        let bad = json!({"options":[{"kind":"allow_once","optionId":"always"}]});
        assert!(permission(Agent::OpenCode, "4", &bad, Decision::Allow).unwrap().contains("cancelled"));
        let init = r#"{"id":1,"result":{"protocolVersion":1,"agentInfo":{"version":"2.7.1"}}}"#;
        assert!(matches!(receive(Agent::OpenCode,init,"/work","hi",None,None,false)[0], Action::End(Some(_))));
        let request = r#"{"id":4,"method":"session/request_permission","params":{"toolCall":{"title":"Read"}}}"#;
        assert!(matches!(receive(Agent::OpenCode,request,"/work","hi",None,None,false)[0], Action::Event(_)));
    }
}

/// Hold a possible prefix until the next ACP message. Never put fragments on the relay.
pub fn redact_chunk(pending: &mut String, chunk: &str, key: &str) -> String {
    pending.push_str(chunk);
    let mut result = pending.replace(key, "[redacted]");
    let keep = key.char_indices().rev().find_map(|(n, _)| result.ends_with(&key[..n]).then_some(n)).unwrap_or(0);
    *pending = result.split_off(result.len() - keep);
    result
}

#[test]
fn keeps_split_keys_off_the_relay() {
    let mut held = String::new();
    assert_eq!(redact_chunk(&mut held, "Hello sk-", "sk-test"), "Hello ");
    assert_eq!(redact_chunk(&mut held, "te", "sk-test"), "");
    assert_eq!(redact_chunk(&mut held, "st!", "sk-test"), "[redacted]!");
}
