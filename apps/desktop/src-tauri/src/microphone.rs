//! Speak to type: the WebView can use the microphone, and nothing else that it did not have before.
//! macOS also needs `Info.plist` and `Entitlements.plist`, and asks the User itself.

use tauri::webview::{PermissionKind, PermissionResponse};

/// The page with the microphone switch of each app. Linux has no common page.
#[cfg(target_os = "macos")]
pub const SETTINGS_URL: Option<&str> =
    Some("x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone");
#[cfg(windows)]
pub const SETTINGS_URL: Option<&str> = Some("ms-settings:privacy-microphone");
#[cfg(not(any(target_os = "macos", windows)))]
pub const SETTINGS_URL: Option<&str> = None;

/// Only the bundled SPA runs in the window, and it opens the microphone only after a press of the User.
pub fn answer(kind: PermissionKind) -> PermissionResponse {
    match kind {
        PermissionKind::Microphone => PermissionResponse::Allow,
        _ => PermissionResponse::Default,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_only_the_microphone() {
        assert!(matches!(answer(PermissionKind::Microphone), PermissionResponse::Allow));
        for kind in [PermissionKind::Camera, PermissionKind::Geolocation, PermissionKind::Notifications] {
            assert!(matches!(answer(kind), PermissionResponse::Default));
        }
    }
}
