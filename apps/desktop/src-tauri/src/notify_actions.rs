//! M8 Desktop native notification actions (roadmap phase-2.md "Desktop Native Notification
//! Actions"). The Tauri notification plugin has action buttons on mobile only, so macOS uses
//! `mac-notification-sys` directly: one `Approve` button and one `Deny` close button.
//!
//! The decision never happens here. Rust only reports which button the User pressed as the
//! `duckbot://notification-action` event. The WebView then sends the answer to the server
//! `ApprovalStore` (`POST /api/bots/:bot/approvals/:id`), which accepts exactly one answer: a
//! second answer (from the Desk card, Web Push, or another Desktop) gets `409`.
//!
//! Each other notification has no buttons. The notification plugin reports a click on macOS, Windows and
//! Linux, and `on_click` opens the app on the Desk item of the notification. A click never answers.

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Runtime};
use tauri_plugin_notification::{ActionPerformed, NotificationExt};

/// Event the WebView listens to (`src/platform/commands.ts` EVENTS.notificationAction).
pub const NOTIFICATION_ACTION_EVENT: &str = "duckbot://notification-action";
pub const APPROVE_LABEL: &str = "Approve";
pub const DENY_LABEL: &str = "Deny";
const MAX_TITLE: usize = 120;
const MAX_BODY: usize = 240;
const MAX_ID: usize = 128;

/// One "Needs you" Approval notification. Ids only; the server re-checks everything.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApprovalNotice {
    pub desk_item_id: String,
    pub bot: String,
    pub title: String,
    pub body: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ActionKind {
    Approve,
    Deny,
    /// The User clicked the notification body: open Desk on that item.
    Open,
}

/// Payload of `duckbot://notification-action`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationAction {
    pub desk_item_id: String,
    pub bot: String,
    pub action: ActionKind,
}

/// What the native layer reports (mirrors `mac_notification_sys::NotificationResponse`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NativeResponse {
    None,
    ActionButton(String),
    CloseButton(String),
    Click,
}

/// Map a native response to an action. Only our own labels count; anything else is ignored.
pub fn map_response(response: &NativeResponse) -> Option<ActionKind> {
    match response {
        NativeResponse::ActionButton(label) if label == APPROVE_LABEL => Some(ActionKind::Approve),
        NativeResponse::CloseButton(label) if label == DENY_LABEL => Some(ActionKind::Deny),
        NativeResponse::Click => Some(ActionKind::Open),
        _ => None,
    }
}

fn safe_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= MAX_ID
        && value.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == ':')
}

/// The Desk item of a notification, in its `extra` data.
pub const DESK_ITEM_KEY: &str = "deskItemId";

pub fn valid_target(desk_item_id: &str) -> Result<&str, String> {
    safe_id(desk_item_id).then_some(desk_item_id).ok_or_else(|| "invalid notification target".into())
}

/// `None`: not a click on the notification itself. `Some(None)`: a click that only opens the app, for
/// example on `Run started`.
fn clicked(performed: &ActionPerformed) -> Option<Option<NotificationAction>> {
    if performed.action_id() != "tap" {
        return None;
    }
    let id = performed.notification().and_then(|n| n.extra().get(DESK_ITEM_KEY)).and_then(|id| id.as_str());
    Some(id.map(|id| NotificationAction {
        desk_item_id: id.to_string(),
        bot: String::new(),
        action: ActionKind::Open,
    }))
}

/// Call it before the first notification: the plugin reports no click on an earlier one.
pub fn on_click<R: Runtime>(app: &AppHandle<R>) -> tauri_plugin_notification::Result<()> {
    let handle = app.clone();
    app.notification().on_action(move |performed| {
        let Some(target) = clicked(performed) else { return };
        crate::tray::show_main_window(&handle);
        if let Some(action) = target {
            let _ = handle.emit(NOTIFICATION_ACTION_EVENT, action);
        }
    })
}

