//! The namespace leader runs the same Git, vendor and Approval adapters as Desktop.
use super::{launcher::Grant, sandbox};
use duckbot_bridge::{
    agents::{self, AgentLocator, DetectedAgent, Login},
    folders::FolderAllowlist,
    protocol::{events, Agent, AuthKind, BridgeError, ErrorCode, SessionInput, SessionStart},
    runner::{Runner, RunnerOut},
};
use serde_json::{json, Value};
use std::{
    io::{self, BufRead, BufReader, Write},
    os::unix::net::UnixStream,
    path::Path,
    sync::{Arc, Mutex},
};

#[derive(serde::Serialize, serde::Deserialize)]
pub enum Reply {
    Result(Result<Value, BridgeError>),
    Event(String, Value),
}

fn send(out: &Mutex<UnixStream>, reply: Reply) -> io::Result<()> {
    let mut stream = out.lock().unwrap();
    serde_json::to_writer(&mut *stream, &reply)?;
    stream.write_all(b"\n")
}

pub fn run(stream: UnixStream, grant: Option<Grant>) -> io::Result<()> {
    let rt = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()?;
    let locator = AgentLocator {
        dirs: vec!["/usr/local/bin".into(), "/usr/bin".into()],
        home: "/tmp/home".into(),
    };
    let output = Arc::new(Mutex::new(stream.try_clone()?));
    let mut lines = BufReader::new(stream).lines();
    let Some(first) = lines.next() else {
        return Ok(());
    };
    let (origin, payload): (String, Value) = serde_json::from_str(&first?)?;
    let Some(grant) = grant else {
        let mut list = vec![];
        for agent in Agent::ALL {
            if agent == Agent::Agy
                || locator
                    .find(agent.binary())
                    .is_some_and(|p| !sandbox::trusted(&p))
            {
                continue;
            }
            // A server has no vendor login. Never probe a login for detection.
            let version = rt.block_on(agents::version(&locator, agent));
            let installed = version.is_some();
            let supported =
                installed && (agent != Agent::OpenCode || version.as_deref() == Some("2.7.0"));
            list.push(DetectedAgent {
                agent,
                installed,
                version,
                latest_version: None,
                login: Login::Unknown,
                auth_methods: if supported {
                    vec![AuthKind::ApiKey]
                } else {
                    vec![]
                },
            });
        }
        return send(&output, Reply::Result(Ok(json!({"agents":list}))));
    };
    let folders = Arc::new(FolderAllowlist::in_memory());
    folders
        .add(Path::new(&grant.path))
        .map_err(|_| io::Error::other("invalid grant"))?;
    let out = output.clone();
    let limit = Mutex::new(None);
    let runner = Runner::for_server(
        locator,
        folders,
        Arc::new(move |event| {
            let (name, mut payload) = match event {
                RunnerOut::Relay { name, payload } => (name, payload),
                RunnerOut::Usage(snapshot) => (events::USAGE_SNAPSHOT, json!(snapshot)),
                _ => return,
            };
            if name == events::SESSION_EVENT && payload["type"] == "stderr" {
                let text = payload["text"].as_str().unwrap_or_default();
                let message = if text.contains("ENOSPC") || text.contains("No space left on device")
                {
                    Some("The Run reached a storage limit. Check the checkout and temporary files.")
                } else if text.contains("Resource temporarily unavailable")
                    && (text.contains("fork") || text.contains("thread"))
                {
                    Some("The Run reached a process limit. Reduce parallel work and try again.")
                } else {
                    None
                };
                if let Some(reason) = message {
                    *limit.lock().unwrap() = Some(reason);
                    payload["text"] = json!(reason);
                }
            }
            if name == events::SESSION_DONE && payload["status"] == "failed" {
                if let Some(reason) = *limit.lock().unwrap() {
                    payload["summary"] = json!(reason);
                }
            }
            let _ = send(&out, Reply::Event(name.into(), payload));
        }),
        &origin,
    );
    let result = rt.block_on(async {
        let start = SessionStart::parse(payload)?;
        let key = match start.agent {
            Agent::ClaudeCode | Agent::OpenCode => "ANTHROPIC_API_KEY",
            Agent::Codex => "OPENAI_API_KEY",
            Agent::Agy => "",
        };
        if start.auth != AuthKind::ApiKey
            || start.secret_env.0.len() != 1
            || !start
                .secret_env
                .0
                .get(key)
                .is_some_and(|s| !s.trim().is_empty())
        {
            return Err(BridgeError::new(
                ErrorCode::AuthNotAllowed,
                "Use a Vault API key on this server.",
            ));
        }
        for name in ["git", start.agent.binary()] {
            if !runner
                .locator()
                .find(name)
                .is_some_and(|p| sandbox::trusted(&p))
            {
                return Err(BridgeError::new(
                    ErrorCode::AgentNotInstalled,
                    "Install Git and the Coding Agent as root.",
                ));
            }
        }
        runner.start(start).await
    });
    let started = result.is_ok();
    send(&output, Reply::Result(result))?;
    if started {
        for line in lines {
            let value = serde_json::from_str(&line?)?;
            let result = rt.block_on(async { runner.input(SessionInput::parse(value)?).await });
            send(&output, Reply::Result(result))?;
        }
    }
    Ok(())
}
