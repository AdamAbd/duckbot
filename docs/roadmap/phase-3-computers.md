# Phase 3 proposal — View and control

[Development Plan board 09](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2291-459353) · Code check 22 December 2026 · Research 16 December 2026

This proposal adds M13 to M18. The User can view and control a Computer or a paired Desktop from a Surface.
It changes no accepted architecture decision. The [deployment plan](phase-3.md) covers M9 to M12.
The first trial can use the current Cloudflare installation. It needs no second hosting provider.

**Status:** Proposal. The owner approved the screens on 24 December 2026. The decisions OD-9.1 to OD-9.5 stay open. The work has not started.

## Design

The screens are in lanes 16.01 to 16.08 of the [View and control flowchart](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-936918). The components are in the library section `See and control`.

| Subject | Design | Milestone |
|---|---|---|
| First view | View only. The main button is `Take control` | M13, M15 |
| Control | A dialog says that the Bot pauses. The status shows `You have control`, and `Give back` ends it | M15 |
| Quiet control | After 2 minutes without input, `Still there?` shows for 30 seconds. Then the view returns to View only | M15 |
| Second device | `You have control on iPhone` and `Use it here`. One device controls at a time | M13 |
| Lost connection | The last picture stays, and the status says that it is old | M13 |
| Output | A Coding Run shows its output, not a screen | M14 |
| No screen | A small Computer offers `See output` | M14 |
| Private sign-in | The Bot and the recording see nothing. See [M29](./phase-3-expansion.md#m29-cloud-browser) | M29 |
| Remote access | `Off`, `Ask every time`, or `Trusted devices`, in the details of the Desktop | M16 |
| New device | Both devices show the same 4-digit code. The User confirms on the Desktop | M16 |
| On the Desktop | A panel always shows the connected device, with `View only` and `Stop sharing` | M16 |
| Sleep | `Wake and connect`, `Waking…`, then `No answer from MacBook Pro` with `Try again` | M17 |
| Lock | `Connect securely` opens the login of the system. Duck Bot never gets the password | M18 |

On a phone, the view uses landscape. The buttons stay at the bottom.
A 4-digit code is short. M16 must limit the attempts, or use a longer code after a security review.

## Proposed choices

| Subject | Proposal | Reason |
|---|---|---|
| Order | Deliver Computers first (M13 to M15). Deliver Desktops second (M16 to M18). | Computers need no Bridge change. |
| Instabox | Keep the direct client. Add the screen and the terminal as separate streams. | The ComputeSDK adapter has no equivalent screen or terminal method. |
| First access | Start each session in View only. Control needs a new grant. | A view error cannot send input. |
| Desktop access | Set remote access to Off after Pairing. Offer Trusted devices for repeat access. | Pairing gives trust for Runs. It gives no screen access. |
| Bridge | Add protocol version 2 (protocol v2) in M16. | M16 is the first milestone that needs new Bridge commands. |
| Local defense | Stop capture and input on the Desktop. Do not wait for the cloud. | A network failure must not extend access. |

## Open decisions

The owner must select one option before the listed milestone starts.

| ID | Open decision | Options | Needed before |
|---|---|---|---|
| OD-9.1 | Does M14 include a terminal on a paired Desktop? | A: Computer only. This document uses this scope. B: Add the Desktop. Protocol v2 then moves to M14. | M14 |
| OD-9.2 | Which path carries Desktop video and input? | A: WebRTC with a relay that uses Traversal Using Relays around NAT (TURN). The User operates the relay. B: WebRTC without a relay. Some networks then block access. C: Binary frames through `DesktopRelay`. This option needs an encryption design and a cost test. | M16 screen access |
| OD-9.3 | How does the Bridge survive a capture failure? | A: Run capture in a separate process. B: Change release builds to unwind after a panic. | M16 screen access |
| OD-9.4 | How fast must a Desktop session end after Bridge loss? | A: Keep the current limit of 90 seconds. B: Add a session heartbeat with a shorter limit, for example 15 seconds. | M16 screen access |
| OD-9.5 | Which login path does M18 use? | A: Open the system login client outside Duck Bot. Duck Bot then cannot enforce View only. B: Carry the login through Duck Bot after an architecture review. C: Defer M18. | M18 |

## Milestones

The [audit](../analysis/phase-1-2-audit.md#entry-gate) defines the Entry Gate (EG) items.
All Entry Gate items must close before a Phase 3 release. Each milestone below lists the items that block its work.

## Current limits

These facts come from `main` at commit `9a850a7`.

| Area | Current behavior | Effect on this plan |
|---|---|---|
| Bridge commands | [Protocol version 1](../architecture/bridge-protocol.md) has five commands in a closed list. A new command name needs version 2. | M16 adds protocol v2. |
| Bridge frames | Frames are JSON text of at most 256 KiB. The protocol permits no binary frames. No terminal channel exists. | Video cannot use the current Bridge. |
| Bridge privacy | The cloud can read Bridge payloads. The Bridge has no end-to-end encryption. | M16 needs a separate encrypted channel for video and input. |
| Bridge loss | The daemon waits 90 seconds for a `pong` before it reconnects. | OD-9.4 sets the limit for a remote session. |
| Run output | The [executor](../../packages/harness/src/computer/computer-executor.ts) reads the Instabox log about once each second. A Computer Run takes no input. | A terminal needs a different stream. |
| Output history | Duck Bot keeps the last 2,000 output rows of each Run. Web and Desktop show output with or without a Coding Agent. | The M14 output view marks gaps. |
| Sleep state | The daemon sends `online` after wake. It never sends `asleep`. The relay shows `asleep` for 10 minutes at most after the connection closes. | M17 adds the `asleep` event. Protocol version 1 already accepts it. A long sleep needs a new display rule. |
| Platform name | Windows and Linux Desktops register as `macos`. | M13 sends the correct name and repairs saved records. |
| Launch at login | `Open at login` is in Settings → General ([M23](./phase-3-ui.md)). | Nothing more in M16. |
| Removal on the web | Commit `62bc666` repaired EG-08. A removal now deletes the folder list. | Removal must also clear device trust. |
| Stop | Commit `62bc666` repaired EG-09, so Stop also works during startup. `Stop all` and `Pause all Runs` stop Runs only. | Control needs a confirmed stop. M16 adds remote sessions to both actions. |
| Daemon failure | Release builds use `panic = "abort"`. A daemon panic ends the Desktop app. | OD-9.3 isolates capture code. |

## M13 — Identify capabilities and authorize access

**Result:** Settings → Computers shows **Open** only for functions that the target supports.

**Depends on:** Phase 2. No Entry Gate item blocks this work.

**Scope**

- Define screen view, screen input, terminal and Run output as separate capabilities in `packages/domain`.
- Add **Open** in Settings → Computers and in the Bot Panel.
- Show the target name, connection state, access mode, time left and **Disconnect** above the content.
- Check in `apps/web` that the User owns the target. Do this check before the relay selection.
- Issue a single-use grant for one User, Surface, target and mode. Check Policy and ownership again on connection.
- Permit one controller for each target. Show the active Surface to a second controller.
- Check all Bots on the target before control. Wait for conflicting Runs or confirm a safe stop.
- Block new conflicting Runs during control. User control is never an Approval for a Bot.
- Send the correct platform name from Windows and Linux. Update the saved name on the next connection.
- Send Desktop capabilities as optional fields. Protocol version 1 permits this change.

**Exit criteria**

- [ ] A different User, an expired grant, a used grant or a changed mode opens no stream.
- [ ] A grant expires after 30 seconds. A session ends after 15 minutes. A fake clock tests both limits.
- [ ] The server rejects a second controller for the same target.
- [ ] Disconnect releases the controller within 5 seconds.
- [ ] A reconnection starts in View only and replays no input.
- [ ] After 2 minutes without input and a 30-second notice, control returns to View only. A fake clock tests both limits.
- [ ] A Windows, a Linux and a macOS Desktop each show the correct platform.

## M14 — Deliver headless access first

**Result:** The User reads live Run output and opens a separate terminal on a Computer.

**Depends on:** M13, EG-03, EG-08, EG-09 and OD-9.1.
The output view includes Desktop Runs. Their folder access, shell Approvals and Stop must be correct first.

**Scope**

- Show Run output for all Runs, with exit status, last update time and gaps. Show only redacted output.
- Test the Instabox terminal endpoint with a separate pseudoterminal (PTY).
- Build one authenticated stream gateway. Keep the BYOK Key in Vault and on the server.
- Show the system account and the access scope before the shell opens.
- Disable the terminal if the account cannot enforce the scope. A shell can read files outside a Bot folder.
- Keep the terminal separate from Coding Agent sessions. Never attach to a vendor login.
- Use xterm.js on web. Disable automatic links, clipboard access and file transfer.
- Set a limit for each queue. Pause the producer or close the stream with a visible error at the limit.

**Exit criteria**

- [ ] The shell process ends within 5 seconds after Disconnect.
- [ ] Duck Bot shows an unknown exit state if Instabox cannot confirm the end of the shell.
- [ ] Unicode, resize, `Ctrl+C`, a slow reader and dropped frames pass with a fake endpoint.
- [ ] After a reconnection, Run output has no repeated line. The view marks each gap.
- [ ] A target with command execution only never shows a writable prompt.
- [ ] Logs, chat and Memory contain no terminal bytes.

## M15 — Add the Instabox screen

**Result:** The User views the screen of a Computer and takes control when necessary.

**Depends on:** M13 and the stream gateway from M14.

**Scope**

- Check the desktop status first. Ask before an installation, start or resume that changes the Computer or adds charges.
- Test a private Virtual Network Computing (VNC) connection through the gateway.
- Use noVNC only after the gateway passes the Remote Framebuffer (RFB) protocol test.
- Enforce View only on the server. Use a read-only stream or send decoded frames through a one-way channel.
- Disable viewing if neither method works. A client setting cannot enforce access.
- Close the View only connection before a control connection opens.
- Close both sides on timeout, pause, sign-out or revocation. Keep the Computer running.
- Never use an Instabox share link as a grant.

**Exit criteria**

- [ ] The server drops keyboard, pointer and clipboard input during View only.
- [ ] Two viewers connect. The end of one session does not change the other session.
- [ ] Revocation closes the stream within 5 seconds on a healthy connection.
- [ ] A missing desktop, a rejected key and a pause during control each show a clear recovery action.
- [ ] The delay targets in [Release checks](#release-checks) pass.

## M16 — Connect to a personal Desktop

**Result:** The User opens an unlocked Desktop from a trusted phone or laptop without another local prompt.
The operating system can still require a local prompt.

**Depends on:** M13, EG-03, EG-08 and EG-09. Screen access also needs OD-9.2, OD-9.3 and OD-9.4.

### Protocol v2

**Owner decision of 2 January 2027.** Release protocol v2 before the owner decides OD-9.2, OD-9.3 and OD-9.4.
The first release excludes screen control and device trust.
The deadlines for these three decisions apply to screen access only.

The full M16 plan includes these steps.

- Add commands to start a view, change to control, end a session and revoke a trusted device.
- Add the wake command for M17 to the same version. This prevents a version 3 for M17.
- Add the folder request and folder removal commands for M39, and the install, update and sign-in commands for M40 ([phase-3-cli.md](./phase-3-cli.md)). Keep them off until these milestones start.
- Add connection setup messages for the media path from OD-9.2. Keep video out of `BotAgent`.
- Add the session heartbeat if OD-9.4 selects option B.
- Accept versions 1 and 2 in the relay. A version 1 Desktop keeps its Runs and shows no remote access.
- Update the protocol document, the Zod schemas, the Rust types and the interoperability test together.
- Write an architecture decision record (ADR) for the media path before the implementation.

### Access modes

| Mode | Local setup | Each connection |
|---|---|---|
| Off | Default after Pairing. | Reject viewing and input. Keep Bot permissions unchanged. |
| Ask every time | Enable local requests. | Approve the display locally. Approve input separately. |
| Trusted devices | Approve each device once. Select a display and permit viewing or control. | Verify the User on the device. Issue a new grant within the approved scope. |

1. Open Settings → Computers on the Desktop. Select **Trusted devices**.
2. Grant the system permissions. Duck Bot shows separate results for screen capture and input.
3. Compare the device name and the code on both devices. Confirm locally.
4. On the phone, select the Desktop and **Connect**. Verify identity with a device credential such as Face ID.
5. Select **Take control** if the task needs input.

Bind the public key of the device to one User and one Desktop. The private key must stay on the device.
Use a new challenge for each connection. A signed-in browser alone cannot establish trust.
Require local approval to add a device, expand access or select a different display.
Show **Needs local approval** if the system requires a prompt. Never approve it automatically.
Add `Open at login` to Settings → General in the Desktop app. Remote access after a restart needs an active daemon.

### Platforms

| Platform | Capture and input | Conditions for Trusted devices |
|---|---|---|
| macOS | [ScreenCaptureKit](https://developer.apple.com/documentation/screencapturekit) and [Accessibility](https://support.apple.com/guide/mac-help/allow-accessibility-apps-to-access-your-mac-mh43185/mac) | Each system permission is valid. Duck Bot obeys renewed system prompts. |
| Windows | [Desktop Duplication](https://learn.microsoft.com/en-us/windows/win32/api/dxgi1_2/nf-dxgi1_2-idxgioutput1-duplicateoutput) and [SendInput](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput) in the User session | Input goes to windows at the same or lower integrity level. The session stops on the secure desktop. |
| Linux with Wayland | [RemoteDesktop portal](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.RemoteDesktop.html) with screen capture | The portal has version 2 or later and restores both permissions. Test GNOME and KDE separately. |
| Linux with X11 | Screen capture and [XTEST](https://www.x.org/releases/current/doc/libXtst/xtestlib.html) | Offer Ask every time only. Trusted devices need a review of lock detection and session isolation. |

Never elevate the Duck Bot process on Windows. Never change from Wayland to X11 automatically.
On Wayland, request `persist_mode=2`. The [restore token](https://github.com/flatpak/xdg-desktop-portal/blob/main/data/org.freedesktop.portal.RemoteDesktop.xml) works once.
Store each new token on the Desktop. Delete it on revocation.
Release each platform and each mode separately. Keep an unsupported mode disabled.

### Session rules

| Event | Required behavior |
|---|---|
| Stop sharing or Disconnect | End this session. Keep device trust. |
| Stop all or Pause all Runs | End all remote sessions and all Runs on the Desktop. |
| Lost phone | Revoke the device from any signed-in Surface. Close its sessions and reject new grants. |
| Off mode | End remote access. Clear all device trust. Keep the folder list. |
| Desktop removal | End remote access. Clear all device trust and the folder list. |
| Lock, sleep, logout, expiry or display removal | Stop capture locally, clear the image and release held keys. |
| Bridge loss | Do the same steps within the limit from OD-9.4. |
| Wake or restart | Wait for an unlocked session and the Bridge. Check permissions and trust again. Never resume input. |

Show a local indicator with the active device and **Stop sharing** during each session.
Encrypt video and input end to end. Bind both channels to the device and the grant.
M16 excludes remote unlock, wake, access before login, audio, recording and file transfer.

**Exit criteria**

- [ ] A trusted device connects twice without a local action on each supported configuration.
- [ ] A copied login, a replayed challenge and a revoked key each fail to connect.
- [ ] A device with View only access cannot get control.
- [ ] Local stop ends capture within 1 second, also without a network.
- [ ] Remote revocation ends the session within 5 seconds on a healthy connection.
- [ ] Bridge loss ends capture within the limit from OD-9.4.
- [ ] A forced capture failure does not end the Bridge or an active Run.
- [ ] A version 1 Desktop and a version 2 Desktop both complete a Run through the same relay.
- [ ] Removal on the web leaves no folder access and no trusted device on the Desktop.
- [ ] Each platform passes tests for lock, account change, display change and removed permissions.
- [ ] Windows passes tests with elevated windows and User Account Control (UAC) prompts.
- [ ] The delay targets pass. The owner has a measured relay cost before release.

## M17 — Wake a Desktop from sleep

**Result:** The User selects **Wake and connect** and reaches a Desktop that sleeps.

**Depends on:** M16, its trusted devices and the wake command in protocol v2.

**Scope**

- Use a second paired Desktop on the same subnet as the Wake Relay. It must stay online.
- Let the User select the permitted targets on the Wake Relay. Keep public ports closed.
- Send `asleep` from the daemon before sleep. Keep the state `asleep` until the Desktop reconnects.
- Show **Offline since** if the state is unknown.
- Offer **Wake and connect** only after a successful wake test during setup.

1. Verify the User, the trusted device, the access mode and the assigned relay.
2. Send a single-use request with the registered target. The M13 limit of 30 seconds applies.
3. Reject an expired, duplicate or revoked request. Never accept a network address from a Surface.
4. Send the local wake signal. Show **Waking** until the target connects through its own Bridge.
5. Check trust and lock state again. Continue with M16 or M18.

A wake request gives no screen access. An offline Desktop is not always a sleeping Desktop.
On timeout, show **No answer from** with the Desktop name and offer a manual retry. Never queue a request for an offline relay.

| Platform | Wake test |
|---|---|
| macOS | Test [Wake for network access](https://support.apple.com/en-gb/guide/mac-help/mh27905/mac) and [wireless wake](https://support.apple.com/en-sg/guide/remote-desktop/apd5535ee19/3.10/mac/13.6) on each Mac. |
| Windows | Test [Modern Standby and S3 sleep](https://learn.microsoft.com/en-us/windows/win32/power/system-power-states) separately. Keep S3 wake settings off on Modern Standby devices. |
| Linux | Check [driver wake support](https://docs.kernel.org/driver-api/pm/devices.html) and [NetworkManager settings](https://networkmanager.dev/docs/api/latest/nm-settings-nmcli.html) for each adapter. |

**Exit criteria**

- [ ] Run 30 wake trials for each supported configuration. Record the success rate and the time to Bridge connection.
- [ ] Ethernet passes first. Wi-Fi has a separate result.
- [ ] Tests cover battery power, a closed lid and a missing relay.
- [ ] An expired, duplicate or revoked request sends no wake signal.
- [ ] A Desktop that enters sleep shows `Asleep` on the web.

M17 excludes hibernation, shutdown and restart.

## M18 — Connect to a locked Desktop

**Result:** The User selects **Connect securely** and signs in through the login interface of the system.

**Depends on:** M16 and OD-9.5. A sleeping Desktop also needs M17.

**Scope**

- Keep the M16 rule. A lock always ends capture and input.
- Require a trusted device, an authorized system account and the consent of the User.
- Keep the system password in the system login interface. Never store it in Duck Bot.
- Never unlock the physical screen automatically. Never log out the local User automatically.
- Show the target account and session. Ask before the system opens a new session.
- Show **Local sign-in required** if the transport cannot enforce View only and control.
- After login, check M16 permissions again. Issue a new View only grant.
- Require a private connection and an architecture review before a new login transport.

| Platform | Login trial | Limit |
|---|---|---|
| macOS | Test [Screen Sharing](https://support.apple.com/en-sg/guide/mac-help/mh14066/mac) with an authorized account. | Excludes FileVault startup. |
| Windows | Test [Remote Desktop](https://support.microsoft.com/en-gb/windows/experience/connectivity-networking/how-to-use-remote-desktop) on supported editions. | Excludes Windows Home as a host. Never send input to the secure desktop. |
| Linux | Test [GNOME Remote Login and Desktop Sharing](https://ubuntu.com/desktop/docs/en/24.04/how-to/share-your-desktop-remotely/) separately. Test [session recovery](https://release.gnome.org/47/) and KDE. | Require local sign-in if the current session blocks access. |

**Exit criteria**

- [ ] Direct login passes. Wake and then login also passes.
- [ ] An account mismatch, a failed login and a revoked device each open no session.
- [ ] Cancel closes the connection within 5 seconds.
- [ ] Tests cover an active local session and a disconnected remote session.
- [ ] The physical screen stays locked during each test.
- [ ] Chat, Memory and logs contain no password, login image or input.

## Release checks

Each stream milestone must pass these checks.

| Check | Proposed target |
|---|---|
| Method | 30 trials for each network profile at 1280 × 720 with a round-trip delay of 80 milliseconds |
| First frame after authorization | 5 seconds at the 95th percentile |
| Visible response after input | 350 milliseconds at the 95th percentile |
| Local stop | 1 second |
| Remote revocation or Disconnect | 5 seconds on a healthy connection |
| Relay traffic | Measure bytes per minute. At 2 megabits per second, one stream carries about 0.9 GB each hour before overhead. |

- Use fake endpoints, synthetic screens and test accounts in continuous integration (CI). Never use live credentials.
- Keep pixels, terminal bytes, input, stream URLs and Secret values out of chat, Memory, analytics and logs.
- Record only the target ID, mode, start time, end time and reason code. Test this rule automatically.
- Give web and Desktop a full window with keyboard release and fit controls.
- Start mobile with View only and output. Add zoom, a trackpad and a keyboard bar after device tests.
- Require an explicit input mode. A pan gesture must never send a click.
- Clear the image when the Surface enters the background. Require a new grant before more input.
- Disable each capability separately during a rollback. Keep Pairing and Run history.

## Research

This section records the review of 16 December 2026. The 22 December check covered the repository only.

| Source | Result |
|---|---|
| [Instabox announcement on X](https://x.com/instabox_sh/status/2119527112092598618) | It shows a graphical Omarchy environment. Test more than one image. |
| [Instabox API](https://instabox.sh/docs/api-reference/introduction) | It lists WebSockets at `/v1/machines/{id}/terminal` and `/v1/machines/{id}/vnc`. Test authentication, frame format, resize, close and reconnect. |
| [Instabox desktop](https://instabox.sh/docs/access/desktop) | A share link blocks input by default and can grant control. Each person with the link can use it. Expiry blocks new connections only. Revocation closes all viewers. |
| [noVNC](https://github.com/novnc/noVNC/blob/master/docs/API.md) | It supports RFB over WebSocket. Its view setting is a client setting. |
| [E2B PTY](https://e2b.dev/docs/sandbox/pty) and [xterm.js](https://xtermjs.org/docs/guides/flowcontrol/) | E2B documents input and resize. It is a reference for a second provider. xterm.js describes flow control. |
| [WebRTC](https://www.w3.org/TR/webrtc/) and [TURN](https://webrtc.org/getting-started/turn-server) | A TURN relay carries media when a direct connection fails. |

### ComputeSDK

Keep the direct Instabox client. Evaluate the ComputeSDK adapter when a second provider needs the same operations.
The review covers [adapter 1.0.10](https://github.com/computesdk/computesdk/blob/main/packages/instabox/package.json) and its [documentation](https://docs.computesdk.com/platform/providers/instabox).

| Requirement | Current client | ComputeSDK adapter |
|---|---|---|
| Lifecycle | Keeps the provider states and waits for operations | Reports a paused Computer as `stopped` |
| Run output | Reads a log by byte offset | Supports live command output |
| Files and snapshots | Has no file or snapshot operation | Adds both. A snapshot excludes active programs |
| Screen and terminal | Needs two new streams | The [source](https://github.com/computesdk/computesdk/blob/main/packages/instabox/src/index.ts) has no equivalent method |
| Network access | Calls the provider API directly | A new port from `getUrl` is public by default |

The [repository](https://github.com/computesdk/computesdk) also offers hosted routing. Hosted routing puts BYOK Keys in another location. Exclude it.
Adopt shared operations only if two providers pass the same tests and the change decreases maintenance.
Reject the change if it loses the pause state, moves key custody, repeats a Run or needs a public port.

### Not tested

No review used a live Computer, a paid service, a physical device or a relay benchmark.
