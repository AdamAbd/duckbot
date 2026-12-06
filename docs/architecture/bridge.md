# Web-to-Desktop Bridge

When the User installs the Desktop application, local Coding Agents become accessible from every Surface (web, desktop, and mobile in Phase 2). The Bridge uses a **cloud Durable Object relay** instead of localhost HTTP ([ADR 0003](../adr/0003-desktop-bridge-via-cloud-relay.md)).

## Why Not Localhost

| Option | Problem |
|---|---|
| Web calls `http://127.0.0.1:port` | Chrome 142+ triggers a Local Network Access permission prompt for public HTTPS fetches to loopback (Chrome 145 splits local-network and loopback permissions), CORS still applies, and on mobile `127.0.0.1` points to the phone itself |
| Deep link `duckbot://` only | Launches the app but provides no bidirectional streaming channel |
| **Cloud DO Relay (Selected)** | The Desktop opens an outbound WebSocket, traverses NAT and firewalls, and works from any device |

Deep links (`duckbot://`) still support "Open in Duck Bot Desktop" and Pairing handoff, never data streaming.

## Components

```mermaid
flowchart LR
  WEB[Web / Mobile] -->|Command + WS| BOT[(BotAgent DO)]
  BOT -->|Dispatch command| REL[(DesktopRelay DO)]
  REL <-->|Outbound WS<br/>signed by device key| DMN[Rust Daemon<br/>in Tauri]
  DMN -->|Spawn official binary| CA[Claude Code / Codex / agy]
  CA -->|Stream events| DMN
```

- **Rust Daemon:** Lives inside `apps/desktop/src-tauri/`. It runs in the system tray, starts at login, stays active when the window closes, and spawns Coding Agent binaries.
- **`DesktopRelay` DO:** One DO per paired Desktop. It queues commands and streams events back to `BotAgent` DO.
- **`BotAgent` DO:** The only component allowed to send commands to a Desktop. Surfaces never talk directly to a Desktop, so Policy and Approval always apply.

## Pairing Flow

1. The User signs in on the Desktop app. The Rust daemon generates an **Ed25519 key pair** and stores the private key in the macOS Keychain via the Rust `keyring` crate (Tauri 2 has no official Keychain plugin; `plugin-stronghold` is an encrypted-file alternative).
2. The daemon requests a short-lived, single-use **8-character Pairing code** (rate-limited per User).
3. The User confirms the code on web. The server binds `desktopId` and the public key to the User and stores only hashes in D1.
4. Every subsequent WebSocket connection authenticates by signing a server challenge nonce with the device private key.
5. If the User revokes a Desktop on web, `DesktopRelay` drops the connection immediately and rejects reconnects.

Because signing in on Desktop already proves User identity, steps 2 and 3 can complete automatically for "this computer", with the manual 8-character code kept as fallback.

## Closed Command Protocol

Commands from `DesktopRelay` to the daemon come from a **closed allowlist**. No arbitrary shell execution exists.

| Command | Payload and Behavior |
|---|---|
| `agents.detect` | Report installed Coding Agents, versions, and login status (never read vendor tokens) |
| `session.start` | `{agent, projectDir, prompt, mode, runId, budget}`: create a git worktree and spawn the official binary |
| `session.input` | Send follow-up input or an Approval decision to an active session |
| `session.cancel` | Stop an active session immediately (kill switch) |
| `projects.list` | Return directories in the local User allowlist |

- `projectDir` must exist in the local allowlist configured by the User **inside the Desktop app**, never from the cloud. Even a compromised cloud account cannot instruct the Desktop to access unlisted directories.
- Events sent from the daemon back to `BotAgent` DO: `session.event` (text, tool calls, diffs), `session.permission` (converted into a Duck Bot Approval), and `session.done` (branch or pull request, summary, cost).

## Invoking Coding Agents

Duck Bot always runs **official, unmodified vendor binaries** using the User's own authentication. Duck Bot never reads, copies, or transmits Coding Agent login tokens.

| Coding Agent | Invocation | Notes |
|---|---|---|
| **Claude Code** | `claude -p --output-format stream-json` plus `--permission-mode` and tool allowlist | Never use Claude Agent SDK with a subscription login. Interactive: User login. Scheduled: default BYOK `ANTHROPIC_API_KEY` |
| **Codex** | `codex app-server` (interactive) or `codex exec` (Run) plus `--sandbox workspace-write` | Interactive: Codex-managed ChatGPT sign-in or API key. Scheduled: default `OPENAI_API_KEY` or `CODEX_API_KEY` (Business/Enterprise: Codex personal access token) |
| **agy** (Antigravity CLI) | ACP or headless `agy -p` | Terms §6 and FAQ permit unmodified harness wrapping (interactive and scheduled on Desktop). Raw Model proxying is prohibited |

Use ACP where supported; otherwise use the vendor's documented headless interface. Scheduled vendor eligibility lives in Cloudflare KV ([analysis](../analysis/scheduled-coding-agents.md)).

## Security Controls

- **Per-Run isolation:**
  - Every Run executes in its own git worktree.
  - Every Coding Agent runs with its native sandbox mode enabled.
  - Child processes never inherit the User shell environment; Secrets inject per Run from Vault.
- **Output rules:** Output is always a branch or pull request. The daemon blocks pushes to the default branch.
- **Kill switch:** Available on web (`session.cancel`) and locally in the tray menu ("Stop all"). Target stop time: 5 seconds or less.
- **User awareness:** The tray icon shows active sessions. Native desktop notifications announce every remote-started Run.
- **Tauri capabilities:** Restricted in `src-tauri/capabilities/*.json` to explicit commands only. Shell permissions allow only approved Coding Agent binaries and `git` with strict argument validation.
