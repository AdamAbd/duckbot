# ADR 0003: Web-to-Desktop Bridge via Cloud Relay

- **Status:** Accepted
- **Date:** 2026-12-06

The Desktop opens an outbound WebSocket connection to one Durable Object per Desktop (`DesktopRelay`). Web and mobile Surfaces send commands to local Coding Agents through that Durable Object.

Pairing uses a short-lived one-time code and an Ed25519 key pair. The Rust daemon stores the private key in the macOS Keychain through the Rust `keyring` crate because Tauri 2 has no official Keychain plugin.

Duck Bot rejects direct browser `fetch` calls from a public HTTPS origin to `http://127.0.0.1:<port>` for three reasons:

1. Chrome 142 prompts for Local Network Access on public-to-loopback requests. Chrome 145 splits local-network and loopback permissions.
2. Cross-origin responses still require CORS configuration.
3. On mobile devices, `127.0.0.1` points to the phone itself, not the laptop of the User.

`twibbot/app` already proved this relay pattern with `HostLink` DO and `twibbot connect`. In Duck Bot, the daemon lives inside the Rust layer (`src-tauri/`) of the Tauri application instead of a separate binary.
