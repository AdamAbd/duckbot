//! The complete list of Tauri commands the WebView can call. Each one is also listed in
//! `build.rs` (AppManifest) and allowed in `capabilities/main.json`. Errors are short strings
//! without secret material.

use serde::Serialize;
#[cfg(target_os = "macos")]
use tauri::Emitter;
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

use crate::autostart::{self, AutostartStatus};
use crate::bridge::folders::AllowedFolder;
use crate::bridge::runner::SessionInfo;
use crate::bridge::service::{BridgeStatus, PairMethod};
use crate::bridge::BridgeState;
use crate::downloads;
use crate::microphone;
use crate::notify_actions;
use crate::runs::{self, PauseAllResult};
use crate::state::AppState;
use crate::urls;

type CmdResult<T> = Result<T, String>;

const MAX_TITLE: usize = 200;
const MAX_BODY: usize = 1000;

// Keychain calls are async commands: a sync command runs on the main thread, and a slow Keychain
// read (or an access prompt after an unsigned rebuild) would freeze the whole window.
#[tauri::command]
pub async fn auth_get_token(state: State<'_, AppState>) -> CmdResult<Option<String>> {
    state.tokens.get().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn auth_set_token(state: State<'_, AppState>, token: String) -> CmdResult<()> {
    state.tokens.set(&token).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn auth_clear_token(state: State<'_, AppState>) -> CmdResult<()> {
    state.tokens.clear().map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    version: String,
    api_base_url: Option<String>,
}

#[tauri::command]
pub fn app_info<R: Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppInfo {
    AppInfo { version: app.package_info().version.to_string(), api_base_url: state.api_url_override.clone() }
}

/// Save a file from the chat or an export in Downloads. The WebView gives a name, never a path.
/// `data` is base64. Async: a large file must not stop the window.
#[tauri::command]
pub async fn save_file<R: Runtime>(app: AppHandle<R>, name: String, data: String) -> CmdResult<()> {
    let bytes = downloads::decode(&data)?;
    let path = app.path();
    // A small Linux system has no setting for this folder.
    let dir = path
        .download_dir()
        .or_else(|_| path.home_dir().map(|home| home.join("Downloads")))
        .map_err(|_| "no Downloads folder")?;
    downloads::save(&dir, &name, &bytes).map_err(|_| "could not save the file".to_string())
}

/// Native notification without buttons. A click opens the app, and the Desk item if there is one
/// (`notify_actions::on_click`).
#[tauri::command]
pub fn notify<R: Runtime>(
    app: AppHandle<R>,
    title: String,
    body: Option<String>,
    desk_item_id: Option<String>,
) -> CmdResult<()> {
    let title: String = title.chars().take(MAX_TITLE).collect();
    if title.trim().is_empty() {
        return Err("title is required".into());
    }
    let mut builder = app.notification().builder().title(title);
    if let Some(body) = body {
        builder = builder.body(body.chars().take(MAX_BODY).collect::<String>());
    }
    if let Some(id) = desk_item_id {
        builder = builder.extra(notify_actions::DESK_ITEM_KEY, notify_actions::valid_target(&id)?);
    }
    builder.show().map_err(|e| format!("notification failed: {e}"))
}

/// M8 "Needs you" Approval notification. macOS shows `Approve`. A press of that
/// button comes back as `duckbot://notification-action` and the WebView answers the server
/// `ApprovalStore`. Other platforms show a notification without buttons (a click opens the item). Returns
/// whether action buttons were shown.
#[tauri::command]
pub fn notify_approval<R: Runtime>(
    app: AppHandle<R>,
    desk_item_id: String,
    bot: String,
    title: String,
    body: Option<String>,
) -> CmdResult<bool> {
    let notice = notify_actions::validate(&desk_item_id, &bot, &title, body.as_deref())?;
    #[cfg(target_os = "macos")]
    {
        let bundle_id = app.config().identifier.clone();
        let handle = app.clone();
        notify_actions::spawn_dispatch(
            std::sync::Arc::new(notify_actions::MacNotifier { bundle_id }),
            notice,
            move |action| {
                if action.action == notify_actions::ActionKind::Open {
                    crate::tray::show_main_window(&handle);
                }
                let _ = handle.emit(notify_actions::NOTIFICATION_ACTION_EVENT, action);
            },
        );
        Ok(true)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let mut builder =
            app.notification().builder().title(notice.title).extra(notify_actions::DESK_ITEM_KEY, notice.desk_item_id);
        if let Some(body) = notice.body {
            builder = builder.body(body);
        }
        builder.show().map_err(|e| format!("notification failed: {e}"))?;
        Ok(false)
    }
}

/// M8 Theme: native window theme (title bar, menus). `None` follows the OS.
#[tauri::command]
pub fn app_set_theme<R: Runtime>(app: AppHandle<R>, theme: Option<String>) -> CmdResult<()> {
    let value = match theme.as_deref() {
        Some("light") => Some(tauri::Theme::Light),
        Some("dark") => Some(tauri::Theme::Dark),
        None | Some("system") => None,
        Some(_) => return Err("unknown theme".into()),
    };
    if let Some(window) = app.get_webview_window(crate::tray::MAIN_WINDOW) {
        window.set_theme(value).map_err(|e| format!("theme failed: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn open_external<R: Runtime>(app: AppHandle<R>, url: String) -> CmdResult<()> {
    if !urls::is_allowed_external_url(&url) {
        return Err("url not allowed".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| format!("open failed: {e}"))
}

#[tauri::command]
pub fn deep_link_take_pending(state: State<'_, AppState>) -> Vec<String> {
    state.take_links()
}

// Async: the system can answer slowly, and a sync command would freeze the window.
#[tauri::command]
pub async fn autostart_status<R: Runtime>(app: AppHandle<R>) -> CmdResult<AutostartStatus> {
    autostart::status(&app)
}

/// Opens the system page where the User can permit the app again.
#[tauri::command]
pub fn autostart_open_settings<R: Runtime>(app: AppHandle<R>) -> CmdResult<()> {
    let url = autostart::SETTINGS_URL.ok_or("no settings page on this system")?;
    app.opener().open_url(url, None::<&str>).map_err(|e| format!("open failed: {e}"))
}

#[tauri::command]
pub fn microphone_open_settings<R: Runtime>(app: AppHandle<R>) -> CmdResult<()> {
    let url = microphone::SETTINGS_URL.ok_or("no settings page on this system")?;
    app.opener().open_url(url, None::<&str>).map_err(|e| format!("open failed: {e}"))
}

#[tauri::command]
pub async fn autostart_set_enabled<R: Runtime>(app: AppHandle<R>, enabled: bool) -> CmdResult<()> {
    use tauri_plugin_autostart::ManagerExt;
    let manager = app.autolaunch();
    let result = if enabled { manager.enable() } else { manager.disable() };
    result.map_err(|e| format!("autostart: {e}"))
}

/// Kill switch: stop every local Run (≤ 5 s) and call `POST /api/runs/pause-all`.
#[tauri::command]
pub async fn runs_pause_all<R: Runtime>(app: AppHandle<R>) -> PauseAllResult {
    runs::pause_all(&app).await
}

// --- Bridge (M3). The WebView never sends a path, a command, or a key: folders come from the
// native picker in Rust, and Pairing talks to the server from Rust. ---

#[tauri::command]
pub fn bridge_status(bridge: State<'_, BridgeState>) -> BridgeStatus {
    bridge.0.status()
}

/// `method`: `auto` (default: signed-in session, else code) or `code`.
#[tauri::command]
pub async fn bridge_pair_start(bridge: State<'_, BridgeState>, method: Option<PairMethod>) -> CmdResult<BridgeStatus> {
    let b = bridge.0.clone();
    b.pair_start(method.unwrap_or_default()).await
}

#[tauri::command]
pub fn bridge_pair_cancel(bridge: State<'_, BridgeState>) -> BridgeStatus {
    bridge.0.pair_cancel();
    bridge.0.status()
}

#[tauri::command]
pub async fn bridge_unpair(bridge: State<'_, BridgeState>) -> CmdResult<BridgeStatus> {
    let b = bridge.0.clone();
    b.unpair().await
}

#[tauri::command]
pub fn bridge_folders_list(bridge: State<'_, BridgeState>) -> Vec<AllowedFolder> {
    bridge.0.folders.list()
}

/// Opens the native folder picker. Returns `null` when the User cancels.
#[tauri::command]
pub async fn bridge_folders_add<R: Runtime>(app: AppHandle<R>, bridge: State<'_, BridgeState>) -> CmdResult<Option<AllowedFolder>> {
    use tauri_plugin_dialog::DialogExt;
    let picker = app.dialog().file().set_title("Allow a folder for Coding Agents");
    let picked = tauri::async_runtime::spawn_blocking(move || picker.blocking_pick_folder())
        .await
        .map_err(|_| "folder picker failed".to_string())?;
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(|_| "not a local folder".to_string())?;
    bridge.0.folder_added(&path).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn bridge_folders_answer(bridge: State<'_, BridgeState>, desktop_id: String, id: String, allow: bool) -> CmdResult<()> {
    bridge.0.answer_folder(&desktop_id, &id, allow)
}

#[tauri::command]
pub fn bridge_folders_remove(bridge: State<'_, BridgeState>, id: String) -> CmdResult<bool> {
    if id.len() > 64 {
        return Err("invalid id".into());
    }
    bridge.0.folder_removed(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn bridge_sessions_list(bridge: State<'_, BridgeState>) -> Vec<SessionInfo> {
    bridge.0.runner().list()
}

/// Same as the tray kill switch.
#[tauri::command]
pub async fn bridge_sessions_stop_all<R: Runtime>(app: AppHandle<R>) -> PauseAllResult {
    runs::pause_all(&app).await
}
