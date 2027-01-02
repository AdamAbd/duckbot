# Bridge Relay Protocol (v1)

This document is the wire contract between the `DesktopRelay` Durable Object and the Desktop daemon (`apps/desktop/src-tauri/src/bridge/`). Read [bridge.md](./bridge.md) and [ADR 0003](../adr/0003-desktop-bridge-via-cloud-relay.md) first.

- **Status:** Frozen on 2026-12-11. Do not edit the sections above "Changes". Add a dated entry in "Changes" for each change.
- **Zod mirror:** `packages/domain/src/bridge.ts` (`@duckbot/domain`). The Zod schemas and this document must agree. If they disagree, this document is correct.
- **Rust mirror:** `packages/bridge/src/protocol.rs`.
- **Protocol versions:** `1` and `2`.

## 1. Topology

- One `DesktopRelay` DO per **User** (`idFromName(userId)`). One User can pair more than one Desktop. The DO keeps one WebSocket for each paired Desktop.
- BotAgent sends Run commands. Settings uses the relay for folder changes. Web, Desktop SPA, and mobile Surfaces never send protocol frames. They use the HTTP routes in section 9 and the Thread WebSocket.
- The daemon always opens the connection (outbound WSS). The relay never connects to the Desktop.

## 2. Identifiers and Encodings

| Item | Format |
|---|---|
| `desktopId` | `dsk_` followed by 26 characters `[0-9a-z]`. The server makes it at Pairing |
| `runId` | `run_` followed by 1 to 60 characters `[0-9A-Za-z_-]`. The server makes it |
| `requestId` | Daemon-made string, 1 to 128 characters, unique inside one Run |
| Command `id` | Relay-made string, 1 to 64 characters, unique per connection |
| Public key | Raw 32-byte Ed25519 public key, **base64url without padding** (43 characters) |
| Signature | Raw 64-byte Ed25519 signature, base64url without padding (86 characters) |
| Nonce | 32 random bytes, base64url without padding (43 characters) |
| Time | Milliseconds since the Unix epoch, integer (`at`, `expiresAt`) |
| Pairing code | 8 characters from `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (no `0`, `1`, `I`, `L`, `O`). Show it as `ABCD-EFGH`. The server ignores case, spaces, and `-` |
| Agent | `claude-code`, `codex`, `agy` (Antigravity), or `opencode`. Same values as `CodingAgent` in `@duckbot/domain` |

## 3. Pairing (HTTP)

Every new Desktop starts at `No access` (empty folder list). Pairing does not change the folder list.

### 3.1 Key

The daemon makes one Ed25519 key pair on first use. It keeps the private key in the macOS Keychain (service `app.duckbot.desktop`, account `device-key`). It never sends or logs the private key.

### 3.2 Automatic Pairing (signed-in Desktop)

`POST /api/desktops` with the Desktop session bearer token.

Request:

```json
{ "publicKey": "<base64url>", "name": "MacBook Pro", "platform": "macos", "appVersion": "0.3.0" }
```

Response `201`:

```json
{ "desktopId": "dsk_…", "status": "paired" }
```

If the same User already paired the same `publicKey`, the server returns `200` with the same `desktopId`.

### 3.3 Pairing Code (fallback)

The Linux command line Bridge uses this flow without a session. The Desktop generates the Ed25519 key locally.
It sends the host name and `linux`. It shows the code only on the terminal.
The server uses protocol version 2. Pairing grants no folder access, screen control or device trust.

1. Daemon: `POST /api/desktops/pairing` (no auth). Body as in 3.2. Response `201`:

   ```json
   { "pairingId": "pair_…", "code": "ABCD2345", "expiresAt": 1765440000000, "pollAfterMs": 2000 }
   ```

   The code is single-use and expires after **10 minutes**. The server keeps only the SHA-256 hash of the code.
2. The Desktop shows the code. The User types it in Settings on web, Desktop or mobile.
3. Web: `POST /api/desktops/pairing/confirm` with the web session. Body `{ "code": "ABCD-2345" }`. Response `200` `{ "desktop": DesktopSummary }`. Errors: `invalid_code` (400), `expired_code` (410), `rate_limited` (429; 5 wrong codes per User in 10 minutes). With `rate_limited`, `error.retryAfterSeconds` gives the wait time. A correct code and an expired code do not count.
4. Daemon: `GET /api/desktops/pairing/<pairingId>` every `pollAfterMs`. Response `200`:

   ```json
   { "status": "pending" }
   { "status": "paired", "desktopId": "dsk_…" }
   { "status": "expired" }
   ```

5. After `paired`, the daemon connects (section 4).

## 4. Connection and Authentication

### 4.1 URL

`wss://<api-origin>/api/desktops/<desktopId>/relay`

