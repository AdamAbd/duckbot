//! Bearer token storage. Production uses the OS Keychain through the `keyring` crate; tests
//! use `MemoryTokenStore`. Errors never contain the token value.

use std::sync::Mutex;

/// Keychain service name (one generic-password item, owned by this app only).
pub const KEYCHAIN_SERVICE: &str = "app.duckbot.desktop";
/// Keychain account name for the Better Auth bearer session token.
pub const KEYCHAIN_ACCOUNT: &str = "session-token";
/// Better Auth tokens are short; refuse anything that cannot be one.
pub const MAX_TOKEN_LEN: usize = 4096;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StoreError {
    InvalidToken,
    Backend(String),
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            StoreError::InvalidToken => write!(f, "invalid token"),
            StoreError::Backend(msg) => write!(f, "keychain error: {msg}"),
        }
    }
}

impl std::error::Error for StoreError {}

pub trait TokenStore: Send + Sync {
    fn get(&self) -> Result<Option<String>, StoreError>;
    fn set(&self, token: &str) -> Result<(), StoreError>;
    fn clear(&self) -> Result<(), StoreError>;
}

/// A token must be non-empty, at most `MAX_TOKEN_LEN`, and printable ASCII without spaces.
pub fn validate_token(token: &str) -> Result<(), StoreError> {
    let ok = !token.is_empty() && token.len() <= MAX_TOKEN_LEN && token.bytes().all(|b| b.is_ascii_graphic());
    if ok {
        Ok(())
    } else {
        Err(StoreError::InvalidToken)
    }
}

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

/// In-memory store for tests (and a seam for fault injection).
#[cfg_attr(not(test), allow(dead_code))]
#[derive(Default)]
pub struct MemoryTokenStore {
    token: Mutex<Option<String>>,
}

impl TokenStore for MemoryTokenStore {
    fn get(&self) -> Result<Option<String>, StoreError> {
        Ok(self.token.lock().map_err(|_| StoreError::Backend("poisoned".into()))?.clone())
    }

    fn set(&self, token: &str) -> Result<(), StoreError> {
        validate_token(token)?;
        *self.token.lock().map_err(|_| StoreError::Backend("poisoned".into()))? = Some(token.to_owned());
        Ok(())
    }

    fn clear(&self) -> Result<(), StoreError> {
        *self.token.lock().map_err(|_| StoreError::Backend("poisoned".into()))? = None;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memory_store_round_trip() {
        let store = MemoryTokenStore::default();
        assert_eq!(store.get().unwrap(), None);
        store.set("abc.DEF_123-xyz").unwrap();
        assert_eq!(store.get().unwrap().as_deref(), Some("abc.DEF_123-xyz"));
        store.clear().unwrap();
        assert_eq!(store.get().unwrap(), None);
        // Clearing twice is fine (sign-out after sign-out).
        store.clear().unwrap();
    }

    #[test]
    fn rejects_invalid_tokens() {
        let store = MemoryTokenStore::default();
        for bad in ["", "has space", "line\nbreak", "tab\t", "ünïcode"] {
            assert_eq!(store.set(bad), Err(StoreError::InvalidToken), "{bad:?}");
        }
        assert_eq!(store.set(&"a".repeat(MAX_TOKEN_LEN + 1)), Err(StoreError::InvalidToken));
        assert!(store.set(&"a".repeat(MAX_TOKEN_LEN)).is_ok());
    }

    #[test]
    fn errors_never_contain_the_token() {
        let err = validate_token("secret value").unwrap_err();
        assert!(!err.to_string().contains("secret"));
    }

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