/// Check and trim WebView input. Ids must be plain tokens (they go into an API path later).
pub fn validate(desk_item_id: &str, bot: &str, title: &str, body: Option<&str>) -> Result<ApprovalNotice, String> {
    if !safe_id(desk_item_id) || !safe_id(bot) {
        return Err("invalid notification target".into());
    }
    let title: String = title.chars().take(MAX_TITLE).collect();
    if title.trim().is_empty() {
        return Err("title is required".into());
    }
    Ok(ApprovalNotice {
        desk_item_id: desk_item_id.to_string(),
        bot: bot.to_string(),
        title,
        body: body.map(|b| b.chars().take(MAX_BODY).collect()),
    })
}

/// A native notifier that blocks until the User answers (or the notification goes away).
pub trait NativeNotifier: Send + Sync + 'static {
    fn show(&self, notice: &ApprovalNotice) -> Result<NativeResponse, String>;
}

/// Show the notice and report at most one action through `emit`. Runs on the caller's thread:
/// `spawn_dispatch` puts it on its own thread because `show` blocks.
pub fn dispatch<N: NativeNotifier + ?Sized>(notifier: &N, notice: &ApprovalNotice, emit: &dyn Fn(NotificationAction)) {
    let Ok(response) = notifier.show(notice) else { return };
    if let Some(action) = map_response(&response) {
        emit(NotificationAction { desk_item_id: notice.desk_item_id.clone(), bot: notice.bot.clone(), action });
    }
}

pub fn spawn_dispatch<N: NativeNotifier>(
    notifier: std::sync::Arc<N>,
    notice: ApprovalNotice,
    emit: impl Fn(NotificationAction) + Send + 'static,
) {
    std::thread::spawn(move || dispatch(notifier.as_ref(), &notice, &emit));
}

/// macOS: `NSUserNotification` through `mac-notification-sys` (same crate the plugin uses).
#[cfg(target_os = "macos")]
pub struct MacNotifier {
    pub bundle_id: String,
}

#[cfg(target_os = "macos")]
impl NativeNotifier for MacNotifier {
    fn show(&self, notice: &ApprovalNotice) -> Result<NativeResponse, String> {
        use mac_notification_sys::{MainButton, Notification, NotificationResponse};
        // Fails with AlreadySet after the first call: harmless.
        let _ = mac_notification_sys::set_application(&self.bundle_id);
        let mut n = Notification::new();
        n.title(&notice.title)
            .main_button(MainButton::SingleAction(APPROVE_LABEL))
            .close_button(DENY_LABEL)
            .wait_for_click(true);
        if let Some(body) = notice.body.as_deref() {
            n.message(body);
        }
        let response = n.send().map_err(|e| format!("notification failed: {e}"))?;
        Ok(match response {
            NotificationResponse::ActionButton(label) => NativeResponse::ActionButton(label),
            NotificationResponse::CloseButton(label) => NativeResponse::CloseButton(label),
            NotificationResponse::Click => NativeResponse::Click,
            _ => NativeResponse::None,
        })
    }
}

/// True when this platform shows Approve and Deny buttons on the notification.
pub const fn actions_supported() -> bool {
    cfg!(target_os = "macos")
}

#[cfg(test)]
mod tests {
    use super::*;

    use std::sync::Mutex;

    struct FakeNotifier(Result<NativeResponse, String>, Mutex<Vec<ApprovalNotice>>);
    impl NativeNotifier for FakeNotifier {
        fn show(&self, notice: &ApprovalNotice) -> Result<NativeResponse, String> {
            self.1.lock().unwrap().push(notice.clone());
            self.0.clone()
        }
    }

    fn notice() -> ApprovalNotice {
        validate("desk_123", "chief-of-staff", "Send email to alex@example.com", Some("Chief of Staff asks")).unwrap()
    }