- Development: `ws://localhost:3000/api/desktops/<desktopId>/relay` (only when the API origin is `http://localhost` or `http://127.0.0.1`).
- No cookies and no bearer token. The device key is the only credential.
- An unknown or revoked `desktopId` gets HTTP `404` or `403` before the upgrade. The daemon stops reconnecting on `403`.

### 4.2 Handshake

All frames are UTF-8 JSON text frames. Binary frames are an error.

1. The relay sends, immediately after the upgrade:

   ```json
   { "v": 1, "kind": "hello.challenge", "nonce": "<base64url>", "serverTime": 1765440000000, "protocols": [1] }
   ```

2. The daemon signs the UTF-8 bytes of this exact string (three lines, `\n` separators, no final newline):

   ```text
   duckbot-relay-v1
   <desktopId>
   <nonce>
   ```

   Then it sends, within **10 seconds**:

   ```json
   {
     "v": 1,
     "kind": "hello.auth",
     "desktopId": "dsk_…",
     "signature": "<base64url>",
     "protocol": 1,
     "appVersion": "0.3.0",
     "name": "MacBook Pro",
     "platform": "linux",
     "capabilities": { "screenView": false, "screenInput": false, "terminal": false, "runOutput": false },
     "activeRuns": ["run_…"]
   }
   ```

   The optional `platform` field accepts `macos`, `windows`, or `linux`. After authentication, the relay updates the saved platform.
   If the Desktop omits this field, the relay keeps the saved platform.

   The optional `capabilities` object contains independent Boolean fields. A missing field means `false`.
   Each connection replaces the previous report. A report gives no permission for access.

   `activeRuns` lists Runs that still run after a reconnect. The relay sends `session.cancel` with the reason `revoked` for each Run that it does not know or that already ended on the server. Examples: a Run of a Bot that was deleted, or a Run that the User stopped, while the Desktop was offline. `name` is optional and updates the display name.
3. The relay verifies the signature with the stored public key (WebCrypto `Ed25519`). On success:

   ```json
   { "v": 1, "kind": "hello.ok", "desktopId": "dsk_…", "heartbeatMs": 30000, "maxFrameBytes": 262144 }
   ```

4. After `hello.ok`, the relay sends `projects.list` (section 6.5). The daemon can also send `folders.changed` at any time.

The relay ignores every frame other than `hello.auth` before `hello.ok`. Each nonce is valid for one attempt only.

#### Desktop alerts

The relay adds an optional `deskConnection` ID to `hello.ok`. The ID changes on each connection.
The main window sends this ID with its first signed-in Desk request.
The relay of that User saves the session ID in the authenticated socket attachment before the hub reads Desk.
The response includes `live: true` only if the relay finds that connection.
The relay uses the attachment and the last automatic ping response to find open Desktops.

The relay sends a notification for a new item or a test. It sends no item text.

```json
{"v":2,"kind":"desk","deskItemId":"desk_1","itemKind":"approval"}
```

The daemon tells only the main window to read Desk. The signed-in session determines the items and tests.
After a connection returns, the first check finds missed items.
Without confirmation, Desktop checks Desk every 30 seconds. An earlier Desktop ignores the new field and continues its checks.
The relay adds no timer.

### 4.3 Close Codes

| Code | Reason | Daemon action |
|---|---|---|
| `1000` | Normal close | Reconnect with backoff |
| `4400` | `bad_hello`: invalid or late `hello.auth` | Reconnect with backoff |
| `4401` | `bad_signature` | Reconnect with backoff; after 3 failures stop and show "Pair again" |
| `4403` | `revoked`: the User removed this Desktop | Stop. Delete the device key. Show "Pair again" |
| `4409` | `replaced`: a newer connection for the same `desktopId` | Stop this socket only. Do not reconnect from it |
| `4426` | `unsupported_protocol` | Stop. Show "Update Duck Bot" |

Reconnect backoff: 1 s, then double each time up to 60 s, with ±20% jitter. Reset after `hello.ok`.

## 5. Envelope

Every frame has `v` (always `1`) and `kind`.

