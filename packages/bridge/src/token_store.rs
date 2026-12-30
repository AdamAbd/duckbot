//! Storage interface for the device key and bearer token.

use std::sync::Mutex;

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

/// In-memory store for tests (and a seam for fault injection).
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
}