    fn run(response: Result<NativeResponse, String>) -> Vec<NotificationAction> {
        let notifier = FakeNotifier(response, Mutex::new(Vec::new()));
        let seen = Mutex::new(Vec::new());
        dispatch(&notifier, &notice(), &|a| seen.lock().unwrap().push(a));
        assert_eq!(notifier.1.lock().unwrap().len(), 1, "shown exactly once");
        seen.into_inner().unwrap()
    }

    #[test]
    fn approve_button_reports_approve_with_ids() {
        assert_eq!(
            run(Ok(NativeResponse::ActionButton(APPROVE_LABEL.into()))),
            vec![NotificationAction {
                desk_item_id: "desk_123".into(),
                bot: "chief-of-staff".into(),
                action: ActionKind::Approve
            }]
        );
    }

    #[test]
    fn closing_an_alert_never_answers_an_approval() {
        for label in ["Deny", "Close", "", "Approve"] {
            assert!(run(Ok(NativeResponse::CloseButton(label.into()))).is_empty());
        }
        assert!(run(Ok(NativeResponse::ActionButton("Deny".into()))).is_empty());
    }

    #[test]
    fn click_opens_desk_and_dismiss_reports_nothing() {
        assert_eq!(run(Ok(NativeResponse::Click))[0].action, ActionKind::Open);
        assert!(run(Ok(NativeResponse::None)).is_empty());
        assert!(run(Ok(NativeResponse::ActionButton("Something else".into()))).is_empty());
        assert!(run(Err("not authorized".into())).is_empty());
    }

    #[test]
    fn a_click_opens_the_item_of_the_notification_and_never_answers() {
        let click = |action: &str, extra: serde_json::Value| {
            clicked(
                &serde_json::from_value(serde_json::json!({
                    "actionId": action,
                    "inputValue": null,
                    "notification": { "id": 7, "title": "Alex", "extra": extra },
                }))
                .unwrap(),
            )
        };
        let open = click("tap", serde_json::json!({ "deskItemId": "desk_1" })).unwrap().unwrap();
        assert_eq!((open.desk_item_id.as_str(), open.action), ("desk_1", ActionKind::Open));
        // `Run started` has no item: the click opens the app only.
        assert_eq!(click("tap", serde_json::json!({})), Some(None));
        assert_eq!(click("dismiss", serde_json::json!({ "deskItemId": "desk_1" })), None);
        assert!(valid_target("desk_1").is_ok());
        assert!(valid_target("../me").is_err());
    }

    #[test]
    fn event_payload_is_camel_case_lowercase_action() {
        let json = serde_json::to_string(&NotificationAction {
            desk_item_id: "d1".into(),
            bot: "b".into(),
            action: ActionKind::Approve,
        })
        .unwrap();
        assert_eq!(json, r#"{"deskItemId":"d1","bot":"b","action":"approve"}"#);
    }

    #[test]
    fn validate_rejects_unsafe_ids_and_trims_text() {
        assert!(validate("../x", "bot", "t", None).is_err());
        assert!(validate("d1", "bot/evil", "t", None).is_err());
        assert!(validate("", "bot", "t", None).is_err());
        assert!(validate("d1", "bot", "  ", None).is_err());
        let long = "x".repeat(500);
        let n = validate("d1", "bot", &long, Some(&long)).unwrap();
        assert_eq!(n.title.chars().count(), MAX_TITLE);
        assert_eq!(n.body.unwrap().chars().count(), MAX_BODY);
    }

    #[test]
    fn spawn_dispatch_emits_from_a_thread() {
        let (tx, rx) = std::sync::mpsc::channel();
        let notifier = std::sync::Arc::new(FakeNotifier(
            Ok(NativeResponse::ActionButton(APPROVE_LABEL.into())),
            Mutex::new(Vec::new()),
        ));
        spawn_dispatch(notifier, notice(), move |a| tx.send(a).unwrap());
        let action = rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap();
        assert_eq!(action.action, ActionKind::Approve);
    }
}
