//! The Desktop owns vendor RPC. Only display events and single-use permissions cross the relay.
use super::limits::{self, Limits};
use super::protocol::{truncate, Agent, Decision};
use super::vendors::Parsed;
use serde_json::{json, Value};

pub fn init(agent: Agent) -> String {
    let client = json!({"name":"duckbot","version":env!("CARGO_PKG_VERSION")});
    if agent == Agent::Codex {
        json!({"id":1,"method":"initialize","params":{"clientInfo":client,"capabilities":{}}})
    } else {
        json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1,"clientInfo":client,"clientCapabilities":{}}})
    }
    .to_string()
}

pub fn permission(agent: Agent, id: &str, input: &Value, decision: Decision) -> Option<String> {
    let id: Value = serde_json::from_str(id).ok()?;
    let allow = decision == Decision::Allow;
    if agent == Agent::Codex {
        return Some(json!({"id":id,"result":{"decision":if allow{"accept"}else{"decline"}}}).to_string());
    }
    let option = input["options"]
        .as_array()?
        .iter()
        .find(|o| o["kind"] == if allow { "allow_once" } else { "reject_once" });
    let outcome = match option.and_then(|o| o["optionId"].as_str()) {
        Some(v) => json!({"outcome":"selected","optionId":v}),
        None => json!({"outcome":"cancelled"}),
    };
    Some(json!({"jsonrpc":"2.0","id":id,"result":{"outcome":outcome}}).to_string())
}

