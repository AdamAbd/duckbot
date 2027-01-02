//! Web-to-Desktop Bridge daemon (Phase 1 M3). Wire contract: docs/architecture/bridge-protocol.md.
//!
//! - `relay`:    outbound WS(S) to the `DesktopRelay` DO, Ed25519 challenge, backoff, heartbeat,
//!               wake detection, closed command list.
//! - `pairing`:  Ed25519 device key in the Keychain (`device-key`), Pairing code display.
//! - `folders`:  Desktop-only folder allowlist (`No access` by default), canonical paths.
//! - `agents`:   Coding Agent install and login detection through the vendors' own status commands.
//! - `runner`:   one session per Run in its own git worktree (`worktree`), vendor adapters
//!               (`vendors`), permission forwarding, timeouts, the 5-second kill switch.
//! - `limits`:   vendor limits from official interfaces, as numbers only (`usage.snapshot`).
//! - `service`: owns the session and handles relay commands.

pub mod agents;
mod opencode;
mod rpc;
#[cfg(any(test, feature = "fake-relay"))]
pub mod fake_relay;
pub mod folders;
pub mod folder_request;
mod limits;
// Unix-only tests (shell scripts, symlinks, process groups). Windows CI runs the rest.
#[cfg(all(test, unix))]
mod integration_tests;
pub mod pairing;
pub mod platform;
pub mod protocol;
pub mod relay;
pub mod runner;
pub mod service;
#[cfg(target_os = "linux")]
mod sleep;
pub mod vendors;
pub mod worktree;

pub mod token_store;

use sha2::{Digest, Sha256};

/// The suffix for credentials and local data of one server.
pub fn server_scope(origin: &str) -> String {
    // The legacy Linux and macOS Keychain account and Pairing have no trusted origin.
    if !cfg!(any(target_os = "linux", target_os = "macos")) {
        String::new()
    } else {
        format!("{:x}", Sha256::digest(origin.as_bytes()))
    }
}
