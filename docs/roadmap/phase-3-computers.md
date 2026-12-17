# Phase 3 proposal — View and control

[Development Plan board 09](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2291-459353) · Research date 16 December 2026

Keep the [deployment plan](phase-3.md) for M9–M12. This proposal adds M13–M18.
The first trial can use the current Cloudflare installation. It does not depend on a second hosting provider.
This proposal changes no accepted architecture decision.

## User experience

Open Settings → Computers. Select **Open** beside a Computer or paired Desktop.
The Bot Panel can open the same view for its assigned target.
Show the target name, connection state, access mode, time left and **Disconnect** above the content.
Keep the User on the selected target when a connection fails.

| Target | First view | Available actions | Recovery |
|---|---|---|---|
| Computer with a screen | View only | Take control, Release control, Terminal if available | Ask before installing a desktop, starting it or resuming the Computer |
| Computer with an interactive shell | Terminal confirmation | Open a new shell, resize, interrupt, close | Show Run output if the shell cannot start |
| Computer with command execution only | Run output | Follow output, inspect exit status, open existing Run controls | Show the last update time and any gap in output |
| Paired Desktop | Check access mode and device trust | View the approved display and request control | Show offline, locked or permission denied. Never queue input |
| Sleeping Desktop | Check wake support and relay availability | Wake & Connect | Show Last seen if the power state is unknown |
| Locked Desktop | Check supported login methods | Connect securely | Show Local sign-in required if remote login cannot resume the requested session |

A Computer can support both a screen and a terminal. Detect each capability separately.
Offer a private application preview later if the provider can restrict access to the User.
Do not install a graphical desktop just to show a web application.

Give web and Desktop a full window with keyboard release and fit controls.
Start mobile with view and output. Add pinch zoom, a trackpad and a keyboard bar after device tests.
Require an explicit input mode. A pan gesture must never send a click.
Clear sensitive content when the Surface enters the background. Require a fresh grant before further input.

## Current behavior and research

The [Settings screen](../../packages/features/src/screens/computer/computers-settings.tsx) already lists both target types.
The [Instabox client](../../packages/harness/src/computer/instabox.ts) uses a BYOK Key for lifecycle operations and command execution.
The [executor](../../packages/harness/src/computer/computer-executor.ts) reads background output by byte offset. This stream cannot accept keystrokes.
The [Bridge](../architecture/bridge.md) connects the paired Desktop to DesktopRelay. BotAgent controls command dispatch.

