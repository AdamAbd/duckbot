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

- **Rust daemon** — The `duckbot-bridge` crate in `packages/bridge` handles Pairing, folder access, relay connections, and Coding Agent Runs.
- **Desktop adapter** — `apps/desktop/src-tauri/src/bridge/mod.rs` connects the daemon to Tauri. It supplies Keychain access, storage paths, and notifications. The daemon stays active when the window closes.
- **`DesktopRelay` DO:** One DO per User. Each paired Desktop has its own connection for commands and [Desk alerts](bridge-protocol.md#desktop-alerts). It queues commands and streams events back to `BotAgent` DO.
- **`BotAgent` DO:** It sends Run commands. Settings can also reduce access through DesktopRelay. Surfaces never talk directly to a Desktop, so Policy and Approval always apply.

## Pairing Flow

1. The User signs in on the Desktop app. The Rust daemon generates an **Ed25519 key pair** and stores the private key in the macOS Keychain via the Rust `keyring` crate.
2. The daemon requests a short-lived, single-use **8-character Pairing code** (valid for 10 minutes; 5 wrong codes per User in 10 minutes).
3. The User confirms the code on web. The server binds `desktopId` and the public key to the User and stores only hashes in D1.
4. Every subsequent WebSocket connection authenticates by signing a server challenge nonce with the device private key.
5. If the User revokes a Desktop on web, `DesktopRelay` drops the connection immediately and rejects reconnects. The old device key gives no access. An active Run never delays this ([OD-16.6](../roadmap/phase-3-cli.md#decisions)).

Signing in on Desktop already proves User identity. Steps 2 and 3 can complete automatically for the current machine, keeping the 8-character code as fallback.

### Linux server

1. Open Settings → Computers → Add a desktop → Command line → Set up.
2. Run `npx duckbot pair` in a terminal on the server. Use a trusted package.
3. Enter the HTTPS address of your Duck Bot installation. Type the code in Settings.
4. Keep the command open. After you stop it, use the same command to connect again.

The launcher runs `/usr/bin/sudo -- <absolute-binary-path> pair`, `status`, `folders` or `unpair`. Only the Linux binary needs administrator rights.
Do not run npm with sudo. Do not add a sudo rule for a package in a writable directory.
An administrator can run the binary directly.
The binary uses `/usr/sbin/useradd --system --user-group --home-dir /var/lib/duckbot --no-create-home --shell /usr/sbin/nologin duckbot-bridge`.
It uses the same command with `/nonexistent` and `duckbot-run` for Runs.
It records both account IDs and group IDs in `/var/lib/duckbot-accounts`. Only root can change this file.
It creates `/var/lib/duckbot` with mode `0700` and sets its owner to `duckbot-bridge`.
All commands check the account IDs, group IDs and directory.
The binary removes supplementary groups and switches to `duckbot-bridge` before network or key access.
It installs no sudo rule or privileged executable. The Bridge uses a separate launcher for each Run.
The service account uses its system keyring. Without a keyring, it creates the key file with mode `0600`.
Administrators can read this file. Exclude the directory from backups.

The command shows the Pairing code only on the terminal. Do not record this terminal.
Use `npx duckbot status` for the connection. Exit codes are 0 for online, 2 for offline and 1 for errors.
Use `npx duckbot unpair` to remove local keys and folders, even offline. Remove the Desktop in Settings to revoke access.
For full removal, stop the command and run these commands after Unpair.
Secure the checkouts before you delete the Run account. Linux can reuse the account number.

If setup stops early, the next command can report an incomplete setup.
Check the system account records and the paths below before removal.
If setup never created the directory, skip Unpair.
Remove only the accounts and files that you can identify as part of this installation.
Skip missing items. If you cannot verify ownership, ask the administrator for help.
After cleanup, run Pairing again.

```sh
sudo userdel duckbot-run
sudo userdel duckbot-bridge
sudo rm -r -- /var/lib/duckbot /var/lib/duckbot-accounts
sudo rmdir -- /var/lib/duckbot-runs
```

### Protected Runs on Linux

The Pairing command starts a small launcher before the Bridge drops root privileges.
Only the launcher retains root while the command runs.
It accepts connections only from the original Bridge process on a private Unix socket.
It checks both accounts and the private directory again before each start.
It creates private mount and process namespaces and mounts one folder through an open directory descriptor.
It checks the folder device and inode against the original grant.
It drops all groups and root privileges before Git or a Coding Agent starts as `duckbot-run`.
The Run has no access to the host process list, the Bridge socket or the device key.
When the namespace leader exits, Linux stops all descendants and removes the mounts.

Use Linux 5.9 or later with system programs and libraries under `/usr`.
Linux must permit private mount, IPC and PID namespaces, bind mounts, procfs and tmpfs.
The launcher uses `close_range`, `pidfd_open` and a separate session keyring when Linux supports keys.
The launcher needs permission to drop capabilities and switch accounts.
The Run uses `no_new_privs`, read-only system programs and a private temporary folder.
The launcher watches the Bridge process through a PID file descriptor. It exits when the Bridge exits.
The Run uses a private tmpfs for its root and files that programs write directly to `/tmp`.
The limit is one sixteenth of server RAM, up to 1 GiB. Each MiB permits 256 inodes.
The launcher creates a random folder under `/var/lib/duckbot-runs`. Only root can open this parent folder.
It mounts a private home folder with mode `0700`, `nodev` and `nosuid`. Caches and `TMPDIR` use this disk.
The launcher removes the folder after the Run. On restart, it removes abandoned folders and skips locked folders.
The Bridge requires 512 MiB and 1,024 available inodes on this disk when the filesystem reports inode counts.
It checks space before each Run and every 100 milliseconds. It stops Runs when free space falls below these limits.
A fast write can fill the disk between checks. Use a separate volume or a quota for a hard limit.
Linux counts up to 512 tasks for the Run account. This count includes threads from concurrent Runs.
The launcher sets no separate limit on total process memory or checkout storage.
Use service resource controls and filesystem quotas if the server needs these limits.
Reduce parallel work after a process limit error. Check temporary files and the checkout after a storage error.
The worker switches to the new root with `pivot_root` and detaches the old root.
The Coding Agent can create a nested user namespace for its native sandbox.
Install Bubblewrap and socat for Claude Code on Linux. Keep the native sandbox enabled.
The Run can reach local network services and abstract Unix sockets on the server.
Require authentication on these services. For example, do not trust every database connection from `localhost`.
Use a socket in a private directory for administrator services.
The Bridge refuses Pairing if it cannot prepare the Run environment.
Use a separate terminal while Pairing stays online.
Create a new checkout for Runs. Replace `URL` with the repository address.
Do not put credentials in the address.

```sh
sudo install -d -o duckbot-run -g duckbot-run -m 0700 /srv/duckbot-project
sudo -u duckbot-run git clone --no-local URL /srv/duckbot-project
npx duckbot folders add /srv/duckbot-project
npx duckbot folders list
```

Use a new folder for each checkout. Never run the installation command on an existing folder.
The path must be absolute. The Bridge must have search access to its parent folders.
The checkout must belong to `duckbot-run`. Keep other files and system services outside the checkout.
Keep all links to each file inside the checkout.
The Bridge counts hard links by device and inode before each Run.
The Run account must own each socket, named pipe and device in the checkout.
The Bridge reports a relative path for an unsafe entry.
The check can take up to 60 seconds when you add a folder.
At Run start, the check has 12 seconds within the 15-second relay limit.
Do not place a second checkout inside an allowed folder.
Remove a replaced folder from the list before you allow its replacement.
Select the folder in Settings → Computers. Ask a Bot to work there.
Stop all Runs in this folder before you use `npx duckbot folders remove /srv/duckbot-project`.

The Bridge changes no owner or mode of existing files.
The Run writes its branch and worktree in this checkout as `duckbot-run`.
Removal stops future access through the launcher and keeps the files.
Install Git and the official Coding Agent in `/usr/local/bin` or `/usr/bin`.
Root must own each program, its real file and all parent directories. Only root can write them.
Use Claude Code or OpenCode 2.7.0 with `ANTHROPIC_API_KEY`. Codex uses `OPENAI_API_KEY`.
Use a Vault API key. The Bot supplies it in `secretEnv` for one Run.
The Run has a temporary home folder. The Bridge does not read or copy a local login.

### Linux release check

Build on Linux x64 and arm64 with OpenSSL and the signed server release files in `packages/cli/dist`.
Run these commands from the repository root. Use an empty output path on each host.

```sh
cargo build --release --manifest-path packages/bridge/Cargo.toml --bin duckbot-bridge
node packages/cli/bridge-package.cjs "$VERSION" packages/bridge/target/release/duckbot-bridge "$OUT"
(cd "$OUT/binary" && npm pack --ignore-scripts)
(cd "$OUT/cli" && npm pack --ignore-scripts)
```

The staged CLI pins both optional packages to the same version. The CLI stays private until the owner approves release.
No install script runs. The Worker sets `DUCKBOT_CLI_RELEASED` to `off` by default in production.
Development and tests use `on`. Settings reads the value from the Computers response.
An older Worker or a missing value keeps command line setup hidden.

1. Publish both Linux native packages.
2. Publish `duckbot` at the same version.
3. Run `npm view duckbot`. Check the publisher, version and native dependencies.
4. Set `DUCKBOT_CLI_RELEASED=on` for the Worker and apply the configuration.

Set the value to `off` to hide the command again. Desktop and mobile need no new build.

## Desktop sleep

On Linux, the Bridge listens for `PrepareForSleep` from systemd-logind. It requests a delay lock to send the sleep report.
The Bridge releases the lock after the send or after one second. It reconnects on wake.
Without a report, the relay uses the [normal presence timeout](./bridge-protocol.md#8-heartbeat-and-presence).

## Computer capabilities

The Desktop reports its platform during Pairing and on each connection. The relay keeps capabilities with the authenticated connection.
A Computer reports all four capabilities as unavailable until a release adds support.
Settings and the Bot Panel keep `Open` hidden until a release adds a supported function.

The operator can set `DISABLED_COMPUTER_CAPABILITIES` to a list of names with commas between them.
Use `screenView`, `screenInput`, `terminal`, or `runOutput`. Each name disables only that function.
The switch keeps Pairing and Run history.

## Closed Command Protocol

The Rust mirror of the [frozen protocol](./bridge-protocol.md) is now in `packages/bridge/src/protocol.rs`.

Commands from `DesktopRelay` to the daemon come from a **closed allowlist**. No arbitrary shell execution exists.

| Command | Payload and Behavior |
|---|---|
| `folders.remove` | Version 2 only. Remove an allowed path without deleting files. |
| `agents.detect` | Report installed Coding Agents, versions, available updates, and login status. |
| `agents.update` | Version 2 only. [Update one installed Coding Agent](./bridge-protocol.md#version-2-coding-agent-updates) by ID after its Runs end. |
| `session.start` | `{agent, projectDir, prompt, mode, runId, budget}`: create a git worktree and spawn the official binary |
| `session.input` | Send follow-up input or an Approval decision to an active session |
| `session.cancel` | Stop an active session immediately (kill switch) |
| `projects.list` | Return directories in the local User allowlist |

- **Desktop-only folder allowlist:** Every paired Desktop starts at `No access`. `projectDir` must exist in the local allowlist that the User sets with the Desktop app or the local server command. Each Surface can remove an unused folder, and Bot Panel `Computers` picks only from folders already allowed in Desktop. Each Surface can request a folder. The User must confirm new access on that Desktop. The Linux server accepts only local additions.
- **Session events:** The daemon streams `session.event` (text, tool calls, diffs), `session.permission` (Duck Bot Approval), and `session.done` (branch or pull request, summary) to `BotAgent` DO.
- **Coding Agent Approvals:** `session.permission` follows the Bot Policy ([harness.md](./harness.md#approval)). An Approval is for one call only (never "approve for session"). Its Action Class is `execute`, or `destructive` for a command that deletes data. `Deny` maps to Claude Code `deny` (Claude Code docs) and Codex `decline` (Codex app-server protocol). `Stop` maps to Codex `cancel`.
- **Usage snapshots:** During a direct chat with the login of the CLI, the daemon sends the limits that Claude Code and Codex report through official interfaces. It sends only percentages, reset times, and the check time. It never sends login tokens ([ADR 0009](../adr/0009-usage-official-interfaces-only.md)).

## Invoking Coding Agents

Duck Bot always runs **official, unmodified vendor binaries** as tools ([ADR 0010](../adr/0010-coding-agent-is-tool-never-brain.md)) using the User's own authentication. Duck Bot never reads, copies, or transmits Coding Agent login tokens.

| Coding Agent | Invocation | Notes |
|---|---|---|
| **Claude Code** | `claude -p` | Local sign-in or an API key. Only the API key path uses `--bare` ([ADR 0012](../adr/0012-interactive-agent-brain.md)) |
| **Codex** | `codex exec` | The CLI manages Desktop sign-in |
| **OpenCode** | `opencode acp` | Desktop 2.7.0 binary only. Direct chat uses an Anthropic BYOK Key. |
| **Antigravity** | `agy -p` | Official Desktop CLI only |

Only direct chat can use a Coding Agent as the Main model. Routines use BYOK Models. See [ADR 0012](../adr/0012-interactive-agent-brain.md).


## Security Controls

- **Per-Run isolation:**
  - Every Run runs in its own git worktree.
  - Every Coding Agent runs with its native sandbox mode enabled.
  - Child processes never inherit the User shell environment; Secrets inject per Run from Vault.
- **Output rules:** Output is always a branch or pull request. The daemon blocks pushes to the default branch.
- **Kill switch:** Available on web (`session.cancel`) and locally in the tray menu (`Pause all Runs`). Target stop time: 5 seconds or less.
- **`Pause all Runs`:** It is also on Settings → `Computers` of each Surface. The answer names each computer and Bot that did not answer. If a Desktop does not answer, the server ends its Run, and the Desktop stops the process when it connects again. If the Desktop app is signed out or the server does not answer, only the local Runs stop. The message then says that cloud Runs were not paused. Stopped work does not start again.
- **User awareness:** The tray icon shows active sessions. Native Desktop notifications announce every remote-started Run. The User cannot turn off this notification in Settings → `Notifications`.
- **Tauri capabilities:** Restricted in `src-tauri/capabilities/*.json` to explicit commands only. Shell permissions allow only approved Coding Agent binaries and `git` with strict argument validation.

## What Is Protected

Duck Bot does not provide end-to-end encryption. `BotAgent` DO and `DesktopRelay` DO can read command payloads, prompts, and streamed session output that pass through the cloud. Per-Run Secrets for Desktop Runs and unredacted Coding Agent output also pass through `DesktopRelay` DO. The harness redacts Secret values in `BotAgent` DO before storage or display.

Duck Bot protects Bridge data in these ways:

- **Transport encryption:** Web, Desktop, and mobile Surfaces must connect to the Worker over HTTPS and WSS. The Desktop daemon must connect to `DesktopRelay` DO over WSS only.
- **Closed command protocol:** The daemon accepts only allowlisted commands and folders that the User allows in the Desktop app.
- **Device authentication:** Each Desktop signs a challenge with its Ed25519 device key. See [Linux server](#linux-server) for storage without a keyring. Directly after a login, the Keychain can be locked. The daemon then keeps the Pairing and tries again for about eight minutes.
- **Vault Secret isolation:** Built-in Vault encrypts Secrets at rest in `UserHub` DO SQLite using a master key in Cloudflare Secrets Store. Secret values never enter prompts, chat messages, Memory, or logs, and the harness redacts them from tool output.
- **Local Coding Agent logins:** The Bridge never reads, copies, or transmits Coding Agent login tokens from the Desktop.

## OpenCode

The User selects OpenCode 2.7.0 on a paired Linux or macOS Desktop for direct chat.
The operator must put [the policy](../../catalog/vendor-policy.opencode.json) in KV under `vendor-policy:opencode` before use.
A missing or invalid policy blocks new Runs. Scheduled Runs and local sign-ins stay blocked.

Each Run uses a temporary home and the Anthropic BYOK Key from Vault.
OpenCode runs without a sandbox. A shell command can read the key.
The Desktop asks the Policy Gate about each ACP request. It never saves a permission.
Stop ends the process group. A process that leaves the group can stay active.

## Desktop confirmation

Settings sends untrusted text to one paired Desktop. The Desktop checks the real path before it shows the question.
Only the local app can answer. The answer identifies the request and contains no path.
The Desktop checks the folder identity again before it changes access. A different folder needs another request.
The Desktop never sends a resolved path in an error.
