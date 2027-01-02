use super::{
    accounts, control,
    keys::Keys,
    launcher::{Launcher, UNSAFE},
    runs::Runs,
};
use duckbot_bridge::{
    agents::AgentLocator,
    pairing::DeviceKeyStore,
    relay::ConnState,
    server_scope,
    service::{Bridge, BridgeConfig, Connection, PairMethod},
    token_store::TokenStore,
};
use std::fs::{self, File};
use std::io::{self, IsTerminal, Write};
use std::path::Path;
use std::time::Duration;

const SETUP: &str = "Linux setup is incomplete or unsafe. See the removal steps at https://github.com/AdamAbd/duckbot/blob/main/docs/architecture/bridge.md#linux-server";
const STORAGE: &str = "Cannot access the Bridge data. Check the service account and keyring.";
const BUSY: &str = "The Bridge is busy. Stop the running command and try again.";
const ORIGIN: &str = "Enter the HTTPS address of your Duck Bot installation.";
type Result<T> = std::result::Result<T, &'static str>;

fn address(value: &str) -> Result<String> {
    let url = url::Url::parse(value.trim()).map_err(|_| ORIGIN)?;
    let local = cfg!(feature = "fake-relay")
        && url.scheme() == "http"
        && url.host_str() == Some("127.0.0.1");
    if (!local && url.scheme() != "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(ORIGIN);
    }
    Ok(url.origin().ascii_serialization())
}

fn status(online: bool) -> i32 {
    println!("{}", if online { "Online" } else { "Offline" });
    if online {
        0
    } else {
        2
    }
}

fn wipe() -> Result<()> {
    Keys.clear().map_err(|_| STORAGE)?;
    if Path::new("origin").try_exists().map_err(|_| STORAGE)? {
        let origin = fs::read_to_string("origin").map_err(|_| STORAGE)?;
        let dir = server_scope(&origin);
        if Path::new(&dir).try_exists().map_err(|_| STORAGE)? {
            fs::remove_dir_all(dir).map_err(|_| STORAGE)?;
        }
        fs::remove_file("origin").map_err(|_| STORAGE)?;
    }
    Ok(())
}

pub fn run(command: &str) -> Result<i32> {
    if unsafe { libc::geteuid() } != 0 {
        return Err("The Bridge needs administrator rights. Use sudo.");
    }
    if command == "pair" && (!io::stdin().is_terminal() || !io::stdout().is_terminal()) {
        return Err("Run duckbot pair in a terminal.");
    }
    let Some(ids) = accounts::check(command == "pair").map_err(|_| SETUP)? else {
        return Ok(if command == "status" {
            status(false)
        } else {
            0
        });
    };
    let launcher = if command == "pair" {
        Some(Launcher::start(ids).map_err(|_| UNSAFE)?)
    } else {
        None
    };
    accounts::enter(ids).map_err(|_| SETUP)?;
    let lock = File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open("lock")
        .map_err(|_| STORAGE)?;
    let running = match lock.try_lock() {
        Ok(()) => false,
        Err(fs::TryLockError::WouldBlock) => true,
        Err(_) => return Err(STORAGE),
    };
    if command == "status" {
        return Ok(status(running && Path::new("online").exists()));
    }
    if command == "unpair" {
        if running {
            fs::write("stop", []).map_err(|_| STORAGE)?;
            for _ in 0..100 {
                std::thread::sleep(Duration::from_millis(50));
                if lock.try_lock().is_ok() {
                    return wipe().map(|_| 0);
                }
            }
            return Err(BUSY);
        }
        return wipe().map(|_| 0);
    }
    if running {
        return Err(BUSY);
    }
    let launcher = launcher.ok_or(UNSAFE)?;
    launcher.connect(None).map_err(|_| UNSAFE)?;
    for path in ["online", "stop", "control"] {
        if Path::new(path).try_exists().map_err(|_| STORAGE)? {
            fs::remove_file(path).map_err(|_| STORAGE)?;
        }
    }
    let origin = if Path::new("origin").try_exists().map_err(|_| STORAGE)? {
        address(&fs::read_to_string("origin").map_err(|_| STORAGE)?)?
    } else {
        println!("{ORIGIN}");
        let mut line = String::new();
        io::stdin().read_line(&mut line).map_err(|_| ORIGIN)?;
        let origin = address(&line)?;
        fs::write("origin", &origin).map_err(|_| STORAGE)?;
        origin
    };
    tokio::runtime::Runtime::new()
        .map_err(|_| STORAGE)?
        .block_on(connect(origin, launcher, ids.run))
}

async fn connect(origin: String, launcher: Launcher, uid: u32) -> Result<i32> {
    let name = fs::read_to_string("/proc/sys/kernel/hostname").map_err(|_| STORAGE)?;
    let runs = Runs::new(origin.clone(), uid, launcher);
    let cfg = BridgeConfig {
        data_dir: accounts::HOME.into(),
        api_origin: origin,
        app_version: env!("CARGO_PKG_VERSION").into(),
        device_name: name.trim().to_owned(),
        locator: AgentLocator {
            dirs: vec![],
            home: accounts::HOME.into(),
        },
    };
    let bridge = Bridge::server(cfg, DeviceKeyStore::new(Box::new(Keys)), runs.clone());
    runs.bridge.set(std::sync::Arc::downgrade(&bridge)).unwrap();
    let listener = tokio::net::UnixListener::bind("control").map_err(|_| STORAGE)?;
    let start = async {
        if bridge.status().paired {
            bridge.resume().await;
        } else {
            let result = bridge.pair_start(PairMethod::Code).await.map_err(|_| "Cannot start Pairing. Check the address and key storage. Run duckbot unpair to reset.")?;
            let code = result.pairing.ok_or("Pairing failed.")?.code;
            if code.len() != 9
                || !code.bytes().enumerate().all(|(i, b)| {
                    if i == 4 {
                        b == b'-'
                    } else {
                        b.is_ascii_uppercase() || b.is_ascii_digit()
                    }
                })
            {
                return Err("Invalid Pairing code.");
            }
            writeln!(io::stdout(), "Enter {code} in Settings within 10 minutes.")
                .map_err(|_| STORAGE)?;
        }
        let mut online = false;
        loop {
            let next = match bridge.status().connection {
                Connection::Relay(ConnState::Online { .. }) => true,
                Connection::Relay(ConnState::Connecting | ConnState::Offline { .. })
                | Connection::Pairing => false,
                Connection::Relay(ConnState::Revoked) => {
                    wipe()?;
                    return Err("Desktop removed. Pair again.");
                }
                _ => return Err("Disconnected. Check Settings and run duckbot pair again."),
            };
            if next != online {
                online = next;
                if online {
                    fs::write("online", []).map_err(|_| STORAGE)?;
                    println!("Online. Keep this terminal open.");
                } else {
                    fs::remove_file("online").map_err(|_| STORAGE)?;
                }
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    };
    tokio::select! {
        result = start => result,
        _ = control::serve(listener,runs,bridge.clone())=>Err(STORAGE),
        _ = async { while !Path::new("stop").exists() { tokio::time::sleep(Duration::from_millis(100)).await; } } => Ok(0),
    }
}
