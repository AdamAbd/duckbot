# Desktop Builds (macOS, Windows, Linux)

Status: M8. This page tells how Duck Bot Desktop builds on each OS, what the code does differently per OS, and what the owner must do to ship signed builds.

## Server selection on Linux and macOS

The User can choose `Use your own server` on the sign-in page.
Desktop checks `/api/health` without credentials or redirects.
Desktop permits HTTPS and local HTTP on the loopback interface.
The User must verify the full address before Desktop changes the server.

The official server is `https://duckbot.adamabd.id`.
On macOS, Desktop saves the origin in `~/Library/Application Support/app.duckbot.desktop/server`.
On Linux, Desktop saves the confirmed origin in `$XDG_CONFIG_HOME/app.duckbot.desktop/server`.
The default Linux configuration directory is `~/.config`.
The saved origin takes priority over `DUCKBOT_API_URL` and the build setting.

Desktop removes the current Pairing, session token and WebView data on a switch.
A restart closes connections and clears pending sign-in requests.
The WebView and Bridge use the same origin.
Each server has separate Keychain entries and a separate folder list.
Earlier Linux and macOS builds did not record the origin of the token or Pairing.
After an upgrade, the User must sign in and pair again.
Desktop does not reconnect the old Pairing.
The old server can still show an offline Desktop.
To remove that entry, open `Settings` → `Computers` on the old server and select `Remove`.

## Build Matrix

`.github/workflows/desktop.yml` runs on pushes to `main` and on pull requests that touch `apps/desktop/`, `packages/`, or the workflow. It also runs by hand (`workflow_dispatch`).

| Runner | Command | Output (`apps/desktop/src-tauri/target/release/bundle/`) |
| --- | --- | --- |
| `macos-latest` | `vp run desktop#app:build` | `macos/Duck Bot.app` (ad-hoc signed) |
| `windows-latest` | `vp run desktop#app:build:windows` | `nsis/*.exe`, `msi/*.msi` |
| `ubuntu-22.04` | `vp run desktop#app:build:linux` | `deb/*.deb`, `rpm/*.rpm`, `appimage/*.AppImage` |

Each job runs `vp run desktop#rust:test` first. This command tests both the shared Bridge crate and Desktop. Tests that need Unix shell scripts, symlinks, or process groups are `#[cfg(all(test, unix))]` and do not run on Windows. Bundles are uploaded as workflow artifacts. The workflow never publishes a release.

Tauri merges `tauri.windows.conf.json` and `tauri.linux.conf.json` into `tauri.conf.json` on that OS:

- Windows: NSIS (per-user install, no admin) and MSI, SHA-256 digest, timestamp server, WebView2 download bootstrapper.
- Linux: deb and rpm (WebKitGTK 4.1, GTK 3, AppIndicator), AppImage.

## Local macOS signing

Use the same code signing identity for each local build. This lets Keychain recognize Duck Bot after an update.

1. Keep the certificate and its private key in the login Keychain.
2. Put the certificate SHA-1 fingerprint in `apps/desktop/signing-identity.local`. Use 40 hexadecimal characters without spaces.
3. Run `vp run desktop#app:build` or `vp run desktop#app:build:debug`.
4. Check the signature with `codesign -d -r- "apps/desktop/src-tauri/target/release/bundle/macos/Duck Bot.app"`.

Git ignores the local file. Never store the private key in the repository.
The first launch can request Keychain access for each existing item.
CI and builds with `APPLE_SIGNING_IDENTITY` skip the local file. Without the file, Tauri uses its configured signing settings.
The local certificate does not provide Apple notarization. This setting does not apply to `tauri dev`.

## Per-OS Behaviour

