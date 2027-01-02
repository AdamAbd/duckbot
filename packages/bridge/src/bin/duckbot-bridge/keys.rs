use duckbot_bridge::token_store::{StoreError, TokenStore};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::Path;

const FILE: &str = "device-key";
const MARKER: &str = "keyring";

pub struct Keys;

fn unavailable<T>(_: T) -> StoreError {
    StoreError::Backend("Device key unavailable".into())
}

fn entry() -> Result<keyring::Entry, StoreError> {
    keyring::Entry::new("app.duckbot.bridge", FILE).map_err(unavailable)
}

fn has_keyring() -> Result<bool, StoreError> {
    let runtime = std::env::var_os("XDG_RUNTIME_DIR").ok_or_else(|| unavailable(()))?;
    if !Path::new(&runtime)
        .join("bus")
        .try_exists()
        .map_err(unavailable)?
    {
        return Ok(false);
    }
    // A session bus can exist without Secret Service. Include services started on demand.
    let bus = zbus::blocking::Connection::session().map_err(unavailable)?;
    let proxy = zbus::blocking::fdo::DBusProxy::new(&bus).map_err(unavailable)?;
    let active = proxy.list_names().map_err(unavailable)?;
    let available = proxy.list_activatable_names().map_err(unavailable)?;
    let service = "org.freedesktop.secrets";
    Ok(active.iter().any(|n| n.as_str() == service)
        || available.iter().any(|n| n.as_str() == service))
}

fn remove(path: &str) -> Result<(), StoreError> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(unavailable(e)),
    }
}

impl TokenStore for Keys {
    fn get(&self) -> Result<Option<String>, StoreError> {
        if Path::new(MARKER).try_exists().map_err(unavailable)? {
            return match entry()?.get_password() {
                Ok(key) => Ok(Some(key)),
                Err(keyring::Error::NoEntry) => Ok(None),
                Err(e) => Err(unavailable(e)),
            };
        }
        if !Path::new(FILE).try_exists().map_err(unavailable)? {
            return Ok(None);
        }
        let meta = fs::symlink_metadata(FILE).map_err(unavailable)?;
        if !meta.is_file() || meta.nlink() != 1 || meta.mode() & 0o7777 != 0o600 || meta.len() != 44
        {
            return Err(unavailable(()));
        }
        fs::read_to_string(FILE).map(Some).map_err(unavailable)
    }

    fn set(&self, key: &str) -> Result<(), StoreError> {
        // Record the backend first. A locked or disconnected keyring must never cause a downgrade.
        if Path::new(MARKER).try_exists().map_err(unavailable)? || has_keyring()? {
            fs::write(MARKER, []).map_err(unavailable)?;
            return entry()?.set_password(key).map_err(unavailable);
        }
        // One exclusive create. No temporary copy, backup, overwrite or later chmod.
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(FILE)
            .map_err(unavailable)?;
        if let Err(e) = file.write_all(key.as_bytes()).and_then(|_| file.sync_all()) {
            remove(FILE)?;
            return Err(unavailable(e));
        }
        Ok(())
    }

    fn clear(&self) -> Result<(), StoreError> {
        remove(FILE)?;
        if Path::new(MARKER).try_exists().map_err(unavailable)? {
            match entry()?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => remove(MARKER)?,
                Err(e) => return Err(unavailable(e)),
            }
        }
        Ok(())
    }
}
