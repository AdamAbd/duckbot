//! Tauri adapter for the shared Bridge daemon.

pub use duckbot_bridge::{agents, folders, pairing, platform, protocol, relay, runner, service, vendors, worktree};
#[cfg(feature = "fake-relay")]
pub use duckbot_bridge::fake_relay;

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
    "bridge_folders_answer",
    "bridge_sessions_list",
    "bridge_sessions_stop_all",
];

pub const STATUS_EVENT: &str = "duckbot://bridge-status";
pub const DESK_EVENT: &str = "duckbot://bridge-desk";
pub const SESSION_EVENT: &str = "duckbot://bridge-session";
/// Events (Rust -> SPA).
pub const BRIDGE_EVENTS: &[&str] = &[STATUS_EVENT, SESSION_EVENT, DESK_EVENT];

/// Managed state: the Bridge service.
pub struct BridgeState(pub Arc<Bridge>);

/// API origin for the daemon: launch override, then the build value, then the mode default
/// (same order as `src/config.ts`).
pub fn api_origin(override_url: Option<&str>) -> String {
    resolve_origin(override_url, option_env!("VITE_DUCKBOT_API_URL"), cfg!(debug_assertions))
}

fn resolve_origin(override_url: Option<&str>, build: Option<&str>, dev: bool) -> String {
    override_url
        .map(str::to_string)
        .or_else(|| build.and_then(crate::urls::normalize_api_url))
        .unwrap_or_else(|| {
            if dev { "http://localhost:3000" } else { "https://duckbot.adamabd.id" }.to_string()
        })
}

#[cfg(target_os = "linux")]
fn device_name() -> String {
    "Linux".to_string()
}

#[cfg(not(target_os = "linux"))]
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
    tauri::async_runtime::spawn(async move { bridge.resume().await });
    Ok(())
}

fn on_ui_event<R: Runtime>(app: &AppHandle<R>, event: UiEvent) {
    match event {
        UiEvent::DeskChanged => {
            let _ = app.emit_to(crate::tray::MAIN_WINDOW, DESK_EVENT, ());
        }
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

    #[cfg(any(target_os = "linux", target_os = "macos"))]
    #[test]
    fn shared_bridge_reads_existing_scoped_pairing_and_folders() {
        use crate::token_store::MemoryTokenStore;

        let data = tempfile::tempdir().unwrap();
        // A known Desktop storage directory and v1 files from before the crate split.
        let dir = data.path().join("38612c965a9c4c35d713439919804ad960eb54d0ad41b4362ffd85343d4bbb4f");
        std::fs::create_dir(&dir).unwrap();
        std::fs::write(dir.join("bridge.json"), r#"{"desktopId":"dsk_0123456789abcdefghijklmnop"}"#).unwrap();
        std::fs::write(
            dir.join("bridge-folders.json"),
            r#"{"version":1,"updated_at":10,"folders":[{"id":"0123456789abcdef","name":"repo","path":"/tmp/repo","addedAt":9}]}"#,
        )
        .unwrap();

        let bridge = duckbot_bridge::service::Bridge::new(
            BridgeConfig {
                data_dir: data.path().to_path_buf(),
                api_origin: "https://a.example".into(),
                app_version: "0.1.0".into(),
                device_name: "Linux".into(),
                locator: AgentLocator::from_env(),
            },
            DeviceKeyStore::new(Box::new(MemoryTokenStore::default())),
            Arc::new(|| None),
            Arc::new(|_| {}),
        );
        let status = bridge.status();
        assert_eq!(status.desktop_id.as_deref(), Some("dsk_0123456789abcdefghijklmnop"));
        assert_eq!(status.folders.len(), 1);
        assert_eq!(status.folders[0].path, "/tmp/repo");
        assert_eq!(status.folders[0].id, "0123456789abcdef");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_session_label_does_not_claim_to_be_a_mac() {
        assert_eq!(device_name(), "Linux");
    }

    #[test]
    fn api_origin_order() {
        assert_eq!(resolve_origin(None, None, false), "https://duckbot.adamabd.id");
        assert_eq!(resolve_origin(None, None, true), "http://localhost:3000");
        assert_eq!(resolve_origin(None, Some("https://build.example/"), false), "https://build.example");
        assert_eq!(api_origin(Some("http://127.0.0.1:8787")), "http://127.0.0.1:8787");
        assert!(api_origin(None).starts_with("http"));
    }
}
