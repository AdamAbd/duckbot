/// Every app command must be listed here. Tauri then requires an explicit `allow-<command>`
/// permission in `capabilities/*.json`, so an unlisted command is never reachable from the
/// WebView. Keep in sync with `src/commands.rs` and `../src/platform/commands.ts`.
const COMMANDS: &[&str] = &[
    "auth_get_token",
    "auth_set_token",
    "auth_clear_token",
    "app_info",
    "check_server",
    "cancel_server",
    "use_server",
    "notify",
    "open_external",
    "save_file",
    "deep_link_take_pending",
    "autostart_status",
    "autostart_set_enabled",
    "autostart_open_settings",
    "microphone_open_settings",
    "runs_pause_all",
    // M8 notification actions and Theme
    "notify_approval",
    "app_set_theme",
    // M3 Bridge (`src/bridge/mod.rs` BRIDGE_COMMANDS)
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

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
