# apps/desktop — Agent Instructions

Tauri 2 Desktop for macOS, Windows, and Linux (M8). It bundles the static SPA of `@duckbot/features` and embeds the Rust daemon (tray, launch at login, Keychain, Bridge in M3). Follow the root [AGENTS.md](../../AGENTS.md) first.

## Layout

| Path | Contents |
| --- | --- |
| `index.html`, `vite.config.ts`, `src/main.tsx`, `src/styles.css` | Static SPA entry (Vite, hash history, Tailwind v4 + `@duckbot/ui/styles.css`). Output: `dist/` |
| `src/app.tsx` | Same providers as web: Query, API client (bearer, Keychain), `PlatformProvider` from `@duckbot/data` |
| `src/router.tsx` | Router root: navigation, `FeaturesRoot`, `DesktopAlerts`, `DesktopEffects`. Mounts every `appRoutes` path from `@duckbot/features` |
| `src/desktop-effects.tsx` | OAuth deep links (`duckbot://auth/callback`, `duckbot://mcp/callback`) and tray `Pause all Runs` result toast |
| `src/platform/` | Tauri implementation of `Platform` (types from `@duckbot/data`): Keychain token store, notifications, deep links, open external, app info, launch at login, `bridge` |
| `src/auth/desktop-oauth.ts` | OAuth callback parser and `OAuthStates` (accept a callback only for a state this app opened, once, 10 minutes) |
| `src/server-picker.tsx`, `src-tauri/src/server.rs` | Linux and macOS check the server without credentials. A confirmed server takes priority over launch settings. |
| `src/config.ts` | API origin: `DUCKBOT_API_URL` (runtime) > `VITE_DUCKBOT_API_URL` (build) > default |
| `src-tauri/src/commands.rs` | Every Tauri command the WebView can call |
| `src-tauri/src/autostart.rs` | `Open at login`: the real state in the system (`on`, `off`, or `blocked`) and its settings page |
| `src-tauri/src/microphone.rs` | Speak to type: permits only the microphone in the WebView, and its settings page |
| `src-tauri/src/downloads.rs` | `save_file`: a file from the chat or an export goes to Downloads. A name is never a path, and no file is replaced |
| `src-tauri/src/notify_actions.rs` | M8 native approval notifications: `NativeNotifier` trait, `MacNotifier` (macOS, `mac-notification-sys`), `dispatch` (validates ids, maps the click to `approve`/`deny`/`open`, emits `duckbot://notification-action`), and `on_click` for a click on each other notification |
| `packages/bridge/src/platform.rs` | M8 platform seams: `PATHEXT` lookup (`.exe` then `.cmd`), home and install folders, Windows env keys, own process group, `kill_tree` (`killpg` on Unix, `taskkill /T` on Windows) |
| `src-tauri/tauri.windows.conf.json`, `src-tauri/tauri.linux.conf.json` | Per-platform bundle config (merged by Tauri): NSIS and MSI; deb, rpm, and AppImage |
| `src-tauri/src/token_store.rs` | Keychain adapter (`keyring`) and exports from `packages/bridge/src/token_store.rs` |
| `src-tauri/src/bridge/mod.rs` | Connects Tauri to the shared Bridge. It supplies the Keychain stores and handles tray events and notifications. |
| `packages/bridge/src/` | Shared Bridge daemon (wire contract: [bridge-protocol.md](../../docs/architecture/bridge-protocol.md)). `relay` outbound WS + Ed25519 challenge, `pairing` device key (Keychain account `device-key`), `folders` allowlist, `agents` detection, `runner` + `vendors` + `worktree` sessions, `limits` vendor limits as numbers only (`usage.snapshot`), `service` glue, `fake_relay` (tests and proof only, feature `fake-relay`) |
| `src/platform/types.ts` (`DesktopBridge`) | `platform.bridge`: Pairing, folders, sessions, stop all, `duckbot://bridge-status` / `duckbot://bridge-session` |
| `src/bridge-debug/` | Temporary debug panel, built only with `VITE_DUCKBOT_BRIDGE_DEBUG=1` (lazy chunk, absent from the default build) |

Desktop screens come from `@duckbot/features`: Settings > Computers (`ComputersSettings`, `PairDesktop` with `platform.bridge`, `DesktopFolders`) and Bot Panel > Computers (`BotComputer`, read-only folders).

## Rules

