# Phase 1 — Foundation, Shared Architecture, and Single-Bot MVP

**Goal:** Each User owns one **Chief of Staff** that runs always-on in the cloud. It applies all five harness components on web and macOS Desktop.

Phase 1 consists of three sequential milestones. Every milestone has exit criteria that must pass before the next milestone starts.

```mermaid
flowchart LR
  M1[M1 Foundation] --> M2[M2 Harness] --> M3[M3 Computer & Coding Agents]
```

---

## M1 — Foundation

**Outcome:** A new User signs up and saves a Model BYOK Key in chat. They chat with the Chief of Staff on web and Desktop using the Composer.

### Scope

| Area | Work |
|---|---|
| Monorepo | Set up `vp` (1.9.x) with pnpm workspaces, `apps/*` and `packages/*` ([monorepo.md](../architecture/monorepo.md)), and CI checks (`vp check`, `vp test`) |
| Design system | Build `packages/tokens` from Figma `Duck Bot Components` and `packages/ui` with `.web`/`.native` files, shadcn 4.x (`radix-nova` for UI, `radix-rhea` for chat), and `cn`. Override shadcn text-size defaults in `packages/ui` to enforce 14 / 12 / 24 (`Button sm`, `DialogTitle`, `DrawerTitle`, `SelectLabel`, `SidebarGroupLabel`, Sonner). Render static `duckvatar` sticker avatars |
| Shell & UX | Build the Rail (`Chats`, `Desk`, `Tasks`, `Routines`, Usage Ring, Settings, User avatar with **User Menu**), Contacts Panel, Quiet-pill Top Bar, and Composer. The User Menu shows the User name, email, `Account`, `Notifications`, and `Log out`. Add global Settings Modal, Bot Panel, and split Auth layout with Brand Panel ([routes.md](../architecture/routes.md)). Enforce three layout exceptions: one 400 px right panel, 640 px Mention/Skill pickers (`B4`, `B5`), and up to 3 Suggestion Chips. Small menus (Desk filters, User Menu) use 288 px. Use hand-coded native components for Choice List and Form cards (`A2`, `B2`, `B3`, `E2`); OpenUI stays in Phase 2 (M4) |
| Onboarding | Use chat-first onboarding across `A1` Sign up, `A2` How should I think?, `A3` Enter key, and `A4` Key saved. `A3` uses a masked `request_secret` card, so the Model BYOK Key goes directly to Vault and never enters chat messages. Require a Model BYOK Key in `A2` and end at `A4` Key saved with three Suggestion Chips. The "Connect email & calendar" Suggestion Chip on `A4` appears from M2 (hidden in M1). It opens an inline masked `request_secret` card in chat (`A5`) for the Composio BYOK Key, then continues to `A6` Sign in to Google. It does not route to Settings; Settings `Apps` manages Apps later. A Coding Agent is never a Bot Brain ([ADR 0010](../adr/0010-coding-agent-is-tool-never-brain.md)). Start new Bots in read-only first look with Simple Mode default and Advanced Mode on demand |
| Web | Run TanStack Start on Cloudflare Workers with TanStack Router, Query, Form, Vite DevTools (pinned), and TanStack Devtools |
| Desktop | Bundle the web SPA in Tauri 2. Store bearer tokens via Rust `keyring`. Ship ad-hoc signed macOS builds; defer paid Apple signing |
| Auth | Configure Better Auth with email, password, Google OAuth, and GitHub OAuth. Use cookies on web and bearer tokens on Desktop |
| Data | Configure D1 with Drizzle ORM (`packages/db`) and Cloudflare KV on the Paid Cloudflare account. Add User and Bot migrations |
| Bot runtime | Build `BotAgent` DO on base `Agent` (`agents` 0.35.x) with `@tanstack/ai` 1.12.x `chat()`, hibernatable WebSocket (`decodeWsFrame`/`encodeWsFrame`), and `useChat` ([ADR 0002](../adr/0002-agents-sdk-host-tanstack-ai-loop.md)) |
| Model, Usage & Vault v1 | Implement built-in Vault (`UserHub` DO + Secrets Store master key) for BYOK Keys. Route Model calls through Cloudflare AI Gateway with `Main Model`, `Background Model`, and `Backup Model` slots plus `Effort` (global defaults and per-Bot overrides). Build the host-plus-header bound masked `request_secret` card and use it for the Model BYOK Key on `A3`. Add vendor management and the two-part Usage view ([ADR 0009](../adr/0009-usage-official-interfaces-only.md)) |
| Composer | Build Tiptap 3.x inside the Quiet-pill Composer with auto-markdown, shortcuts, and trigger UI only (`+`, `@`, `/`). Render messages with `@tanstack/markdown/react` and `shadcn/typeset` |
| Chat | Build chat components from shadcn AI Elements with a TanStack AI mapping layer ([ADR 0011](../adr/0011-chat-components-shadcn-ai-elements.md)). Apply the chat UX in [chat.md](../architecture/chat.md): grey Bot bubbles, one Worked Trace per turn, steer while working, round Stop button, `Copy` and `Retry` on Bot replies, and edit on the last User message |
| Quality | Enable `oxlint-plugin-react-doctor` (`--no-telemetry --no-supply-chain` in CI), `fakeText()` for unit tests, and `emulate` (`@emulators/ai`) for E2E. Ship zero third-party analytics SDKs |
| Observability | Enable Cloudflare Workers Logs and AI Gateway logs in M1. Provision Better Stack when Phase 1 finishes |

