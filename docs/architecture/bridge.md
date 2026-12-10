# Web-to-Desktop Bridge

When the User installs the Desktop application, local Coding Agents become accessible from every Surface (web, Desktop, and mobile in Phase 2). The Bridge uses a **cloud Durable Object relay** instead of localhost HTTP ([ADR 0003](../adr/0003-desktop-bridge-via-cloud-relay.md)).

## Why Not Localhost

| Option | Problem |
|---|---|
| Web calls `http://127.0.0.1:port` | Chrome 142+ prompts for Local Network Access on loopback fetches (Chrome 145 splits local-network and loopback permissions). CORS applies, and on mobile `127.0.0.1` points to the phone |
| Deep link `duckbot://` only | Launches the app but provides no bidirectional streaming channel |
| **Cloud DO Relay (Selected)** | The Desktop opens an outbound WebSocket, traverses NAT and firewalls, and works from any device |

Deep links (`duckbot://`) still support "Open in Duck Bot Desktop" and Pairing handoff, never data streaming.

## Components

```mermaid
flowchart LR
  WEB[Web / Mobile] -->|Command + WS| BOT[(BotAgent DO)]
  BOT -->|Dispatch command| REL[(DesktopRelay DO)]
  REL <-->|Outbound WS<br/>authenticated by device key| DMN[Rust Daemon<br/>in Tauri]
  DMN -->|Spawn official binary| CA[Claude Code / Codex / agy]
  CA -->|Stream events| DMN
```

- **Rust Daemon:** Lives inside `apps/desktop/src-tauri/`. It runs in the system tray, starts at login, stays active when the window closes, and spawns Coding Agent binaries.
- **`DesktopRelay` DO:** One DO per paired Desktop (displayed by device name such as `MacBook Pro` under Settings `Computers` -> `Desktops`). It queues commands and streams events back to `BotAgent` DO.
- **`BotAgent` DO:** The only component allowed to send commands to a Desktop. Surfaces never talk directly to a Desktop, so Policy and Approval always apply.

## Pairing Flow

1. The User signs in on the Desktop app. The Rust daemon generates an **Ed25519 key pair** and stores the private key in the macOS Keychain via the Rust `keyring` crate.
2. The daemon requests a short-lived, single-use **8-character Pairing code** (valid for 10 minutes, rate-limited per User).
3. The User confirms the code on web. The server binds `desktopId` and the public key to the User and stores only hashes in D1.
4. Every subsequent WebSocket connection authenticates by signing a server challenge nonce with the device private key.
5. If the User revokes a Desktop on web, `DesktopRelay` drops the connection immediately and rejects reconnects.

Signing in on Desktop already proves User identity. Steps 2 and 3 can complete automatically for the current machine, keeping the 8-character code as fallback.

## Closed Command Protocol

Commands from `DesktopRelay` to the daemon come from a **closed allowlist**. No arbitrary shell execution exists.

| Command | Payload and Behavior |
|---|---|
| `agents.detect` | Report installed Coding Agents, versions, and login status (never read vendor tokens) |
| `session.start` | `{agent, projectDir, prompt, mode, runId, budget}`: create a git worktree and spawn the official binary |
| `session.input` | Send follow-up input or an Approval decision to an active session |
| `session.cancel` | Stop an active session immediately (kill switch) |
| `projects.list` | Return directories in the local User allowlist |

- **Desktop-only folder allowlist:** Every paired Desktop starts at `No access`. `projectDir` must exist in the local allowlist configured by the User **strictly inside the Desktop app**, never from the cloud or web. On the web, the folder list is read-only, and Bot Panel `Computer` picks only from folders already allowed in Desktop.
- **Session events:** The daemon streams `session.event` (text, tool calls, diffs), `session.permission` (Duck Bot Approval), and `session.done` (branch or pull request, summary) to `BotAgent` DO.
- **Coding Agent Approvals:** `session.permission` renders as an Approval with Action Class `execute` for one call only (never "approve for session"). `Deny` maps to Claude Code `deny` (Claude Code docs) and Codex `decline` (Codex app-server protocol). `Stop` maps to Codex `cancel`.
- **Usage snapshots:** During active interactive sessions, the daemon forwards numeric vendor limits from official interfaces (such as Claude Code statusline JSON). It never sends login tokens ([ADR 0009](../adr/0009-usage-official-interfaces-only.md)).