| `kind` | Direction | Fields |
|---|---|---|
| `hello.challenge`, `hello.ok` | relay → daemon | Section 4.2 |
| `hello.auth` | daemon → relay | Section 4.2 |
| `command` | relay → daemon | `id`, `name`, `payload`, `deadlineMs` |
| `result` | daemon → relay | `id`, `ok: true`, `payload` — or `id`, `ok: false`, `error: {code, message}` |
| `event` | daemon → relay | `name`, `payload`, `at` |
| `ping` | daemon → relay | none |
| `pong` | relay → daemon | none |
| `revoked` | relay → daemon | none (the relay then closes with `4403`) |

Rules:

- The daemon sends exactly one `result` for each `command` `id`.
- `deadlineMs` is the time the relay waits for the `result`. If no `result` arrives, the relay records `timeout`.
- Receivers ignore unknown fields. The relay ignores unknown event names. The daemon answers an unknown command name with `result` `ok: false`, `error.code: "unknown_command"`.
- Maximum frame size: `maxFrameBytes` from `hello.ok` (256 KiB). Split longer output into more `session.event` frames.
- `message` in an error is short English text. It never contains a Secret, a token, a full path outside an allowed folder, or command output.

## 6. Commands (relay → daemon)

Closed list. Both versions support these commands: `agents.detect`, `session.start`, `session.input`, `session.cancel`, `projects.list`.

### 6.1 `agents.detect`

`deadlineMs`: 15000. Payload: `{}`.

Result payload:

```json
{
  "agents": [
    {
      "agent": "claude-code",
      "installed": true,
      "version": "2.1.3",
      "login": "signed_in",
      "authMethods": ["local_login", "api_key"]
    }
  ]
}
```

- Always one entry for each of the three agents.
- `login`: `signed_in`, `signed_out`, or `unknown`. Find it only through the vendor's own status command (for example `claude auth status`, `codex login status`) or its exit code. **Never read, copy, hash, or send a login token or token file.**
- `version`: omit when `installed` is `false`.
- `authMethods`: what the daemon can use on this Desktop: `local_login` and/or `api_key`.

### 6.2 `session.start`

`deadlineMs`: 15000. The `result` comes when the process has started, not when it ends.

Payload:

```json
{
  "runId": "run_…",
  "agent": "claude-code",
  "projectDir": "/Users/me/code/app",
  "prompt": "Fix the failing test in src/date.ts",
  "mode": "interactive",
  "auth": "api_key",
  "secretEnv": { "ANTHROPIC_API_KEY": "<value>" },
  "budget": { "maxSeconds": 1800, "maxTurns": 40 },
  "branch": "duckbot/run_…",
  "baseRef": "HEAD",
  "model": "claude-sonnet-5-5"
}
```

| Field | Rule |
|---|---|
| `projectDir` | Must canonicalize (resolve symlinks, no `..` escape) to a path inside an allowed folder. Else `folder_not_allowed` |
| `mode` | `interactive` (a User started it from chat) only. Desktop rejects legacy scheduled sessions |
| `auth` | `api_key` (default for `claude-code` and `codex`) or `local_login` (only for Codex and Antigravity) |
| `secretEnv` | Environment values for this Run only. It holds the BYOK key and per-Run Secrets. Never log it, never store it, never put it in an event, never inherit it into other Runs. Values can also be Infisical Agent Vault proxy settings (`HTTPS_PROXY` and a session token) |
| `budget.maxSeconds` | Hard wall-clock limit. At the limit, stop the process and send `session.done` with `timed_out` |
| `budget.maxTurns` | Optional. Pass to the vendor flag if it has one |
| `branch` | Desktop creates a worktree for edits. A task branch can continue from its last commit. |
| `model` | Optional vendor model id |
| `effort` | Optional Effort of a Claude Code or Codex Run: `low`, `medium`, or `high` |
| `exactEffort` | Optional: `xhigh` or `max`. The Desktop uses it in place of `effort: "high"`. An older Desktop app ignores it and uses `high` |
| `speed` | Optional, for Codex only: `fast`. The Desktop starts Codex with `-c service_tier="fast"`. An older Desktop app ignores it |

Spawn rules for the daemon:

