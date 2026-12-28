//! `Open at login`: the state that the system really has. `tauri-plugin-autostart` writes the login
//! entry, but it does not tell when the User turned the entry off in the system settings.

use serde::Serialize;
use tauri::{AppHandle, Runtime};
use tauri_plugin_autostart::ManagerExt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AutostartState {
    On,
    Off,
    /// The entry exists, but the system does not start it. Only its settings can permit it again.
    Blocked,
}

#[derive(Debug, Serialize)]
pub struct AutostartStatus {
    state: AutostartState,
    /// Name of the system, for the reason in the row.
    system: &'static str,
}

#[cfg(target_os = "macos")]
const SYSTEM: &str = "macOS";
#[cfg(windows)]
const SYSTEM: &str = "Windows";
#[cfg(not(any(target_os = "macos", windows)))]
const SYSTEM: &str = "Linux";

/// Login Items (macOS) and Startup apps (Windows). Linux has no common page, and never blocks.
#[cfg(target_os = "macos")]
pub const SETTINGS_URL: Option<&str> = Some("x-apple.systempreferences:com.apple.LoginItems-Settings.extension");
#[cfg(windows)]
pub const SETTINGS_URL: Option<&str> = Some("ms-settings:startupapps");
#[cfg(not(any(target_os = "macos", windows)))]
pub const SETTINGS_URL: Option<&str> = None;

pub fn status<R: Runtime>(app: &AppHandle<R>) -> Result<AutostartStatus, String> {
    let enabled = app.autolaunch().is_enabled().map_err(|e| format!("autostart: {e}"))?;
    Ok(AutostartStatus { state: system_state(app, enabled), system: SYSTEM })
}

/// `enabled`: the LaunchAgent file exists.
#[cfg(target_os = "macos")]
fn system_state<R: Runtime>(app: &AppHandle<R>, enabled: bool) -> AutostartState {
    use objc2::runtime::AnyClass;
    use objc2_foundation::{NSString, NSURL};
    use objc2_service_management::{SMAppService, SMAppServiceStatus};
    use tauri::Manager;

    if !enabled {
        return AutostartState::Off;
    }
    // macOS 12 has no Login Items page for agents, so it cannot block one.
    let Ok(home) = app.path().home_dir() else { return AutostartState::On };
    if AnyClass::get(c"SMAppService").is_none() {
        return AutostartState::On;
    }
    // The same path as `auto-launch` (`MacosLauncher::LaunchAgent`).
    let plist = home.join("Library/LaunchAgents").join(format!("{}.plist", app.package_info().name));
    let url = NSURL::fileURLWithPath(&NSString::from_str(&plist.to_string_lossy()));
    // SAFETY: a class method that only reads. The class exists (checked above).
    let status = unsafe { SMAppService::statusForLegacyURL(&url) };
    // Just after the file is written, macOS can still answer `NotFound`. Only a refusal is a block.
    if status == SMAppServiceStatus::RequiresApproval {
        AutostartState::Blocked
    } else {
        AutostartState::On
    }
}

/// `enabled`: the `Run` value exists and Windows did not turn it off.
#[cfg(windows)]
fn system_state<R: Runtime>(app: &AppHandle<R>, enabled: bool) -> AutostartState {
    use windows_registry::{CURRENT_USER, LOCAL_MACHINE};

    const RUN: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run";
    let name = &app.package_info().name;
    let registered = [CURRENT_USER, LOCAL_MACHINE]
        .into_iter()
        .any(|root| root.open(RUN).and_then(|key| key.get_string(name)).is_ok());
    match (enabled, registered) {
        (true, _) => AutostartState::On,
        (false, true) => AutostartState::Blocked,
        (false, false) => AutostartState::Off,
    }
}

/// `enabled`: the XDG autostart file exists. A desktop can keep the file and turn it off inside. The
/// switch then shows off, and turning it on writes the file again.
#[cfg(not(any(target_os = "macos", windows)))]
fn system_state<R: Runtime>(app: &AppHandle<R>, enabled: bool) -> AutostartState {
    use tauri::Manager;

    // The same path as `auto-launch` (`LinuxLaunchMode::XdgAutostart`).
    let file = app
        .path()
        .home_dir()
        .map(|home| home.join(".config/autostart").join(format!("{}.desktop", app.package_info().name)));
    let turned_off = file.ok().and_then(|f| std::fs::read_to_string(f).ok()).is_some_and(|entry| is_turned_off(&entry));
    if enabled && !turned_off {
        AutostartState::On
    } else {
        AutostartState::Off
    }
}

/// `Hidden` is in the XDG standard. GNOME and Cinnamon write `X-GNOME-Autostart-enabled`.
#[cfg(any(test, not(any(target_os = "macos", windows))))]
fn is_turned_off(entry: &str) -> bool {
    entry.lines().filter_map(|line| line.split_once('=')).any(|(key, value)| {
        matches!((key.trim(), value.trim()), ("Hidden", "true") | ("X-GNOME-Autostart-enabled", "false"))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_an_entry_that_the_desktop_turned_off() {
        let entry = "[Desktop Entry]\nType=Application\nName=Duck Bot\nExec=/opt/duckbot --autostart\n";
        assert!(!is_turned_off(entry));
        assert!(!is_turned_off(&format!("{entry}X-GNOME-Autostart-enabled=true\nHidden=false\n")));
        assert!(is_turned_off(&format!("{entry}X-GNOME-Autostart-enabled=false\n")));
        assert!(is_turned_off(&format!("{entry}Hidden=true\n")));
    }

    #[test]
    fn sends_the_state_in_lower_case() {
        let json = serde_json::to_value(AutostartStatus { state: AutostartState::Blocked, system: "macOS" }).unwrap();
        assert_eq!(json, serde_json::json!({ "state": "blocked", "system": "macOS" }));
    }
}