## Invoking Coding Agents

Duck Bot always runs **official, unmodified vendor binaries** as tools ([ADR 0010](../adr/0010-coding-agent-is-tool-never-brain.md)) using the User's own authentication. Duck Bot never reads, copies, or transmits Coding Agent login tokens.

| Coding Agent | Invocation | Notes |
|---|---|---|
| **Claude Code** | `claude -p --output-format stream-json` plus `--permission-mode` and tool allowlist | Never use Claude Agent SDK with a subscription login. Interactive: User login. Scheduled: default BYOK `ANTHROPIC_API_KEY` |
| **Codex** | `codex app-server` (interactive) or `codex exec` (Run) plus `--sandbox workspace-write` | Interactive: Codex-managed ChatGPT sign-in or API key. Scheduled: default `OPENAI_API_KEY` or `CODEX_API_KEY` (Business/Enterprise: Codex personal access token) |
| **Antigravity (`agy`)** | ACP or headless `agy -p` | Terms §6 and FAQ permit unmodified harness wrapping (interactive and scheduled on Desktop). Raw Model proxying is prohibited |

Use ACP where supported; otherwise use the vendor's documented headless interface. Scheduled vendor eligibility lives in Cloudflare KV ([analysis](../analysis/scheduled-coding-agents.md)).

## Security Controls

- **Per-Run isolation:**
  - Every Run runs in its own git worktree.
  - Every Coding Agent runs with its native sandbox mode enabled.
  - Child processes never inherit the User shell environment; Secrets inject per Run from Vault.
- **Output rules:** Output is always a branch or pull request. The daemon blocks pushes to the default branch.
- **Kill switch:** Available on web (`session.cancel`) and locally in the tray menu ("Stop all"). Target stop time: 5 seconds or less.
- **User awareness:** The tray icon shows active sessions. Native Desktop notifications announce every remote-started Run. The User cannot turn off `Run started on a Desktop` in Settings `Account` -> `Notifications`.
- **Tauri capabilities:** Restricted in `src-tauri/capabilities/*.json` to explicit commands only. Shell permissions allow only approved Coding Agent binaries and `git` with strict argument validation.

## What Is Protected

Duck Bot does not provide end-to-end encryption. `BotAgent` DO and `DesktopRelay` DO can read command payloads, prompts, and streamed session output that pass through the cloud. Per-Run Secrets for Desktop Runs and unredacted Coding Agent output also pass through `DesktopRelay` DO. The harness redacts Secret values in `BotAgent` DO before storage or display.

Duck Bot protects Bridge data in these ways:

- **Transport encryption:** Web, Desktop, and mobile Surfaces must connect to the Worker over HTTPS and WSS. The Desktop daemon must connect to `DesktopRelay` DO over WSS only.
- **Closed command protocol:** The daemon accepts only allowlisted commands and folders that the User allows in the Desktop app.
- **Device authentication:** Each Desktop authenticates its outbound WebSocket with an Ed25519 private key stored in the macOS Keychain via Rust `keyring`.
- **Vault Secret isolation:** Built-in Vault encrypts Secrets at rest in `UserHub` DO SQLite using a master key in Cloudflare Secrets Store. Secret values never enter prompts, chat messages, Memory, or logs, and the harness redacts them from tool output.
- **Local Coding Agent logins:** The Bridge never reads, copies, or transmits Coding Agent login tokens from the Desktop.
