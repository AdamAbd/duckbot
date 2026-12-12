//! Ed25519 device key and Pairing state.
//!
//! - The key pair is generated on first Pairing. The 32-byte private seed is stored in the
//!   Keychain with `keyring` (service `app.duckbot.desktop`, account `device-key`), base64.
//!   It is never logged, never sent, and never shown. Only the public key leaves the machine.
//! - Unpair deletes the Keychain item, so the next Pairing makes a new key.

use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine;
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use zeroize_shim::Zeroizing;

use crate::token_store::{StoreError, TokenStore, KEYCHAIN_SERVICE};

/// Keychain account for the device private key (same service as the session token).
pub const DEVICE_KEY_ACCOUNT: &str = "device-key";

/// Minimal zeroize-on-drop wrapper for the seed (avoids an extra dependency).
mod zeroize_shim {
    pub struct Zeroizing(pub [u8; 32]);
    impl Drop for Zeroizing {
        fn drop(&mut self) {
            for b in self.0.iter_mut() {
                // Volatile write so the compiler cannot drop the wipe.
                unsafe { std::ptr::write_volatile(b, 0) };
            }
        }
    }
}

pub struct DeviceKey {
    signing: SigningKey,
}

impl std::fmt::Debug for DeviceKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "DeviceKey({})", self.public_key_b64url())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KeyError {
    Store(String),
    Corrupt,
    Random,
}

impl std::fmt::Display for KeyError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            KeyError::Store(m) => write!(f, "device key storage: {m}"),
            KeyError::Corrupt => write!(f, "device key is corrupt"),
            KeyError::Random => write!(f, "no system randomness"),
        }
    }
}

impl From<StoreError> for KeyError {
    fn from(e: StoreError) -> Self {
        KeyError::Store(e.to_string())
    }
}

impl DeviceKey {
    pub fn generate() -> Result<Self, KeyError> {
        let mut seed = Zeroizing([0u8; 32]);
        getrandom::fill(&mut seed.0).map_err(|_| KeyError::Random)?;
        Ok(Self { signing: SigningKey::from_bytes(&seed.0) })
    }

    pub fn from_seed(seed: &[u8; 32]) -> Self {
        Self { signing: SigningKey::from_bytes(seed) }
    }

    fn seed_b64(&self) -> String {
        let seed = Zeroizing(self.signing.to_bytes());
        STANDARD.encode(seed.0)
    }

    fn from_seed_b64(encoded: &str) -> Result<Self, KeyError> {
        let bytes = STANDARD.decode(encoded.trim()).map_err(|_| KeyError::Corrupt)?;
        let seed: [u8; 32] = bytes.as_slice().try_into().map_err(|_| KeyError::Corrupt)?;
        let seed = Zeroizing(seed);
        Ok(Self::from_seed(&seed.0))
    }

    pub fn public_key_bytes(&self) -> [u8; 32] {
        self.signing.verifying_key().to_bytes()
    }

    /// Public key, base64url without padding (the wire form).
    pub fn public_key_b64url(&self) -> String {
        URL_SAFE_NO_PAD.encode(self.public_key_bytes())
    }

    /// Sign arbitrary bytes. Returns the 64-byte signature, base64url without padding.
    pub fn sign_b64url(&self, message: &[u8]) -> String {
        URL_SAFE_NO_PAD.encode(self.signing.sign(message).to_bytes())
    }
}

/// Verify a base64url signature against a base64url public key (used by tests and the fake relay).
pub fn verify_b64url(public_key: &str, message: &[u8], signature: &str) -> bool {
    let Ok(pk) = URL_SAFE_NO_PAD.decode(public_key) else { return false };
    let Ok(sig) = URL_SAFE_NO_PAD.decode(signature) else { return false };
    let (Ok(pk), Ok(sig)) = (<[u8; 32]>::try_from(pk.as_slice()), <[u8; 64]>::try_from(sig.as_slice())) else {
        return false;
    };
    let Ok(vk) = VerifyingKey::from_bytes(&pk) else { return false };
    vk.verify(message, &Signature::from_bytes(&sig)).is_ok()
}