- Official, unmodified binaries only. Child processes get a clean environment (`PATH`, `HOME`, `LANG`, `TMPDIR`, plus `secretEnv`). They do not inherit the User shell environment.
- Vendor sandbox on: Claude Code `claude -p --bare --output-format stream-json --verbose --permission-mode default` (prompts go to `session.permission`); Codex uses `codex app-server`. Antigravity uses `agy acp --sandbox`.
- On Linux and macOS, each server has separate worktrees and Git hooks. The repository still shares branch names.
- One active Run for each worktree. Maximum 3 active Runs for each Desktop; more gives `session_busy`.

Result payload:

```json
{ "runId": "run_…", "worktree": "/Users/me/code/app/.duckbot/servers/…/worktrees/run_…", "branch": "duckbot/run_…" }
```

Errors: `invalid_payload`, `folder_not_allowed`, `agent_not_installed`, `agent_not_signed_in`, `auth_not_allowed`, `not_a_git_repo`, `session_busy`, `internal`.

### 6.3 `session.input`

`deadlineMs`: 10000.

Follow-up message:

```json
{ "runId": "run_…", "type": "message", "text": "Also update the changelog" }
```

Approval decision for one `session.permission`:

```json
{ "runId": "run_…", "type": "permission", "requestId": "perm_7", "decision": "allow" }
```

- `decision`: `allow` (this one call only), `deny`, or `cancel`. Never "allow for session".
- Map `deny` to Claude Code `deny` and Codex `decline`. Map `cancel` to Codex `cancel` (Claude Code: `deny` with interrupt).

Result payload: `{ "accepted": true }`. Errors: `session_not_found`, `request_not_found`, `invalid_payload`.

### 6.4 `session.cancel`

`deadlineMs`: 5000. This is the kill switch.

```json
{ "runId": "run_…", "reason": "user" }
{ "all": true, "reason": "pause_all" }
```

- `reason`: `user`, `pause_all`, `budget`, or `revoked`.
- The daemon sends SIGTERM to the process group, then SIGKILL after 3 seconds. Every stopped Run must end **within 5 seconds** of the command.
- Result payload: `{ "stopped": ["run_…"] }` (empty list if nothing was active). Then one `session.done` with `status: "cancelled"` for each stopped Run.
- Cancel of an unknown or finished `runId` is not an error: `stopped` is empty.

### 6.5 `projects.list`

`deadlineMs`: 10000. Payload `{}`.

```json
{ "folders": [ { "path": "/Users/me/code/app", "name": "app" } ], "updatedAt": 1765440000000 }
```

Only Desktop can grant access. An empty list means `No access`.

## 7. Events (daemon → relay)

Every event frame: `{ "v": 1, "kind": "event", "name": "…", "payload": {…}, "at": 1765440000000 }`.

### 7.1 `session.event`

```json
{ "runId": "run_…", "seq": 12, "type": "text", "text": "Running tests…" }
```

| Field | Rule |
|---|---|
| `seq` | Starts at 1 for each Run, plus 1 for each event (including `session.permission` and `session.done`). The relay drops a duplicate `seq` |
| `type` | `text`, `tool_call`, `tool_result`, `diff`, `status`, or `stderr` |
| `text` | Optional. Maximum 16 KiB per event |
| `tool` | Optional tool name for `tool_call` and `tool_result` |
| `data` | Optional small JSON object from the vendor stream (for example the `stream-json` line type) |

### 7.2 `session.permission`

```json
{ "runId": "run_…", "seq": 13, "requestId": "perm_7", "tool": "Bash", "summary": "Run pnpm install", "detail": "pnpm install --frozen-lockfile" }
```

The relay turns this into a Duck Bot Approval (Action Class `execute`, one call only). The Run waits. The answer comes as `session.input` with `type: "permission"`. If the Run stops first, the Approval closes.

### 7.3 `session.done`

```json
{
  "runId": "run_…",
  "seq": 40,
  "status": "succeeded",
  "exitCode": 0,
  "branch": "duckbot/run_…",
  "commit": "3f2a9c1",
  "pullRequestUrl": "https://github.com/acme/app/pull/12",
  "summary": "Fixed date parsing and added a test",
  "durationMs": 182000
}
```

- `status`: `succeeded`, `failed`, `cancelled`, or `timed_out`.
- `exitCode`, `commit`, `pullRequestUrl`, `summary`: optional.
- Exactly one `session.done` for each started Run. The daemon removes the worktree only after the branch is safe (committed or pushed).

### 7.4 `usage.snapshot`

```json
{
  "agent": "claude-code",
  "source": "cli",
  "limits": [ { "name": "5h", "usedPercent": 42, "resetsAt": 1765450000000 } ]
}
```