- Bundle the static SPA. Never load a remote URL into the WebView. Remote content must never get IPC.
- Get data only through `@duckbot/data` with bearer auth. Store the token only in the OS Keychain (service `app.duckbot.desktop`, account `session-token`). Never use cookies.
- Open the chat WebSocket with a single-use ticket (`POST /api/bots/:bot/ws-ticket`).
- Never import `@duckbot/harness`, `@duckbot/db`, or `cloudflare:*`. `scripts/dependency-rules.test.ts` enforces this.
- Allow only an explicit list of commands. A new command must go in four places: `src-tauri/build.rs`, `src-tauri/capabilities/main.json`, `generate_handler!` in `src-tauri/src/lib.rs`, and `src/platform/commands.ts`. `src/platform/commands.test.ts` checks this.
- Never put a token in a deep link, a log, or an error message.
- The macOS notification button `Approve` (M8) never decides in Rust or in the WebView. The click becomes a `NotificationAction` event; the app sends it to the server `ApprovalStore` (`answerNotificationAction` in `@duckbot/data`). A second answer gets `409` and shows "Already answered". Windows and Linux show a notification without buttons (`notify_approval` returns `false`).
- A click on a notification without buttons comes from the plugin (`on_action`, `notify_actions::on_click`). It shows the window and sends `open` with the Desk item. `DesktopAlerts` in `@duckbot/features` decides when to show an alert. `Run started` comes from Rust (`bridge/mod.rs`) and reads no setting.
- Theme (M8): `app_set_theme` sets the native window theme (`light`, `dark`, or `system`); the WebView follows `createDocumentTheme`.
- Read [bridge.md](../../docs/architecture/bridge.md) and [bridge-protocol.md](../../docs/architecture/bridge-protocol.md) before Bridge work. Never edit the protocol from here.
- Bridge: the relay can only send the 5 protocol commands. Folders are added only through the native picker in Rust (`bridge_folders_add`); the WebView never sends a path. Every `projectDir` (and its repository root) must canonicalize inside an allowed folder.
- Coding Agents: spawn only the official binaries, with `env_clear()` plus `PATH`/`HOME`/`LANG`/`TMPDIR`/`USER` and the per-Run `secretEnv`. Detect login only through the vendor status commands (`claude auth status`, `codex login status`, `agy login --status`) and never read, copy, or log vendor token files or the status output.
- Vendor limits (ADR 0009): `limits::Snapshot` must hold only fixed names, percentages, and reset times. Never forward a vendor text.
- Tests never run the real `claude`, `codex`, or `agy`: use fake scripts on a temp `PATH` (`runner::tests::FAKE_CLAUDE`, `FAKE_HANG`).

## Commands

Run from the repository root. Keep heavy Rust builds one at a time (8 GB machines).

| Task | Command |
| --- | --- |
| SPA dev server in a browser (memory token store, port 1420) | `vp run desktop#dev` |
| Desktop app in dev (WebView on port 1420, API `http://localhost:3000`) | `vp run desktop#app:dev` |
| SPA build only | `vp run desktop#build` |
| Release `.app` with local signing when configured | `vp run desktop#app:build` |
| Windows installers (on Windows only) | `vp run desktop#app:build:windows` |
| Linux packages (on Linux only) | `vp run desktop#app:build:linux` |
| Rust check and tests for Desktop and Bridge | `vp run desktop#rust:check`, `vp run desktop#rust:test` |
| Real Keychain test (test service only) | `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml -- --ignored` |
| JS tests and checks | `vp test apps/desktop`, `vp check apps/desktop` |
| Fake relay for a manual Bridge proof (port 8787) | `cargo run --manifest-path apps/desktop/src-tauri/Cargo.toml --example fake_relay --features fake-relay -- 8787` |

The `.app` is at `apps/desktop/src-tauri/target/release/bundle/macos/Duck Bot.app`. Run it against a local server with `DUCKBOT_API_URL=http://127.0.0.1:3000 "…/Duck Bot.app/Contents/MacOS/duckbot-desktop"`.

Build flags (test only, never in the default build): `VITE_DUCKBOT_AUTH_PROVIDERS=github` shows the GitHub button; `VITE_DUCKBOT_FAKE_OAUTH=1` sends social sign-in to the dev server's fake OAuth provider (`DESKTOP_FAKE_OAUTH_URL`).

Real relay proof: run a dev server with fakes (`apps/web/e2e/servers.ts` `startServers`, own port), launch with `DUCKBOT_API_URL=http://localhost:<port> DUCKBOT_BRIDGE_AGENT_PATH=packages/harness/src/testing/fake-cli`, sign in, Settings > Computers > `Pair a Desktop` > `Pair`, then `Add folder` (temp git repo only). `Use a code` on the same screen shows the 8-character fallback code to enter on web (`?settings=computers&pair=desktop`).

- A succeeded Run commits work the agent left uncommitted (`Duck Bot Run <runId>`, user git identity, else `Duck Bot`) on its `duckbot/run_*` branch; the worktree is removed only when clean.
- Keychain commands are `async` (off the main thread). Each unsigned rebuild gets a new signature, so macOS asks again for the old Keychain items: delete the app's own items (`security delete-generic-password -s app.duckbot.desktop -a session-token|device-key`) before launching a new local build. Never read them with `security -w` (it prompts too).

Bridge proof with the fake relay: start the fake relay, build with `VITE_DUCKBOT_BRIDGE_DEBUG=1`, launch with `DUCKBOT_API_URL=http://127.0.0.1:8787 DUCKBOT_BRIDGE_AGENT_PATH=<folder with fake claude/codex/agy>`, pair with the code (`curl -d '{"code":"…"}' 127.0.0.1:8787/fake/confirm`), add a temp git repo with the picker, then `POST /fake/command {"name":"session.start","payload":{…}}`. `DUCKBOT_BRIDGE_AGENT_PATH` folders are searched before `PATH`.

Windows and Linux builds run in CI (`.github/workflows/desktop.yml`: pushes to `main` and pull requests that touch Desktop or `packages/`, or a manual run). Signing and owner steps: [desktop-builds.md](../../docs/architecture/desktop-builds.md).

## Server Contract

- The server must trust the Desktop origin `tauri://localhost` (and `http://localhost:1420` for `app:dev`) in Better Auth `trustedOrigins`.
- The server must trust `duckbot://` as an OAuth callback target and provide `/api/auth/desktop/start` and `/api/auth/desktop/exchange` (see `src/auth/desktop-oauth.ts`).
- Bridge routes (protocol §3, §9): `POST /api/desktops` (bearer), `POST /api/desktops/pairing`, `GET /api/desktops/pairing/:id`, `DELETE /api/desktops/:id`, WebSocket `GET /api/desktops/:id/relay`. Kill switch: `POST /api/runs/pause-all` (bearer).
