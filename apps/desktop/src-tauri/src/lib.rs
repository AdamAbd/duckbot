//! Duck Bot Desktop: Tauri 2 shell around the bundled SPA, tray, Keychain bearer auth,
//! launch at login, notifications, `duckbot://` deep links, and Bridge seams (M3).

mod autostart;
pub mod bridge;
mod commands;
mod downloads;
mod microphone;
pub mod notify_actions;
mod runs;
mod server;
mod state;
pub mod token_store;
mod tray;
mod urls;

use tauri::{Emitter, Manager, RunEvent, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;

use crate::state::AppState;

pub const DEEP_LINK_EVENT: &str = "duckbot://deep-link";
/// Passed by the launch-at-login entry: start in the tray without showing the window.
const AUTOSTART_ARG: &str = "--autostart";

/// Keep valid `duckbot://` links, queue them for a cold start, and notify the SPA.
fn handle_links<R: tauri::Runtime>(app: &tauri::AppHandle<R>, links: Vec<String>) {
    let links: Vec<String> = links.into_iter().filter(|l| urls::is_allowed_deep_link(l)).collect();
    if links.is_empty() {
        return;
    }
    app.state::<AppState>().push_links(links.clone());
    let _ = app.emit(DEEP_LINK_EVENT, links);
    tray::show_main_window(app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let runtime = std::env::var("DUCKBOT_API_URL").ok().and_then(|v| urls::normalize_api_url(&v));
    let mut context = tauri::generate_context!();
    let api_url_override = if cfg!(any(target_os = "linux", target_os = "macos")) {
        let origin = server::saved().unwrap_or_else(|| bridge::api_origin(runtime.as_deref()));
        server::restrict(context.config_mut().app.security.csp.as_mut().expect("Desktop CSP"), &origin);
        Some(origin)
    } else {
        runtime
    };
    let tokens = server::store(api_url_override.as_deref().unwrap_or_default(), token_store::KEYCHAIN_ACCOUNT);

    let app = tauri::Builder::default()
        // Must be the first plugin: a second launch (or a deep link) focuses this instance.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            // The deep-link plugin already emitted the URL (feature "deep-link").
            tray::show_main_window(app);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        // Used from Rust only (native folder picker); no dialog permission is granted to the WebView.
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![AUTOSTART_ARG]),
        ))
        // Without an answer, WebKitGTK refuses the microphone. Each other permission keeps the default of the system.
        .on_permission_request(|_webview, kind| microphone::answer(kind))
        .manage(server::Selection::default())
        .manage(AppState::new(Box::new(tokens), api_url_override.clone()))
        .invoke_handler(tauri::generate_handler![
            commands::auth_get_token,
            commands::auth_set_token,
            commands::auth_clear_token,
            commands::app_info,
            server::check_server,
            server::cancel_server,
            server::use_server,
            commands::notify,
            commands::open_external,
            commands::save_file,
            commands::deep_link_take_pending,
            commands::autostart_status,
            commands::autostart_set_enabled,
            commands::autostart_open_settings,
            commands::microphone_open_settings,
            commands::runs_pause_all,
            commands::notify_approval,
            commands::app_set_theme,
            commands::bridge_status,
            commands::bridge_pair_start,
            commands::bridge_pair_cancel,
            commands::bridge_unpair,
            commands::bridge_folders_list,
            commands::bridge_folders_add,
            commands::bridge_folders_remove,
            commands::bridge_folders_answer,
            commands::bridge_sessions_list,
            commands::bridge_sessions_stop_all,
        ])
        .setup(move |app| {
            tray::build(app)?;
            notify_actions::on_click(app.handle())?;
            // Bridge daemon: lives in the tray, survives window close, reconnects when paired.
            bridge::install(app, api_url_override.as_deref())?;

            // Launch-at-login starts quietly in the tray.
            if std::env::args().any(|a| a == AUTOSTART_ARG) {
                if let Some(window) = app.get_webview_window(tray::MAIN_WINDOW) {
                    let _ = window.hide();
                }
            }

            // M8 Windows and Linux: register `duckbot://` at run time too (portable installs,
            // AppImage without a launcher). macOS registers it from Info.plist.
            #[cfg(any(windows, target_os = "linux"))]
            {
                let _ = app.deep_link().register_all();
            }

            let handle = app.handle().clone();
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                handle_links(&handle, urls.into_iter().map(|u| u.to_string()).collect());
            }
            app.deep_link().on_open_url(move |event| {
                handle_links(&handle, event.urls().into_iter().map(|u| u.to_string()).collect());
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps the daemon in the tray (docs/architecture/bridge.md).
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == tray::MAIN_WINDOW {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(context)
        .expect("error while building Duck Bot Desktop");

    app.run(|handle, event| {
        // macOS: Dock icon click (or `open -a`) shows the hidden window.
        #[cfg(target_os = "macos")]
        if let RunEvent::Reopen { .. } = event {
            tray::show_main_window(handle);
        }
        let _ = (handle, event);
    });
}