Numbers from official vendor interfaces only ([ADR 0009](../adr/0009-usage-official-interfaces-only.md)). Never a token. `source`: `statusline`, `app_server`, or `cli`.

- `name`: `5h` or `7d`. If the vendor does not send a limit, the daemon omits it.
- The daemon sends this event only for an `interactive` Run with `local_login`. A Routine sends nothing.
- The relay uses `at` of the event frame as the check time, because the event can arrive after a reconnect. A time in the future becomes the time of arrival.

### 7.5 `presence.update`

```json
{ "state": "asleep" }
```

- `state`: `online` or `asleep`. Send `asleep` before the Desktop sleeps. Connect again after wake and send `online`.

### 7.6 `folders.changed`

Same payload as the `projects.list` result. Send it each time the User changes the folder list in the Desktop app.

### 7.7 `sessions.stopped`

```json
{ "runIds": ["run_…"], "by": "tray" }
```

Send it when the User stops Runs from the Desktop app (`Pause all Runs`). Also send `session.done` (`cancelled`) for each Run.

## 8. Heartbeat and Presence

- The daemon sends `{"v":1,"kind":"ping"}` every `heartbeatMs` (30 s). The relay answers `{"v":1,"kind":"pong"}`. The relay answers through the hibernation auto-response, so send this exact text (no other fields, no spaces).
- Presence on each Surface:

  | State | Rule |
  |---|---|
  | `online` | An authenticated socket has a new connection or ping within 90 s and no sleep report. |
  | `asleep` | The last report is `asleep`. Keep it after disconnection until authentication or an explicit `online` report. |
  | `offline` | Every other case |

- Settings shows **Online now**, **Asleep since** with the sleep report time, or **Offline since** with the last contact time.
- For a Desktop without a first connection, show **Offline · Not connected yet**.
- If the daemon gets no `pong` for 90 s, it closes and reconnects.

## 9. HTTP Routes for Surfaces

These routes are in `packages/data` (`contract.ts`). All use the web or Desktop session, except where noted.

| Method and path | Purpose |
|---|---|
| `POST /api/desktops` | Automatic Pairing (Desktop bearer). Section 3.2 |
| `POST /api/desktops/pairing` | Start code Pairing (no auth). Section 3.3 |
| `GET /api/desktops/pairing/<pairingId>` | Daemon polls Pairing (no auth) |
| `POST /api/desktops/pairing/confirm` | Web confirms the code |
| `GET /api/desktops` | List Desktops with presence, agents, folders, and color |
| `GET /api/desktops/<desktopId>` | One Desktop |
| `POST /api/desktops/<desktopId>/detect` | Run `agents.detect` now |
| `DELETE /api/desktops/<desktopId>` | Unpair. The relay sends `revoked` and closes with `4403`. A repeated request is safe |
| `POST /api/runs/pause-all` | Stop all Runs. Response `{ "stopped": 2, "computersNotAnswered": ["Mac mini"], "botsNotAnswered": [] }` |
| `GET /api/desktops/<desktopId>/relay` | WebSocket upgrade for the daemon (device key, section 4) |

Run output reaches every Surface (web, Desktop SPA, mobile) through the Thread WebSocket as `run.output`, `run.update`, and `run.done` events, never through the relay socket.

## 10. Error Codes

| Code | Meaning |
|---|---|
| `unknown_command` | Command name not in the closed list |
| `invalid_payload` | Payload does not match the schema |
| `folder_not_allowed` | `projectDir` is not inside an allowed folder |
| `not_a_git_repo` | `projectDir` is not in a git repository |
| `agent_not_installed` | The Coding Agent binary is not on this Desktop |
| `agent_not_signed_in` | `auth: local_login` but the vendor reports `signed_out` |
| `auth_not_allowed` | `auth` value not allowed for this agent and `mode` |
| `session_busy` | Too many active Runs |
| `session_not_found` | No active Run with this `runId` |
| `request_not_found` | No open permission request with this `requestId` |
| `push_blocked` | The Run tried to push to the default branch |
| `timeout` | Relay only: no `result` before `deadlineMs` |
| `offline` | Relay only: the Desktop is not connected |
| `internal` | Other error. No details |

## 11. Versioning