| Evidence | Product implication |
|---|---|
| [Instabox announcement on X](https://x.com/instabox_sh/status/2119527112092598618) shows a graphical Omarchy environment. | Test more than one image. Check installed capabilities on each Computer. |
| [Instabox API](https://instabox.sh/docs/api-reference/introduction) lists WebSockets at `/v1/machines/{id}/terminal` and `/v1/machines/{id}/vnc`. | Test authentication, frame format, resize, close and reconnect separately. A WebSocket alone does not prove shell behavior. |
| [Instabox desktop](https://instabox.sh/docs/access/desktop) supports an embedded viewer. Only the creator can issue links with a personal key. | The server blocks input by default. A link can grant control. Anyone with the link can use it. |
| The same guide states that expiry blocks new connections. Revocation closes all viewers for that Computer. | Do not use a share link as a Duck Bot grant. Do not revoke unrelated viewers on disconnect. |
| [noVNC](https://github.com/novnc/noVNC/blob/master/docs/API.md) supports RFB over WebSocket and a client view setting. | Use the setting for usability. The server must independently prevent input. |
| [E2B PTY](https://e2b.dev/docs/sandbox/pty) documents interactive input and resize. [xterm.js](https://xtermjs.org/docs/guides/flowcontrol/) describes flow control. | Use E2B as a reference for a second provider. Limit pending output and acknowledge processed bytes. |

### Should Duck Bot adopt ComputeSDK?

Keep the direct Instabox client for this release. Evaluate the direct ComputeSDK adapter when a second Computer provider needs the same operations.
The [repository](https://github.com/computesdk/computesdk) separates direct adapters from hosted routing.
Hosted routing adds a service and another location for BYOK Keys. Keep it outside this trial.

| Requirement | Current Duck Bot integration | [ComputeSDK Instabox adapter](https://docs.computesdk.com/platform/providers/instabox) |
|---|---|---|
| Lifecycle | Keeps provider states and waits for operations | Supports pause and resume. Reports a paused Computer as `stopped`. |
| Run output | Reads a background log by offset | Supports live command output. Test recovery after disconnect. |
| Files and snapshots | Current client covers a smaller set of operations | Adds file access and disk snapshots. Snapshots exclude running programs. |
| Screen and terminal | Needs two new stream adapters | The [source](https://github.com/computesdk/computesdk/blob/main/packages/instabox/src/index.ts) exposes no equivalent VNC or interactive terminal methods. |
| Network access | Calls the provider API directly | A new port from `getUrl` is public by default. Never publish a terminal or VNC port. |
| Personal Desktop | Uses Pairing and the Bridge | The provider adapter does not replace the Bridge. |

The review covers [adapter 1.0.10](https://github.com/computesdk/computesdk/blob/main/packages/instabox/package.json).
Compare both clients with the same fake provider and Worker build.
Measure bundle size, startup time, operation retries, output gaps, cleanup and provider-specific code.
Reject migration if it loses pause state, changes key custody, duplicates a Run or requires a public port.
Adopt shared operations only if two providers pass the same tests and reduce maintenance.
Keep screen and terminal support independent of that decision.

## Delivery sequence

### M13 — Identify capabilities and authorize access

- Define screen view, screen input, interactive terminal and Run output in `packages/domain`.
- Add ownership checks in `apps/web`. Resolve each target from the authenticated User before selecting a relay.
- Keep provider connections in `packages/harness/src/computer`. Keep HTTP and WebSocket calls in `packages/data`.
- Use shared states in `packages/features`. Give web and native components the same props.
- Issue a single-use grant for one User, Surface, target and mode. Recheck ownership and Policy on connection.
- Start with a 30-second connection window and a 15-minute session limit. Test both with a fake clock.
- Allow one controller per target. Reject a second request and show the active Surface.
- Check all Bots on the target. Wait for conflicting Runs to finish or confirm a safe stop.
- Block new conflicting Runs during control. Never treat User control as Approval for a Bot.

**Exit test** — A different User, expired grant, replay or mode change cannot open a stream.
Disconnect must release the controller. Reconnect must never restore control or replay input.

### M14 — Deliver headless access first

Start with existing Run output. Expose only output that passes the existing redaction rules.
Test the Instabox terminal endpoint with a separate pseudoterminal (PTY).
Show the operating system account and access scope before opening the shell.
A shell can reach files outside a Bot folder. Disable it when the account cannot enforce the required scope.
Keep the terminal separate from Coding Agent sessions. Never attach to a vendor login.

Use xterm.js on web. Disable automatic links, clipboard access and file transfer.
Bound both queues. Pause the producer or close the stream with a visible error on overflow.
Stop the shell on disconnect. Report an unknown exit state if the provider cannot confirm termination.

**Exit test** — Verify Unicode, resize, Ctrl+C, slow readers, dropped frames and shell cleanup.
A command-only provider must never show a writable prompt.

### M15 — Add the Instabox screen

Check desktop status first. Ask before any installation, start or resume that can change the Computer or incur charges.
Test a private VNC connection through an authenticated gateway. Keep the BYOK Key in Vault and on the server.
Use noVNC only after the gateway proves RFB compatibility.
For viewing, use a server-enforced read-only stream or send decoded frames through a one-way channel.
Disable viewing if neither option works. A client toggle cannot enforce access.

Require a new grant for control. Close the previous connection before changing modes.
Close both sides on timeout, pause, sign-out or revocation. Keep the Computer running unless the User requests a lifecycle change.

**Exit test** — Connect two viewers. End one session without affecting the other.
Test forbidden keyboard, pointer and clipboard input, missing desktop software, denied keys and pause during control.

### M16 — Connect to a personal Desktop

Recommend **Trusted devices** for repeat access from a personal phone or laptop.
The User can connect without another local prompt while the operating system permits access.
Pairing alone must never start capture. A Bot cannot enroll a device or use a User grant.

#### Choose a mode on each Desktop

| Mode | Local setup | Each connection |
|---|---|---|
| Disabled | Default after Pairing. Clear trusted devices when the User disables access. | Reject viewing and input. Keep unrelated Bot permissions unchanged. |
| Ask every time | Enable local requests. | Approve the display locally. Approve input separately. |
| Trusted devices | Approve each device locally once. Select a display and allow viewing or control. | Verify the User on the trusted device. Issue a fresh grant within the approved scope. |

1. Open Settings → Computers on the Desktop. Select **Trusted devices**.
2. Grant the required system permissions. Show separate results for screen capture and input.
3. Confirm the requesting device and matching code locally. Bind its public key to this User and Desktop.
4. On the phone, select the Desktop and **Connect**. Verify identity with a device credential such as Face ID.
5. Start in View only. Select **Take control** for a new grant if the local setup permits input.

Require a device key that cannot move to another device. A signed-in browser alone cannot establish trust.
Use a fresh challenge for each connection. Apply the M13 time limits to each grant and session.
Reject unknown devices. Require local approval to add a device, expand access or select a different display.
Show **Needs local approval** if the system requires another prompt. Never approve it automatically.

#### Platform release gates

| Platform | Proposed implementation | Conditions for repeat access | Required tests |
|---|---|---|---|
| macOS | Test [ScreenCaptureKit](https://developer.apple.com/documentation/screencapturekit) and [Accessibility](https://support.apple.com/guide/mac-help/allow-accessibility-apps-to-access-your-mac-mh43185/mac) separately. | Require valid system permissions for each capability. Respect renewed system prompts. | Remove each permission, change displays and update the application. |
| Windows | Test [Desktop Duplication](https://learn.microsoft.com/en-us/windows/win32/api/dxgi1_2/nf-dxgi1_2-idxgioutput1-duplicateoutput) and [SendInput](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput) in the signed-in session. | Limit input to windows at the same or lower integrity level. Stop on the secure desktop. Never elevate the process. | Test ordinary windows, elevated windows, secure UAC prompts, lock and account changes. |
| Linux with Wayland | Test the [RemoteDesktop portal](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.RemoteDesktop.html) with screen capture. | Require version 2 or later and successful restoration of both permissions for control. | Test GNOME and KDE separately. Remove permission, change displays and restart the session. |
| Linux with X11 | Test screen capture and [XTEST](https://www.x.org/releases/current/doc/libXtst/xtestlib.html) in the current session. | Start with Ask every time. Defer trusted access until lock detection and session isolation pass review. | Test missing XTEST, lock, logout and a display change. Disable access if lock detection fails. |

On Wayland, request `persist_mode=2` through RemoteDesktop for combined capture and input.
The [portal specification](https://github.com/flatpak/xdg-desktop-portal/blob/main/data/org.freedesktop.portal.RemoteDesktop.xml) makes the restore token single-use.
Store each replacement securely on the Desktop. Discard it on revocation.
If persistence fails, offer **Ask every time** where supported. Never switch to X11 automatically.
Allow viewing alone only with valid screen permission and a separate view grant.

#### Session safety and recovery

Keep BotAgent and the [Bridge](../adr/0003-desktop-bridge-via-cloud-relay.md) responsible for authorization and routing.
Test [WebRTC](https://www.w3.org/TR/webrtc/) video through a User-operated [TURN relay](https://webrtc.org/getting-started/turn-server).
Keep video outside BotAgent. Encrypt video and input end to end. Bind both channels to the verified device and grant.
Require architecture review before adding a media path. Disable video if the required relay fails.
Exclude remote unlock, wake, pre-login access, audio, recording and file transfer from M16.

| Event | Required behavior |
|---|---|
| Stop sharing or Disconnect | End the current session. Keep device trust. |
| Stop all | End all Desktop sessions locally. Keep the existing emergency stop behavior. |
| Lost phone | Revoke the device from any authenticated Surface. Close its sessions and reject further grants. |
| Disable access or revoke Pairing | End remote access and clear all device trust for this Desktop. |
| Lock, sleep, logout, expiry, display removal or Bridge loss | Stop capture locally, clear the image and release held keys. Never wait for a cloud response. |
| Wake or restart | Wait for an unlocked User session and a connected Bridge. Recheck permissions and device trust. Never resume input automatically. |

Show a persistent local indicator with the active device and **Stop sharing**.
Release each platform and mode independently. Leave unsupported modes disabled.
Test the same trusted device twice without local interaction on each supported configuration.
Reject a copied login, replayed challenge, revoked key and a request for control from a view-only device.
Test local stop during network loss. Reject stale input and recheck revocation before reconnecting.

### M17 — Wake a Desktop from sleep

Start with a second paired Desktop that stays online on the same subnet as the target.
This device acts as the Wake Relay. It receives requests over its outbound Bridge connection.
Keep public ports closed. Limit the relay to wake requests for targets the User selects locally.
Test wake during setup. Enable **Wake & Connect** only for a verified configuration with an available relay.

1. Verify the User on a trusted device. Check ownership, access mode and relay assignment.
2. Send a single-use request with a short expiry and the registered target identifier.
3. Reject expired, duplicate or revoked requests. Never accept an arbitrary network address from a Surface.
4. Send the local wake signal. Show **Waking** until the target authenticates through its own Bridge.
5. Check device trust and lock state again. Use M16 for an unlocked session or M18 for a locked session.

A wake request grants no screen access. A missing Bridge connection alone cannot establish that the Desktop sleeps.
Show **Last seen** when the state is unknown. Show **Wake unconfirmed** on timeout and offer a manual retry.
If the relay goes offline, cancel the request. Never queue it for later delivery.

| Platform | Wake test |
|---|---|
| macOS | Test [Wake for network access](https://support.apple.com/en-gb/guide/mac-help/mh27905/mac) and [wireless wake](https://support.apple.com/en-sg/guide/remote-desktop/apd5535ee19/3.10/mac/13.6) on each Mac. |
| Windows | Test [Modern Standby and S3 sleep](https://learn.microsoft.com/en-us/windows/win32/power/system-power-states) separately. Keep legacy S3 wake settings off on Modern Standby devices. |
| Linux | Check [driver wake support](https://docs.kernel.org/driver-api/pm/devices.html) and [NetworkManager settings](https://networkmanager.dev/docs/api/latest/nm-settings-nmcli.html) for each adapter. |

**Exit test** — Verify Ethernet first and Wi-Fi separately. Test battery power, a closed lid and a missing relay.
Measure wake time until the target Bridge reconnects. Exclude hibernation, shutdown and restart recovery from M17.

### M18 — Connect to a locked Desktop

Offer **Connect securely** after M17 or directly when the Desktop reports a locked session.
M16 must still end capture and input on lock. Start a separate login flow with explicit User consent.
Require a trusted device and an authorized system account. Keep credentials inside the system login interface.
Never store the system password in Duck Bot. Never unlock the physical screen automatically.

| Platform | Login trial | Fallback |
|---|---|---|
| macOS | Test [Screen Sharing](https://support.apple.com/en-sg/guide/mac-help/mh14066/mac) with an authorized account. Verify the selected session. | Require local sign-in if the session cannot resume. Exclude FileVault startup. |
| Windows | Test [Remote Desktop](https://support.microsoft.com/en-gb/windows/experience/connectivity-networking/how-to-use-remote-desktop) on supported host editions. Keep the local screen locked. | Exclude Windows Home as an RDP host. Never inject input into the secure desktop. |
| Linux | Test [GNOME Remote Login and Desktop Sharing](https://ubuntu.com/desktop/docs/en/24.04/how-to/share-your-desktop-remotely/) separately. Test [session recovery](https://release.gnome.org/47/) and evaluate KDE independently. | Never log out the local User automatically. Require local sign-in if the current session blocks access. |

Identify the target account and session before sharing. Explain when the system offers a new session.
Ask before opening it. Keep the current session intact. A remote login can leave the physical screen locked.
Require a private connection and architecture review before enabling a new login transport.
Verify that Duck Bot can enforce view and input permissions before enabling an integration.
If the transport cannot enforce them, show **Local sign-in required**.
After login, recheck M16 permissions and issue a fresh View only grant. Request control separately.

**Exit test** — Test direct login and wake followed by login. Reject an account mismatch, failed login or revoked device.
Verify that cancellation closes the connection. Test a disconnected remote session and an active local session.
Check that no password, login image or input reaches chat, Memory or logs.

## Release checks and limits

Use fake endpoints, synthetic screens and test accounts in CI. Never send live credentials to test fixtures.
Keep pixels, terminal bytes, input, stream URLs and Secret values out of chat, Memory, analytics and logs.
Record only target identifiers, mode, start and end times, and a reason code. Test log scrubbing automatically.
Disable each capability independently during rollback. Close its streams and preserve existing Pairing and Run history.

Proposed targets use 30 trials per network profile at 1280 × 720.
Measure the 95th percentile from authorization to first frame and from input to visible response.
Target five seconds and 350 milliseconds respectively on a connection with 80 milliseconds of round-trip delay.
Test local stop within one second. Test remote revocation within five seconds on a healthy connection.
Measure relay bytes per minute and report the cost before enabling remote video.
At 2 megabits per second, one video stream carries about 0.9 GB per hour before overhead.

These targets are proposals. The review used Context7, Google Search, X, provider documentation, GitHub and the local repository.
No live Computer, paid service, physical device or relay benchmark formed part of this review.