pub enum Action {
    Write(Value),
    /// Written only when this Run can send limits.
    AskLimits(Value),
    Event(Parsed),
    Limits(Limits),
    End(Option<&'static str>),
}
use Action::{End, Event, Write};
pub fn receive(
    agent: Agent,
    line: &str,
    cwd: &str,
    prompt: &str,
    model: Option<&str>,
    effort: Option<&str>,
    read_only: bool,
) -> Vec<Action> {
    let Ok(v) = serde_json::from_str::<Value>(line) else {
        return vec![];
    };
    let p = &v["params"];
    let r = &v["result"];
    let id = &v["id"];
    let method = v["method"].as_str().unwrap_or("");
    let codex = agent == Agent::Codex;
    let fail = || {
        vec![End(Some(
            "The agent could not start. Check its sign-in and version on this Computer.",
        ))]
    };
    if !method.is_empty() && !id.is_null() {
        let request = match (agent, method) {
            (Agent::Codex, "item/commandExecution/requestApproval") => Some(("command", p["command"].as_str())),
            (Agent::Codex, "item/fileChange/requestApproval") => Some(("file change", p["reason"].as_str())),
            (Agent::Agy, "session/request_permission") => Some(("action", p["toolCall"]["title"].as_str())),
            _ => None,
        };
        if let Some((tool, detail)) = request {
            if read_only {
                return vec![Write(json!({"jsonrpc":"2.0","id":id,"result":{"decision":"decline"}}))];
            }
            return vec![Event(Parsed::Permission {
                vendor_id: id.to_string(),
                tool: tool.into(),
                summary: truncate(detail.unwrap_or("Allow this action?"), 400),
                detail: None,
                input: p.clone(),
            })];
        }
        return vec![Write(
            json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Unsupported client operation"}}),
        )];
    }
    if method.is_empty() {
        // Limits are optional: a Codex version without them must still answer.
        if codex && id.as_u64() == Some(5) {
            return limits::codex(r).map(Action::Limits).into_iter().collect();
        }
        if !v["error"].is_null() {
            return fail();
        }
        match (codex, id.as_u64()) {
            (true, Some(1)) => {
                return vec![
                    Write(json!({"method":"initialized"})),
                    Write(json!({"id":2,"method":"account/read","params":{"refreshToken":false}})),
                ]
            }
            (true, Some(2)) => {
                if r["account"].is_null() {
                    return vec![End(Some("Sign in with Codex on this Computer, then try again."))];
                }
                let mut out = vec![Write(
                    json!({"id":3,"method":"thread/start","params":{"cwd":cwd,"ephemeral":true,"model":model,"sandbox":if read_only{"read-only"}else{"workspace-write"},"approvalPolicy":"on-request"}}),
                )];
                // Only a ChatGPT sign-in has limits.
                if r["account"]["type"] == "chatgpt" {
                    out.push(Action::AskLimits(json!({"id":5,"method":"account/rateLimits/read"})));
                }
                return out;
            }
            (true, Some(3)) => {
                let Some(thread) = r["thread"]["id"].as_str() else { return fail() };
                return vec![Write(
                    json!({"id":4,"method":"turn/start","params":{"threadId":thread,"effort":effort,"input":[{"type":"text","text":prompt}]}}),
                )];
            }
            (false, Some(1)) if r["protocolVersion"] == 1 => {
                return vec![Write(
                    json!({"jsonrpc":"2.0","id":2,"method":"session/new","params":{"cwd":cwd,"mcpServers":[]}}),
                )]
            }
            (false, Some(2)) => {
                let Some(session) = r["sessionId"].as_str() else { return fail() };
                return vec![Write(
                    json!({"jsonrpc":"2.0","id":3,"method":"session/prompt","params":{"sessionId":session,"prompt":[{"type":"text","text":prompt}]}}),
                )];
            }
            (false, Some(3)) if r["stopReason"] == "end_turn" => return vec![End(None)],
            (false, Some(1 | 3)) => return fail(),
            _ => return vec![],
        }
    }
    let update = &p["update"];
    let text = match method {
        "turn/completed" if p["turn"]["status"] == "completed" => return vec![End(None)],
        "turn/completed" => {
            return vec![End(Some(
                "Codex could not finish. Check sign-in and connectivity on this Computer.",
            ))]
        }
        "account/rateLimits/updated" if codex => return limits::codex(p).map(Action::Limits).into_iter().collect(),
        "item/completed" if p["item"]["type"] == "agentMessage" => p["item"]["text"].as_str(),
        "session/update" if update["sessionUpdate"] == "agent_message_chunk" => update["content"]["text"].as_str(),
        "item/started" if matches!(p["item"]["type"].as_str(), Some("commandExecution" | "fileChange")) => {
            return vec![Event(Parsed::Event {
                kind: "tool_call",
                text: Some("Working on the project".into()),
                tool: None,
                data: None,
            })]
        }
        "session/update" if update["sessionUpdate"] == "tool_call" => {
            return vec![Event(Parsed::Event {
                kind: "tool_call",
                text: Some(truncate(update["title"].as_str().unwrap_or("Using a tool"), 100)),
                tool: None,
                data: None,
            })]
        }
        _ => None,
    };
    text.map(|s| {
        Event(Parsed::Event {
            kind: "text",
            text: Some(s.to_owned()),
            tool: None,
            data: None,
        })
    })
    .into_iter()
    .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn no_account_stops_before_prompt() {
        let a = receive(
            Agent::Codex,
            r#"{"id":2,"result":{"account":null}}"#,
            "/work",
            "private",
            None,
            None,
            false,
        );
        assert!(matches!(a[0], End(Some(_))));
    }
    #[test]
    fn a_failed_limits_read_does_not_stop_the_run() {
        for line in [r#"{"id":5,"error":{"code":-32600,"message":"no"}}"#, r#"{"id":5,"result":{}}"#] {
            assert!(receive(Agent::Codex, line, "/work", "private", None, None, false).is_empty());
        }
    }
    #[test]
    fn once_only() {
        let p = json!({"options":[{"kind":"allow_always","optionId":"always"},{"kind":"allow_once","optionId":"once"}]});
        let reply = permission(Agent::Agy, "42", &p, Decision::Allow).unwrap();
        assert!(reply.contains("once") && !reply.contains("always"));
    }
}
