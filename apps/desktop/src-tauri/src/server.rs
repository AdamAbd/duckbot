//! A probe has no cookies, token or redirects. Only its checked origin can replace the running server.
use crate::{bridge::BridgeState, state::AppState, token_store::KeyringTokenStore, urls};
use duckbot_bridge::server_scope as scope;
use serde_json::Value;
use std::{path::PathBuf, sync::Mutex, time::Duration};
use tauri::{AppHandle, Manager, Runtime, State};
use tokio::sync::oneshot;

pub fn store(origin: &str, account: &str) -> KeyringTokenStore {
    KeyringTokenStore::new(crate::token_store::KEYCHAIN_SERVICE, format!("{account}{}", scope(origin)))
}

fn mac_config_file(home: PathBuf) -> Option<PathBuf> {
    home.is_absolute().then(|| home.join("Library/Application Support/app.duckbot.desktop/server"))
}

fn config_file() -> Option<PathBuf> {
    if cfg!(target_os = "macos") {
        return mac_config_file(std::env::home_dir()?);
    }
    if !cfg!(target_os = "linux") {
        return None;
    }
    let dir = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::home_dir().map(|home| home.join(".config")))?;
    Some(dir.join("app.duckbot.desktop/server"))
}

pub fn saved() -> Option<String> {
    let origin = std::fs::read_to_string(config_file()?).ok()?;
    checked_origin(&origin)
}

fn checked_origin(value: &str) -> Option<String> {
    let origin = urls::normalize_api_url(value)?;
    // URL permits wildcards and semicolons in hosts. Neither belongs in a CSP origin.
    (value == origin && origin.bytes().all(|c| c.is_ascii_alphanumeric() || b":/.-[]".contains(&c))).then_some(origin)
}

pub fn restrict(csp: &mut tauri::utils::config::Csp, origin: &str) {
    use tauri::utils::config::{Csp, CspDirectiveSources};
    let Csp::DirectiveMap(map) = csp else { panic!("Expected a CSP directive map") };
    let origin = checked_origin(origin).expect("invalid server");
    let socket = origin.replacen("http", "ws", 1);
    map.insert("connect-src".into(), CspDirectiveSources::Inline(format!("'self' ipc: http://ipc.localhost {origin} {socket}")));
    map.insert("img-src".into(), CspDirectiveSources::Inline(format!("'self' data: blob: {origin}")));
}

#[derive(Default)]
pub struct Selection(Mutex<Option<Check>>);

enum Check {
    Pending(oneshot::Sender<()>),
    Ready(String),
}

fn version(value: &str) -> Option<[u64; 3]> {
    let mut parts = value.split('.');
    let result = [parts.next()?.parse().ok()?, parts.next()?.parse().ok()?, parts.next()?.parse().ok()?];
    parts.next().is_none().then_some(result)
}

fn compatible(body: &Value) -> Result<(), &'static str> {
    // Before server selection the health route returned exactly these fields.
    if body == &serde_json::json!({"ok": true, "version": "0.0.0"}) {
        return Err("old");
    }
    if body["server"] != "Duck Bot" || body["ok"] != true {
        return Err("invalid");
    }
    let minimum = body["minAppVersion"].as_str().and_then(version).ok_or("old")?;
    if minimum > version(env!("CARGO_PKG_VERSION")).unwrap() {
        return Err("app");
    }
    if body["migrations"] == "missing" || body["version"].as_str().is_none_or(str::is_empty) {
        return Err("old");
    }
    if body["bindings"] != "ready" || body["migrations"] != "current" {
        return Err("offline");
    }
    Ok(())
}

async fn probe(origin: &str) -> Result<(), &'static str> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .build().map_err(|_| "offline")?;
    let mut response = client.get(format!("{origin}/api/health")).send().await.map_err(|_| "offline")?;
    if !response.status().is_success() {
        return Err("invalid");
    }
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "offline")? {
        if data.len() + chunk.len() > 16384 {
            return Err("invalid");
        }
        data.extend_from_slice(&chunk);
    }
    compatible(&serde_json::from_slice(&data).map_err(|_| "invalid")?)
}