| Area | macOS | Windows | Linux |
| --- | --- | --- | --- |
| Token store (`keyring`) | Keychain | Credential Manager | Secret Service (GNOME Keyring or KWallet over D-Bus) |
| Deep link `duckbot://` | `Info.plist` (bundle) | Registry, also `register_all()` at start (dev) | `.desktop` file, also `register_all()` at start |
| Approval notification | Native Approve/Deny buttons (`notify_actions.rs`, `mac-notification-sys`) | Plain notification, no buttons | Plain notification, no buttons |
| Coding Agent lookup | `PATH`, then user folders (`~/.local/bin`, `~/.claude/local`, `~/.npm-global/bin`, `~/.bun/bin`, `~/.volta/bin`, ...) and `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin` | `PATH` with `PATHEXT`: `.exe` first, then `.cmd` (npm wrappers), then the rest; then `%APPDATA%\npm`, `%LOCALAPPDATA%\Programs`, `%LOCALAPPDATA%\Volta\bin`, `~\.local\bin`, `~\.bun\bin` | Same as macOS |
| Agent environment | `PATH`, `HOME`, `LANG`, `TMPDIR`, `USER` | Also `SYSTEMROOT`, `SYSTEMDRIVE`, `WINDIR`, `COMSPEC`, `PATHEXT`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `PROGRAMDATA`, `PROGRAMFILES`, `TEMP`, `TMP`, `USERNAME` (no secrets) | Same as macOS |
| Stop a Run | `killpg` on the Run's own process group | `taskkill /T` (then `/F`) on the process tree; the child starts in a new process group | `killpg` |
| Microphone | `Info.plist` has the usage text, and `Entitlements.plist` has `audio-input`. macOS asks the User | `on_permission_request` permits it. Windows privacy settings can block it | `on_permission_request` permits it. Recording needs the GStreamer plugins `good` and `bad`: deb and rpm recommend them |
| `Read aloud` (MP3) | System codec | System codec | Needs the GStreamer plugins `good`, which deb and rpm recommend |

The Windows `.cmd` choice and `PATH` order are unit-tested on macOS through `bridge::platform::executable_candidates` (pure function). A real Windows spawn of a `.cmd` wrapper is proven only when the Windows CI job runs the app; it is not proven on this Mac.

## Owner Steps

Do these only when you want signed builds. Without them, CI makes unsigned test builds.

1. Windows code signing: buy an OV or EV code signing certificate. Export it as `.pfx`. In the GitHub repository secrets, add `WINDOWS_CERTIFICATE` (base64 of the `.pfx`) and `WINDOWS_CERTIFICATE_PASSWORD`. The workflow imports it and passes its thumbprint to Tauri. An EV certificate on a hardware token or a cloud HSM needs a custom `signCommand` instead (see the Tauri Windows signing guide).
2. Linux AppImage signing (optional): add `APPIMAGE_SIGN_KEY` (GPG key id) and `APPIMAGE_SIGN_PASSPHRASE`. deb and rpm stay unsigned; sign them in your package repository if you host one.
3. macOS notarization is not part of M8. The macOS job makes the same ad-hoc signed `.app` as before.
4. Test on real machines before you share a build: sign in (deep link back to the app), pair the Bridge, start a Run with a Coding Agent installed through npm (Windows: the `.cmd` wrapper), stop it, and switch Theme in Settings > General. Then turn on `Open at login`, restart the computer and log in: the Desktop shows `Online now` without an action. Turn it off, restart, and make sure that the app does not start.

## Not Verified Yet

- No Windows or Linux build has run from this repository yet. The configs were checked against the Tauri 2.13 config schema only.
- The microphone was not tested in a built app on any system. On Debian 13, WebKitGTK 2.54 recorded WebM with Opus from its mock microphone in a small test page. Without `gstreamer1.0-plugins-bad`, `MediaRecorder.start()` failed, and Duck Bot then shows that it cannot record.
- `Read aloud` was not tested in a built app on any system. On Debian 13, WebKitGTK 2.54 with only the GStreamer plugins `base` and `good` played an MP3 `blob:` in a small test page. The page had `media-src 'self' blob:`, and the audio came 6 seconds after the user gesture. Without a gesture, `play()` failed with `NotAllowedError`, and the player then waits with `Play`.
- The AppImage does not contain the GStreamer plugins, so recording and `Read aloud` there are not expected to work.
- Linux Secret Service needs a running keyring daemon. On a desktop without one, sign-in cannot store the token.
- Notification buttons on Windows (Toast actions) and Linux (`notify-send` actions) are not built.
