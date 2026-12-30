//! Web-to-Desktop Bridge daemon (Phase 1 M3). Wire contract: docs/architecture/bridge-protocol.md.
//!
//! - `relay`:    outbound WS(S) to the `DesktopRelay` DO, Ed25519 challenge, backoff, heartbeat,
//!               wake detection, closed command list.
//! - `pairing`:  Ed25519 device key in the Keychain (`device-key`), Pairing code display.
//! - `folders`:  Desktop-only folder allowlist (`No access` by default), canonical paths.
//! - `agents`:   Coding Agent install and login detection through the vendors' own status commands.
//! - `runner`:   one session per Run in its own git worktree (`worktree`), vendor adapters
//!               (`vendors`), permission forwarding, timeouts, the 5-second kill switch.
//! - `limits`:   vendor limits from official interfaces, as numbers only (`usage.snapshot`).
//! - `service`:  ties it together and answers relay commands; `install` wires it to Tauri.
//!
//! Tauri commands (`BRIDGE_COMMANDS`) are listed in `build.rs`, `capabilities/main.json`, the
//! `invoke_handler` in `lib.rs`, and `src/platform/commands.ts`.

pub mod agents;
mod opencode;
mod rpc;
#[cfg(any(test, feature = "fake-relay"))]
pub mod fake_relay;
pub mod folders;
mod limits;
// Unix-only tests (shell scripts, symlinks, process groups). Windows CI runs the rest.
#[cfg(all(test, unix))]
mod integration_tests;
pub mod pairing;
pub mod platform;
pub mod protocol;
pub mod relay;
pub mod runner;
pub mod service;
#[cfg(target_os = "linux")]
mod sleep;
pub mod vendors;
pub mod worktree;

use std::sync::Arc;

use serde_json::json;
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_notification::NotificationExt;

use self::agents::AgentLocator;
use self::pairing::DeviceKeyStore;
use self::service::{Bridge, BridgeConfig, UiEvent};
use crate::token_store::{TokenStore, KEYCHAIN_ACCOUNT};

/// Tauri command names of the Bridge UI seam.
pub const BRIDGE_COMMANDS: &[&str] = &[
    "bridge_status",
    "bridge_pair_start",
    "bridge_pair_cancel",
    "bridge_unpair",
    "bridge_folders_list",
    "bridge_folders_add",
    "bridge_folders_remove",
    "bridge_sessions_list",
    "bridge_sessions_stop_all",
];

pub const STATUS_EVENT: &str = "duckbot://bridge-status";
pub const SESSION_EVENT: &str = "duckbot://bridge-session";
/// Events (Rust -> SPA).
pub const BRIDGE_EVENTS: &[&str] = &[STATUS_EVENT, SESSION_EVENT];

/// Managed state: the Bridge service.
pub struct BridgeState(pub Arc<Bridge>);

/// API origin for the daemon: launch override, then the build value, then the mode default
/// (same order as `src/config.ts`).
pub fn api_origin(override_url: Option<&str>) -> String {
    override_url
        .map(str::to_string)
        .or_else(|| option_env!("VITE_DUCKBOT_API_URL").and_then(crate::urls::normalize_api_url))
        .unwrap_or_else(|| {
            if cfg!(debug_assertions) { "http://localhost:3000" } else { "https://duckbot-web.adam2802002.workers.dev" }.to_string()
        })
}

fn device_name() -> String {
    std::process::Command::new("/usr/sbin/scutil")
        .args(["--get", "ComputerName"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "Mac".to_string())
}

fn agent_label(agent: protocol::Agent) -> &'static str {
    match agent {
        protocol::Agent::ClaudeCode => "Claude Code",
        protocol::Agent::Codex => "Codex",
        protocol::Agent::Agy => "Antigravity",
        protocol::Agent::OpenCode => "OpenCode",
    }
}

/// Create the Bridge, manage it, and reconnect if this Desktop is already paired.
pub fn install<R: Runtime>(app: &tauri::App<R>, api_override: Option<&str>) -> tauri::Result<()> {
    let handle = app.handle().clone();
    let data_dir = app.path().app_data_dir()?;
    let cfg = BridgeConfig {
        data_dir,
        api_origin: api_origin(api_override),
        app_version: app.package_info().version.to_string(),
        device_name: device_name(),
        locator: AgentLocator::from_env(),
    };
    let ui_handle = handle.clone();
    let ui = Arc::new(move |event: UiEvent| on_ui_event(&ui_handle, event));
    // The session token (for automatic Pairing and the pause-all call) is read from the Keychain
    // when needed; it never leaves Rust except as the bearer header to the API origin.
    let tokens = crate::server::store(&cfg.api_origin, KEYCHAIN_ACCOUNT);
    let token = Arc::new(move || tokens.get().ok().flatten());
    let keys = DeviceKeyStore::new(Box::new(crate::server::store(&cfg.api_origin, pairing::DEVICE_KEY_ACCOUNT)));
    let bridge = Bridge::new(cfg, keys, token, ui);
    app.manage(BridgeState(bridge.clone()));
    #[cfg(target_os = "linux")]
    tauri::async_runtime::spawn(sleep::watch(bridge.clone()));
    tauri::async_runtime::spawn(async move { bridge.resume().await });
    Ok(())
}

fn on_ui_event<R: Runtime>(app: &AppHandle<R>, event: UiEvent) {
    match event {
        UiEvent::Status(status) => {
            let _ = app.emit(STATUS_EVENT, status);
        }
        UiEvent::Session { sessions, event } => {
            crate::tray::set_active_runs(app, sessions.len());
            let payload = match event {
                Some((name, payload)) => json!({ "sessions": sessions, "event": { "name": name, "payload": payload } }),
                None => json!({ "sessions": sessions }),
            };
            let _ = app.emit(SESSION_EVENT, payload);
        }
        UiEvent::RunStarted(info) => {
            // Always on (docs/architecture/bridge.md "User awareness"): it cannot be turned off.
            let _ = app
                .notification()
                .builder()
                .title("Run started on a Desktop")
                .body(format!("{} on {}", agent_label(info.agent), info.branch))
                .show();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bridge_commands_are_registered_everywhere() {
        let build_rs = include_str!("../../build.rs");
        let capability = include_str!("../../capabilities/main.json");
        let lib_rs = include_str!("../lib.rs");
        let commands_ts = include_str!("../../../src/platform/commands.ts");
        for name in BRIDGE_COMMANDS {
            assert!(build_rs.contains(&format!("\"{name}\"")), "{name} missing in build.rs");
            assert!(capability.contains(&format!("allow-{}", name.replace('_', "-"))), "{name} missing in capability");
            assert!(lib_rs.contains(&format!("commands::{name},")), "{name} missing in generate_handler!");
            assert!(commands_ts.contains(&format!("\"{name}\"")), "{name} missing in commands.ts");
        }
        for event in BRIDGE_EVENTS {
            assert!(commands_ts.contains(event), "{event} missing in commands.ts");
        }
    }

    #[test]
    fn api_origin_order() {
        assert_eq!(api_origin(Some("http://127.0.0.1:8787")), "http://127.0.0.1:8787");
        assert!(api_origin(None).starts_with("http"));
    }
}
