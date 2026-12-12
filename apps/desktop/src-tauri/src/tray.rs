//! Menu bar (tray) icon: Open Duck Bot, Pause all Runs (kill switch), Quit.

use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Manager, Runtime};

use crate::runs;

pub const MAIN_WINDOW: &str = "main";

pub fn show_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Show how many Coding Agent Runs are active (tooltip and the kill-switch item).
pub fn set_active_runs<R: Runtime>(app: &AppHandle<R>, active: usize) {
    if let Some(tray) = app.tray_by_id("main") {
        let tip = match active {
            0 => "Duck Bot".to_string(),
            1 => "Duck Bot: 1 Run active".to_string(),
            n => format!("Duck Bot: {n} Runs active"),
        };
        let _ = tray.set_tooltip(Some(tip));
        #[cfg(target_os = "macos")]
        let _ = tray.set_title(if active > 0 { Some(format!("{active}")) } else { None::<String> });
    }
    if let Some(items) = app.try_state::<TrayItems<R>>() {
        if let Some(item) = items.pause.as_ref() {
            let _ = item.set_text(if active > 0 { format!("Pause all Runs ({active})") } else { "Pause all Runs".to_string() });
        }
    }
}

/// Menu items that change at runtime.
pub struct TrayItems<R: Runtime> {
    pub pause: Option<tauri::menu::MenuItem<R>>,
}

pub fn build<R: Runtime>(app: &App<R>) -> tauri::Result<()> {
    let open = MenuItemBuilder::with_id("open", "Open Duck Bot").build(app)?;
    let pause = MenuItemBuilder::with_id("pause_all", "Pause all Runs").build(app)?;
    let quit = MenuItemBuilder::with_id("quit", "Quit Duck Bot").build(app)?;
    let menu = MenuBuilder::new(app).items(&[&open, &pause]).separator().items(&[&quit]).build()?;
    app.manage(TrayItems { pause: Some(pause.clone()) });

    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Duck Bot")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main_window(app),
            "pause_all" => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = runs::pause_all(&app).await;
                });
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            // Left click opens the menu (macOS convention); a double click also shows the window.
            if let TrayIconEvent::DoubleClick { button: MouseButton::Left, .. } = event {
                show_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}
