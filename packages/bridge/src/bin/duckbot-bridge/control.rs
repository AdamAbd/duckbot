//! Local folder administration. The socket is inside the key owner's 0700 directory.
use super::{accounts, runs::Runs};
use duckbot_bridge::service::Bridge;
use std::{
    ffi::OsString,
    io::{Read, Write},
    os::unix::net::UnixStream,
    sync::Arc,
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::UnixListener,
};

const OFFLINE: &str = "Keep duckbot pair running and try again.";
const USAGE: &str = "Usage: duckbot folders list | add /path | remove /path";

pub fn command(action: OsString, args: Vec<OsString>) -> Result<i32, &'static str> {
    let action = action.to_str().ok_or(USAGE)?;
    let path = match (action, args.as_slice()) {
        ("list", []) => "",
        ("add" | "remove", [p]) => p
            .to_str()
            .filter(|p| p.starts_with('/') && p.len() <= 1024)
            .ok_or(USAGE)?,
        _ => return Err(USAGE),
    };
    if unsafe { libc::geteuid() } != 0 {
        return Err("The Bridge needs administrator rights. Use sudo.");
    }
    let ids = accounts::check(false)
        .map_err(|_| "Unsafe Bridge accounts.")?
        .ok_or(OFFLINE)?;
    accounts::enter(ids).map_err(|_| OFFLINE)?;
    let mut stream = UnixStream::connect("control").map_err(|_| OFFLINE)?;
    stream
        .set_read_timeout(Some(Duration::from_secs(10)))
        .map_err(|_| OFFLINE)?;
    stream
        .write_all(&serde_json::to_vec(&(action, path)).map_err(|_| USAGE)?)
        .map_err(|_| OFFLINE)?;
    stream
        .shutdown(std::net::Shutdown::Write)
        .map_err(|_| OFFLINE)?;
    let mut body = String::new();
    stream.read_to_string(&mut body).map_err(|_| OFFLINE)?;
    match serde_json::from_str::<Result<String, String>>(&body).map_err(|_| OFFLINE)? {
        Ok(message) => {
            println!("{message}");
            Ok(0)
        }
        Err(message) => {
            eprintln!("{message}");
            Ok(1)
        }
    }
}

pub async fn serve(
    listener: UnixListener,
    runs: Arc<Runs>,
    bridge: Arc<Bridge>,
) -> std::io::Result<()> {
    loop {
        let (mut stream, _) = listener.accept().await?;
        if stream.peer_cred()?.uid() != unsafe { libc::getuid() } {
            continue;
        }
        let mut bytes = vec![];
        if !matches!(
            tokio::time::timeout(
                Duration::from_secs(2),
                (&mut stream).take(8192).read_to_end(&mut bytes)
            )
            .await,
            Ok(Ok(_))
        ) {
            continue;
        }
        let Ok((action, path)) = serde_json::from_slice::<(String, String)>(&bytes) else {
            continue;
        };
        let result = match action.as_str() {
            "list" => Ok(bridge
                .folders
                .list()
                .into_iter()
                .map(|f| f.path)
                .collect::<Vec<_>>()
                .join("\n")),
            "add" if bridge.status().paired => {
                let runs = runs.clone();
                tokio::task::spawn_blocking(move || {
                    runs.add(&path).map(|_| "Folder allowed.".to_string())
                })
                .await?
            }
            "remove" => runs
                .remove(&path)
                .map(|_| "Folder removed.".to_string())
                .map_err(|e| e.to_string()),
            _ => Err("Complete Pairing first.".to_string()),
        };
        let _ = stream.write_all(&serde_json::to_vec(&result)?).await;
    }
}