/// Loads, creates and wipes the device key in a `TokenStore` (Keychain in the app).
pub struct DeviceKeyStore {
    store: Box<dyn TokenStore>,
}

impl DeviceKeyStore {
    pub fn new(store: Box<dyn TokenStore>) -> Self {
        Self { store }
    }

    pub fn keychain() -> Self {
        Self::new(Box::new(crate::token_store::KeyringTokenStore::new(KEYCHAIN_SERVICE, DEVICE_KEY_ACCOUNT)))
    }

    pub fn load(&self) -> Result<Option<DeviceKey>, KeyError> {
        match self.store.get()? {
            Some(encoded) => DeviceKey::from_seed_b64(&encoded).map(Some),
            None => Ok(None),
        }
    }

    pub fn load_or_create(&self) -> Result<DeviceKey, KeyError> {
        if let Some(key) = self.load()? {
            return Ok(key);
        }
        let key = DeviceKey::generate()?;
        self.store.set(&key.seed_b64())?;
        Ok(key)
    }

    pub fn wipe(&self) -> Result<(), KeyError> {
        self.store.clear().map_err(Into::into)
    }
}

/// Format a server-issued Pairing code for display (`ABCD-EFGH`). Unknown shapes pass through.
pub fn display_code(code: &str) -> String {
    let clean: String = code.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
    if clean.len() == 8 {
        format!("{}-{}", &clean[..4], &clean[4..])
    } else {
        code.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::token_store::MemoryTokenStore;

    #[test]
    fn signatures_verify_and_tamper_fails() {
        let key = DeviceKey::generate().unwrap();
        let sig = key.sign_b64url(b"nonce-123");
        assert!(verify_b64url(&key.public_key_b64url(), b"nonce-123", &sig));
        assert!(!verify_b64url(&key.public_key_b64url(), b"nonce-124", &sig));
        let other = DeviceKey::generate().unwrap();
        assert!(!verify_b64url(&other.public_key_b64url(), b"nonce-123", &sig));
        assert!(!verify_b64url("not base64!", b"x", &sig));
    }

    #[test]
    fn rfc8032_test_vector_1() {
        // RFC 8032 §7.1 TEST 1 (empty message).
        let seed: [u8; 32] = hex("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60").try_into().unwrap();
        let key = DeviceKey::from_seed(&seed);
        assert_eq!(key.public_key_bytes().to_vec(), hex("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"));
        let sig = URL_SAFE_NO_PAD.decode(key.sign_b64url(b"")).unwrap();
        assert_eq!(
            sig,
            hex("e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b")
        );
    }

    #[test]
    fn store_creates_once_and_wipe_forgets() {
        let store = DeviceKeyStore::new(Box::new(MemoryTokenStore::default()));
        assert!(store.load().unwrap().is_none());
        let a = store.load_or_create().unwrap();
        let b = store.load_or_create().unwrap();
        assert_eq!(a.public_key_b64url(), b.public_key_b64url());
        store.wipe().unwrap();
        assert!(store.load().unwrap().is_none());
        let c = store.load_or_create().unwrap();
        assert_ne!(a.public_key_b64url(), c.public_key_b64url());
    }

    #[test]
    fn debug_never_shows_the_seed() {
        let key = DeviceKey::from_seed(&[7u8; 32]);
        let seed = STANDARD.encode([7u8; 32]);
        assert!(!format!("{key:?}").contains(&seed));
    }

    #[test]
    fn code_display() {
        assert_eq!(display_code("abcd2345"), "abcd-2345");
        assert_eq!(display_code("ABCD-2345"), "ABCD-2345");
        assert_eq!(display_code("short"), "short");
    }

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }
}
