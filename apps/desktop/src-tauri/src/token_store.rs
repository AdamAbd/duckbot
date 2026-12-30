//! Bearer token storage. Production uses the OS Keychain through the `keyring` crate; tests
//! use `MemoryTokenStore`. Errors never contain the token value.

pub use duckbot_bridge::token_store::*;

/// Keychain service name (one generic-password item, owned by this app only).
pub const KEYCHAIN_SERVICE: &str = "app.duckbot.desktop";
/// Keychain account name for the Better Auth bearer session token.
pub const KEYCHAIN_ACCOUNT: &str = "session-token";

/// OS Keychain store (macOS Keychain, Windows Credential Manager, Linux Secret Service).
pub struct KeyringTokenStore {
    service: String,
    account: String,
}

impl KeyringTokenStore {
    pub fn new(service: impl Into<String>, account: impl Into<String>) -> Self {
        Self { service: service.into(), account: account.into() }
    }

    pub fn app_default() -> Self {
        Self::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT)
    }

    fn entry(&self) -> Result<keyring::Entry, StoreError> {
        keyring::Entry::new(&self.service, &self.account).map_err(backend)
    }
}

/// Map a keyring error to a message without any secret material.
fn backend(err: keyring::Error) -> StoreError {
    StoreError::Backend(match err {
        keyring::Error::NoEntry => "no entry".into(),
        keyring::Error::NoStorageAccess(_) => "no storage access".into(),
        keyring::Error::PlatformFailure(_) => "platform failure".into(),
        _ => "unexpected error".into(),
    })
}

impl TokenStore for KeyringTokenStore {
    fn get(&self) -> Result<Option<String>, StoreError> {
        match self.entry()?.get_password() {
            Ok(token) => Ok(Some(token)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(backend(err)),
        }
    }

    fn set(&self, token: &str) -> Result<(), StoreError> {
        validate_token(token)?;
        self.entry()?.set_password(token).map_err(backend)
    }

    fn clear(&self) -> Result<(), StoreError> {
        match self.entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(backend(err)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Real Keychain round trip on a separate test service. Run by hand:
    /// `cargo test -- --ignored keychain_round_trip`.
    #[test]
    #[ignore = "touches the OS Keychain"]
    fn keychain_round_trip() {
        let store = KeyringTokenStore::new("app.duckbot.desktop.test", "session-token");
        store.clear().unwrap();
        assert_eq!(store.get().unwrap(), None);
        store.set("test-token-123").unwrap();
        assert_eq!(store.get().unwrap().as_deref(), Some("test-token-123"));
        store.clear().unwrap();
        assert_eq!(store.get().unwrap(), None);
    }
}