### Exit Criteria

- [ ] A new User signs up, saves a Model BYOK Key in built-in Vault, and streams replies on web and ad-hoc macOS Desktop.
- [ ] The same conversation stays synchronized in real time between web and Desktop.
- [ ] The Composer passes the auto-markdown and shortcut checklist in [harness.md](../architecture/harness.md#composer).
- [ ] An Approval card shows "Approved" only after server `ApprovalStore` confirms the decision ([ADR 0011](../adr/0011-chat-components-shadcn-ai-elements.md)).
- [ ] CI passes: `vp check`, `vp test`, E2E tests with `emulate`, and `react-doctor`.
- [ ] Scrubbing tests confirm that no chat text enters Cloudflare Workers Logs or Better Stack.

---

## M2 — Harness

**Outcome:** The Chief of Staff works proactively. It remembers the User, acts on schedules and Triggers, uses Apps and Skills, and requests Approval correctly.

### Scope

| Component | Work |
|---|---|
| **Memory** | Implement Profile, Profile Proposals, Activity Log, Long-term Memory (Vectorize), `remember`, **Dreaming** (03:00 local time), and Memory Changelog with one-click undo plus JSON and Markdown export |
| **Proactivity** | Implement Routine (schedule expression + IANA timezone, DST-safe, Watch-before-wake, chat-only creation/edit/pause, and read-only week-strip agenda in `/routines`). Add Trigger (signed Composio Triggers), Heartbeat (every 4 hours, quiet hours 22:00–07:00), `mark_reported`, and daily Run budgets |
| | Build **Desk** (`/desk`) with `Needs you` and `Done while you were away` plus Bot and Type filters. Phase 1 supports seven Desk types (`approval`, `secret-request`, `missed-run`, `profile-proposal`, `usage-warning`, `routine`, `dreaming`). Add Activity Milestone Timelines, notifications (Web Push, Desktop native, in-app toast), and Settings `Account` -> `Notifications` ([harness.md](../architecture/harness.md#notifications)). Phase 1 Desktop notifications have no action buttons. A click opens the Desktop app, and the tray menu keeps the kill switch. Ask for browser notification permission only when the first `Needs you` item arrives, never at sign-up |
| | Build **Task** List (`/tasks`): the Chief of Staff creates, updates, and closes Tasks |
| **Tools** | Connect Apps via Composio BYOK (Tool Router v3.1, `find_app_tools`, `use_app_tool`, destructive blocking via `tools`/`tags`) and custom HTTPS MCP. Show deterministic error badges on the `Worked` trace row if any tool fails |
| | Build Skills: install from GitHub or `skills.sh`, review files before install or update, pin commit SHA in R2, and invoke with `/` |
| **Permissions** | Enforce Action Class allowlist (`spend` and `destructive` default to `Ask`, never permanent `Allow`) and loop guards. Support Policy presets (*Ask for changes*, *Act freely* with optional Background Model Auto-Review, *Ask everything*). Render risky Approvals and Profile Proposals from server `ApprovalStore` (`useChat` `interrupts`/`resolveInterrupts`, narrowed on `kind`; 24h Desk queue) |
| **Vault v2** | Add User-owned Infisical backend (REST v4 plus Agent Vault proxy, HTTP metadata logs enabled, no DB/SSH, output redaction). Extend `request_secret` cards to App and tool Secrets, and add them to Desk |
| Composer | Enable `@` suggestions for Apps and `/` suggestions for Skills |

### Exit Criteria

- [ ] A 07:00 morning summary Routine runs at exactly 07:00 in the User timezone, including across DST transitions (verified with a fake clock).
- [ ] Dreaming updates Long-term Memory from daily activity, and the User can undo every change in Memory Changelog.
- [ ] A `send` action during a background Run creates a pending Approval in Desk. After the User approves it, exactly that one action runs.
- [ ] The User cannot set `spend` or `destructive` to permanent `Allow`.
- [ ] Canary Secret tests confirm that no Secret value enters Model prompts or logs.
- [ ] The User installs a Skill from GitHub through the review screen and invokes it with `/`.
- [ ] Gmail and Calendar work end to end using the User's Composio BYOK Key.

---

## M3 — Computer and Coding Agents

**Outcome:** A Bot runs terminal commands, Skill scripts, and Coding Agents on the Desktop or Computer of the User, including during scheduled Runs.

### Scope

| Area | Work |
|---|---|
| **Computer** | Integrate Instabox via BYOK Key to create or attach one Computer per User with 30-minute default auto-pause. Isolate per-Bot working directories and inject per-Run Secrets (Infisical Agent Vault proxy and Instabox Org Secrets) |
| **Bridge** | Embed the Rust daemon in Tauri (tray, launch at login, `keyring` Keychain) with `DesktopRelay` DO and outbound WebSocket ([bridge.md](../architecture/bridge.md), [ADR 0003](../adr/0003-desktop-bridge-via-cloud-relay.md)). Implement Ed25519 Pairing starting at `No access`. Users allow folders strictly inside the Desktop app while web shows a read-only list |
| **Coding Agents** | Support Claude Code (`claude -p --output-format stream-json`), Codex (`codex app-server` and `codex exec`), and Antigravity (`agy` via ACP or `agy -p`). Include installation and login detection. Show Coding Agent, auth source, Desktop or Computer, and git worktree metadata on every Run |
| | Invoke Coding Agents strictly as **tools** delegated by a Bot, never as a Bot Brain ([ADR 0010](../adr/0010-coding-agent-is-tool-never-brain.md)). Forward Coding Agent permission prompts into Duck Bot Approvals |
| **Scheduled Coding Agents** | Run the scheduler in `BotAgent` DO with per-vendor KV policy ([analysis](../analysis/scheduled-coding-agents.md), [ADR 0005](../adr/0005-scheduled-coding-agents-cloud-scheduler.md)). Default Claude Code and Codex to BYOK API keys (or Business/Enterprise Codex personal access token), and allow local Desktop for `agy`. Support Computer or Desktop execution plus Missed Run and Catch-up |
| Isolation | Enforce one git worktree per Run, native sandbox mode, local directory allowlist, and timeout plus Run budgets. Provide web and tray kill switches (5 seconds maximum) and allow branch or pull request output only |
| Skills | Activate Skill scripts (always Action Class `execute`, restricted to Computer or Desktop) |

### Exit Criteria

- [ ] From a mobile web browser, the User asks the Chief of Staff to run Claude Code as a tool on a paired Desktop. The User views live streamed output and can stop the Run.
- [ ] A scheduled Routine runs in isolation and opens a branch or pull request. Claude Code and Codex use BYOK by default; `agy` runs locally when awake.
- [ ] If the Desktop sleeps or goes offline, the Routine falls back to Computer or records a Missed Run with Catch-up.
- [ ] Security audit confirms that Duck Bot never reads or stores Coding Agent login tokens.
- [ ] The kill switch stops an active Run within 5 seconds.
- [ ] Setting a KV vendor flag to `blocked` stops new Runs immediately without a deploy.

---

## Out of Scope for Phase 1

Out of scope for Phase 1: mobile, multi-Bot, Group, Channel, Kanban, email, Theme (no Theme row in Account), dark mode, and animated `duckvatar` avatars. OpenUI stays in Phase 2 (M4). Paid Apple signing, Desktop notification action buttons, Windows and Linux Desktop builds, browser automation, managed credits, and multi-user accounts also wait for later phases.

## Lessons Applied from `twibbot/app`

| `twibbot/app` | Duck Bot |
|---|---|
| Routines run in UTC only | Store IANA timezone per User and Routine; schedule as absolute timestamps |
| Background `Ask` actions fail immediately | Queue background Approvals in Desk while the Run waits |
| No Dreaming | Dreaming plus Memory Changelog with undo |
| 4,700-line `bot-agent.ts` and 71 KB `AGENTS.md` | Split `packages/harness` by component and keep one concise `AGENTS.md` per app |
| HTTP and NDJSON transport only | Persistent WebSocket to `BotAgent` DO across all Surfaces |
| Separate `connect` binary | Embedded Rust daemon inside Tauri |
| `agy` blocked | `agy` allowed under Terms §6 (headless and ACP) |
| Operator-owned Composio key | User-owned BYOK Composio key |
| Minimal live service verification | Every milestone exit checklist includes live manual service verification |