- `v` in each frame and `protocol` in `hello.auth` are the major version. This document is version `1`.
- Additive changes (new optional fields, new event names, new error codes) do not change the version. Receivers must ignore what they do not know.
- A new command name, a removed field, or a changed meaning needs version `2`. The relay lists supported versions in `hello.challenge.protocols`. If the daemon's `protocol` is not in that list, the relay closes with `4426`.

## 12. Security Summary

- The device private key never leaves the Keychain. The server stores only the public key and a hash of the Pairing code.
- The relay and `BotAgent` can read prompts and output. There is no end-to-end encryption ([bridge.md](./bridge.md#what-is-protected)).
- `secretEnv` values pass through the relay for Desktop Runs only. The relay never stores them and never logs them. `BotAgent` redacts Secret values from output before storage or display.
- Never read, store, or relay a Coding Agent login token.
- Logs on both ends contain only ids, names, codes, and durations. Never prompts, output, paths outside allowed folders, or Secret values.

## Changes

- **2026-12-11 (first hour, before any implementation):** The Antigravity agent id is `agy`, not `antigravity`, to match `CodingAgent` in `@duckbot/domain`.
- **2026-12-11:** Section 9: the Thread WebSocket events for Coding Agent Runs are `duckbot.coding-output` (one output chunk) and `duckbot.coding-run` (Run record changed, including the end), to match the other `duckbot.*` sync events. This does not change any relay frame.
- **2026-12-11 (reconciliation with the Desktop daemon, `apps/desktop/src-tauri/src/bridge/`):** These changes make the relay and the real daemon interoperate. The test `packages/harness/src/relay/rust-interop.test.ts` sends frames to the relay exactly as the daemon writes them (sorted keys, real Ed25519 signature) and checks the relay frames with the daemon parse rules.
  1. Section 6.2, Claude Code: the daemon starts `claude -p --input-format stream-json --output-format stream-json --verbose --permission-mode default --permission-prompt-tool stdio --no-session-persistence --settings '{"sandbox":{"enabled":true}}'`. The prompt and each follow-up message go to stdin as one stream-json `user` line. A permission prompt is a `control_request` with `subtype: can_use_tool`. The daemon sends it as `session.permission` (`requestId` is `perm_<n>`). The answer goes back to stdin as a `control_response`.
  2. Section 6.2, Codex: in v1 the daemon starts `codex exec --json --sandbox workspace-write --ephemeral -` in both modes. The prompt goes to stdin. Codex sends no permission prompts. `session.input` for a Codex Run returns `invalid_payload`. Support for `codex app-server` is a later additive change.
  3. Section 6.2, Antigravity: the daemon starts `agy --output-format stream-json --sandbox -p <prompt>` and parses the output lines generically. There are no permission prompts and no follow-up input. ACP is not used.
  4. Section 6.2, clean environment: the daemon also sets `USER`, `LOGNAME`, `GIT_CONFIG_COUNT=1`, `GIT_CONFIG_KEY_0`/`GIT_CONFIG_VALUE_0` (the hooks path), and `GIT_TERMINAL_PROMPT=0`. Because of this, `secretEnv` must not contain these names (`invalid_payload`).
  5. Section 6.2: `budget.maxTurns` is optional. The daemon ignores it when the vendor CLI has no flag for it.
  6. Section 6.2, result: the payload also contains `agent` and `auth` (`{runId, worktree, branch, agent, auth}`). The first `session.event` of each Run is `type: status` with `data: {agent, auth, mode, branch, worktree}` and no `text`. The relay keeps its `seq` and does not show it as output. The Zod `SessionStartResult` has the two optional fields.
  7. Sections 6.2 and 12: `projectDir` and its git top-level must both be in an allowed folder. The daemon makes this check. The relay checks `projectDir` against the last folder list.
  8. Section 6.4, Stop all: the daemon sends `result {stopped}` when the stop signals go out. The `session.done` events follow within 5 s. The relay sends one `session.cancel` per active Run, in parallel. If no `session.done` comes within 4 s, the server marks the Run as stopped.
  9. The first daemon does not send `usage.snapshot` ([changed on 2026-12-27](#2026-12-27--vendor-limits)) or report sleep. Linux now reports sleep through `presence.update` (section 8).
  10. Section 6.5 and 7.6: `updatedAt` is `0` until the folder list changes for the first time. Unpair in the Desktop app also clears the folder list. The app calls `DELETE /api/desktops/:id` only when it has a session token.
  11. Section 6.1: `DetectedAgent.version` is omitted when the agent is not installed. Its maximum length is 100 characters.
  12. Section 4.2: the server sets the length of `pairingId` (the server uses `pair_` and 20 characters; the daemon test relay uses 16). Daemons must treat it as an opaque string.


## 2026-12-12 — Interactive Desktop sessions

This update replaces the earlier invocation and project rules in section 6.2.
The Worker creates an internal `@bot/<sha256>` reference from the authenticated Bot identity for private chat.
Desktop resolves this reference under `~/.duckbot/bots`. Desktop rejects links outside this path.
External paths must pass both allowlists. Desktop refuses folder removal in Settings while a Run uses the folder.
This check includes Runs that start or wait for Approval.
Codex can use `readOnly` for direct project inspection. Desktop declines permission requests in this mode.
A private or read-only Run returns empty branch and worktree strings.
Project edits use an isolated worktree. Each saved project can reuse its task branch across Runs.
Desktop keeps dirty worktrees for recovery.

Claude Code accepts `local_login` for direct Desktop chat only. The `secretEnv` object must be empty for this mode.
Desktop checks `claude auth status` and starts the official CLI without `--bare`.
The API key path keeps `--bare`. Both paths use the same permission channel.

Codex uses `account/read`, `thread/start` and `turn/start`. Antigravity uses ACP version 1.
The Desktop translates permission requests into relay events. A decision applies to one request.
See [ADR 0012](../adr/0012-interactive-agent-brain.md) for authentication and fallback.

## 2026-12-23 — Policy for permission prompts

`session.permission` has a new optional field `contained` (boolean). This change is additive.
The daemon sends `contained: true` only for Claude Code, and only when the action cannot change anything outside the Run folder:

- a sandboxed `Bash` command on macOS, with the full command in `detail`
- a file edit in the Run folder, but not in a hidden folder such as `.git`
- `WebFetch` and `WebSearch`

An absent field means that the daemon did not make this check. The server then asks the User.
The server can answer a prompt from the Bot Policy with no Approval. See [harness.md](./harness.md#approval).
The daemon starts Claude Code with `autoAllowBashIfSandboxed: false`, so each shell command makes a prompt.

## 2026-12-27 — Vendor limits

The daemon now sends `usage.snapshot` (section 7.4). The payload did not change.
Claude Code: after the last turn, the daemon sends `/usage` to the same CLI session and reads `usage_report`. After 5 seconds without an end, the daemon stops the CLI.
The answer to `/usage` never becomes a `session.event`. The result of the last turn is final, also after a stop or a timeout.
During this wait, `session.input` returns `session_not_found`, as for a finished Run.
Codex: the daemon sends `account/rateLimits/read` after sign-in and reads each `account/rateLimits/updated`.
Antigravity has no official interface, so the daemon sends nothing for it.
See [ADR 0009](../adr/0009-usage-official-interfaces-only.md#interfaces) for the sources.

## 2026-12-27 — Full action of a permission prompt

`session.permission` has three new optional fields. This change is additive.

| Field | Rule |
|---|---|
| `command` | Main text of the action, never cut: a command, a file, or an address. If the tool has none of these, it is the full input. Absent when the vendor does not report it, or when `command` and `input` together are larger than 200,000 bytes as JSON |
| `input` | JSON object with the other values of the tool call, for example the new text of a file. Sent only together with `command` |
| `folder` | Folder of the action, only when the vendor reports it and it is not the Run folder. Maximum 4096 bytes. A folder in the worktree of the Run is shown as the same folder of the project. `@bot/<sha256>/…` is a folder in the private folder of the Bot |

- Claude Code: the values come from the tool call. Claude Code does not report the folder of a command.
- Codex: `command`, `cwd`, and `networkApprovalContext` of the request. A request that is not a new command, for example `writeStdin` or a file change, has no `command`.
- Antigravity: `rawInput` of the ACP tool call, when the vendor sends it.

`detail` keeps its maximum of 4000 bytes, so an older server still works. Codex and Antigravity prompts now have it too.
An older Desktop app sends no `command`. The server then uses `detail`, and the Approval says when a part of the action can be missing.

OpenCode uses `opencode acp` with an isolated configuration on Linux and macOS.
The Desktop checks version 2.7.0 before launch and during ACP initialization.
Only direct chat with `api_key` can start a Run. The only environment Secret is `ANTHROPIC_API_KEY`.
The Desktop accepts only `once` or `reject` for each permission. Other options cancel the action.

## 2026-12-31 — Bridge versions 1 and 2

The Rust mirror is in `packages/bridge/src/protocol.rs`. The server schemas are in `packages/domain/src/bridge.ts`.

The relay sends a version 1 challenge with `protocols: [1, 2]`.
Desktop selects the highest common version. An older Desktop can select version 1.
The signature input is `duckbot-relay-vN\n<desktopId>\n<nonce>` with the selected number in place of N.
The Desktop sets both `hello.auth.v` and `hello.auth.protocol` to that number.
An unsupported protocol closes with 4426. A mismatch closes with 4400.
The relay keeps the selected version on the authenticated socket. A previous socket without a version uses version 1.

Both sides use the selected version for all subsequent application frames.
The fixed transport ping and pong keep version 1 for hibernation.
The five commands in section 6 work on both versions. Their payloads and results stay the same.
Version 1 does not provide remote access. Settings shows an update message for a connected version 1 Desktop.

Version 2 reserves these command names.

| Function | Commands |
| --- | --- |
| Remote access | `view.start`, `view.control`, `view.end`, `trust.revoke` |
| Wake | `desktop.wake` |
| Coding Agents | `agents.install`, `agents.signIn` |

The relay and Desktop refuse each reserved command with `command_disabled` on version 2.
On version 1 these names return `unknown_command`. Other unknown names return `unknown_command` on both versions.
The relay sends no refused command to Desktop. Desktop starts no action for a refused command.
Before the first remote access release, version 2 can add media setup messages and an optional session heartbeat.
These messages require the media decision and matching schemas. This change enables neither media nor remote access.

### Version 2 folder removal

Desktop advertises `canRemove: true` in the folder list. The relay remembers support while Desktop is offline.
The relay refuses removal during a Run in the folder. Otherwise it hides the folder immediately.
It sends `folders.remove` with `{ path }` and a 10 second deadline, also after reconnection.
Desktop removes only an exact entry and returns the current list. A missing entry counts as success.
The relay ignores older lists and blocks the folder until Desktop confirms removal.
Version 1 has no folder commands. Screen control and device trust stay disabled.

### Version 2 folder requests

Desktop advertises `canRequest: true` in its folder list.
The relay saves one pending request per Desktop in the Durable Object of the User.
The relay sends `folders.request` with `{ action: "show", desktopId, id, path, surface, createdAt }`.
The Surface is `web`, `mobile` or `desktop`. The time is Unix milliseconds. The ID is a new UUID.
On reconnect, the relay sends only an unexpired request. Cancellation sends `{ action: "cancel", desktopId, id }`.
Desktop checks the directory and shows its real path, source and time.
Desktop sends `folders.answer` with `{ id, allow }` on its authenticated connection.
The relay consumes a matching answer once before 24 hours pass.
For a yes, it returns `folders.request` with `{ action: "commit", desktopId, id }`.
Only a local yes or existing access can prepare a commit. A command alone cannot grant access.
Desktop checks the identity and expiry again. The command returns the folder list within 10 seconds.
A folder with inherited access carries the root path in `inheritedFrom`. Removing the root also removes inherited entries.
Errors use fixed messages. No response contains the name of an inaccessible folder.

### Version 2 Coding Agent updates

After connection and on Refresh, Desktop checks installed versions and the latest public release of each vendor.
An optional `latestVersion` in `agents.detect` identifies a newer supported release.
The relay keeps the update state and revision for each Desktop and Coding Agent.

The User selects Update in Settings. The server checks the account and the revision.
The relay reserves the Coding Agent before it waits for active Runs.
A repeated request with the same revision cannot start another update.
The relay sends `agents.update` only after the last Run ends. The deadline is 135 seconds.
The payload must contain only `agent`. Desktop checks the ID and rejects additional fields.
Desktop checks for starting and active Runs again. A new Run cannot start during the update.

| ID | Fixed command on Desktop |
| --- | --- |
| `claude-code` | `claude update` |
| `codex` | `codex update` |
| `agy` | `agy update` |
| `opencode` | `opencode upgrade 2.7.0` for earlier versions only |

Desktop uses the local executable and the clean environment. It discards the output and stops the process tree after 120 seconds.
A successful result contains only `version`, from a new version check. The version must increase.
On failure, Settings keeps the last confirmed version and shows Try again.
Duck Bot cannot undo file changes that a vendor makes before failure. Refresh reads the installed version again.
A cloud Computer uses the same fixed Claude Code and Codex commands through Instabox.