#[tauri::command]
pub async fn check_server(selection: State<'_, Selection>, address: String) -> Result<(), &'static str> {
    let origin = checked_origin(&address).ok_or("invalid")?;
    let (tx, mut rx) = oneshot::channel();
    *selection.0.lock().unwrap() = Some(Check::Pending(tx));
    tokio::select! {
        _ = &mut rx => Err("cancelled"),
        result = probe(&origin) => {
            result?;
            let mut state = selection.0.lock().unwrap();
            if rx.try_recv() != Err(oneshot::error::TryRecvError::Empty) {
                return Err("cancelled");
            }
            *state = Some(Check::Ready(origin));
            Ok(())
        }
    }
}

#[tauri::command]
pub fn cancel_server(selection: State<'_, Selection>) {
    if let Some(Check::Pending(sender)) = selection.0.lock().unwrap().take() {
        let _ = sender.send(());
    }
}

#[tauri::command]
pub async fn use_server<R: Runtime>(
    app: AppHandle<R>, state: State<'_, AppState>, selection: State<'_, Selection>, address: String,
) -> Result<(), &'static str> {
    let Some(Check::Ready(origin)) = selection.0.lock().unwrap().take() else { return Err("unchecked") };
    if origin != address {
        return Err("unchecked");
    }
    let path = config_file().ok_or("storage")?;
    let parent = path.parent().ok_or("storage")?;
    std::fs::create_dir_all(parent).map_err(|_| "storage")?;
    let temp = tempfile::NamedTempFile::new_in(parent).map_err(|_| "storage")?;
    std::fs::write(temp.path(), origin).map_err(|_| "storage")?;
    app.state::<BridgeState>().0.unpair().await.map_err(|_| "pairing")?;
    state.tokens.clear().map_err(|_| "keychain")?;
    app.get_webview_window(crate::tray::MAIN_WINDOW).ok_or("window")?
        .clear_all_browsing_data().map_err(|_| "cache")?;
    temp.persist(path).map_err(|_| "storage")?;
    // Close the old WebView, sockets, notification listeners and outstanding OAuth states together.
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn mac_server_settings_stay_in_the_current_account() {
        let home = PathBuf::from("/Users/test");
        assert_eq!(
            mac_config_file(home.clone()),
            Some(home.join("Library/Application Support/app.duckbot.desktop/server"))
        );
        assert_eq!(mac_config_file(PathBuf::from("relative")), None);
    }

    #[cfg(any(target_os = "linux", target_os = "macos"))]
    #[test]
    fn isolate_pairing_and_credentials_by_origin() {
        assert_ne!(scope("https://a.example"), scope("https://b.example"));
        assert_ne!(scope("https://a.example"), scope("https://a.example:8443"));
        for value in ["https://*.example", "https://a;foo", "http://a.example", "https://user@a.example"] {
            assert!(checked_origin(value).is_none());
        }
    }

    #[test]
    fn legacy_and_incompatible_releases_are_distinct() {
        assert_eq!(compatible(&serde_json::json!({"ok":true,"version":"0.0.0"})), Err("old"));
        let mut body = serde_json::json!({"ok":true,"server":"Duck Bot","version":"0.0.0-dev","minAppVersion":"0.1.0","migrations":"current","bindings":"ready"});
        assert_eq!(compatible(&body), Ok(()));
        body["minAppVersion"] = "100.0.0".into();
        assert_eq!(compatible(&body), Err("app"));
    }

    #[tokio::test]
    async fn health_never_follows_redirects_or_sends_credentials() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let request = probe(&origin);
        let answer = async {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut buf = [0; 4096];
            let len = stream.read(&mut buf).await.unwrap();
            let headers = String::from_utf8_lossy(&buf[..len]).to_lowercase();
            assert!(headers.starts_with("get /api/health "));
            assert!(!headers.contains("authorization") && !headers.contains("cookie"));
            stream.write_all(b"HTTP/1.1 302 Found\r\nLocation: /other\r\nContent-Length: 0\r\n\r\n").await.unwrap();
        };
        let (result, ()) = tokio::join!(request, answer);
        assert_eq!(result, Err("invalid"));
    }
}
