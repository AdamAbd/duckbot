# Phase 1 — Foundation, Shared Architecture, and Single-Bot MVP

**Goal:** Each User owns one **Chief of Staff** that runs always-on in the cloud, applies all five harness components, and works on web and macOS desktop.

Phase 1 consists of three sequential milestones. Every milestone has exit criteria that must pass before the next milestone starts.

```mermaid
flowchart LR
  M1[M1 Foundation] --> M2[M2 Harness] --> M3[M3 Computer & Coding Agents]
```

---

## M1 — Foundation

**Outcome:** A new User signs up, enters a BYOK Key, and chats with the Chief of Staff on web and desktop using the Rich Chat Composer.

### Scope

| Area | Work |
|---|---|
| Monorepo | Set up `vp` (1.9.x) with pnpm workspaces, `apps/*` and `packages/*` ([monorepo.md](../architecture/monorepo.md)), and CI checks (`vp check`, `vp test`) |
| Design system | Build `packages/tokens` from the Duck Bot Figma library and `packages/ui` with `.web`/`.native` files, shadcn 4.x (explicit Radix preset: `radix-nova` and `radix-rhea`), and `cn` |
| Web | Run TanStack Start on Cloudflare Workers with TanStack Router, Query, Form, Vite DevTools (experimental, pinned), and TanStack Devtools |
| Desktop | Bundle the same SPA inside Tauri 2 with bearer auth stored via the Rust `keyring` crate and an unsigned (ad-hoc signed) macOS build for personal use; paid Apple signing, notarization, and auto-update deferred |
| Auth | Configure Better Auth with email and password plus GitHub OAuth (already provisioned). Use cookies on web and bearer tokens on desktop |
| Data | Configure D1 with Drizzle ORM (`packages/db`) and Cloudflare KV (vendor policy flags) on the Paid Cloudflare account. Add initial migrations for User and Bot |
| Bot runtime | Build `BotAgent` DO on the base `Agent` class (`agents` SDK) with the `@tanstack/ai` `chat()` loop, `useChat`, and `interrupts`/`resolveInterrupt` ([ADR 0002](../adr/0002-agents-sdk-host-tanstack-ai-loop.md)) |
| Model | Route BYOK Keys (Anthropic, OpenAI, Google, OpenRouter) through Cloudflare AI Gateway and store them in built-in Vault |
| Composer | Build Tiptap 3.x with auto-markdown, shortcuts, and `@`/`$` triggers (full item catalogs follow in M2 and M3). Render messages with `@tanstack/markdown` and `shadcn/typeset` (`typeset-chat`) |
| Quality | Add `react-doctor` (`oxlint-plugin-react-doctor`), `emulate` (`@emulators/ai`) for CI Model simulation, and an echo Model for E2E tests |
| Observability | Enable Cloudflare Workers Logs and Observability plus AI Gateway logs during M1; provision Better Stack (logs, uptime, and alerts) once Phase 1 finishes |

### Exit Criteria

- [ ] A new User signs up, enters a BYOK Key, and receives streamed replies from the Chief of Staff on web and on a local ad-hoc signed macOS Desktop build.
- [ ] The same conversation stays synchronized in real time between web and Desktop.
- [ ] The Composer passes the auto-markdown and shortcut checklist in [harness.md](../architecture/harness.md#2-channels-to-surface).
- [ ] CI passes: `vp check`, `vp test`, E2E tests with `emulate`, and `react-doctor`.
- [ ] Automated scrubbing tests confirm that no chat text reaches Cloudflare Workers Logs or Better Stack (wired at Phase 1 completion).

---

## M2 — Harness

**Outcome:** The Chief of Staff works proactively. It remembers the User, acts on schedules and events, uses Apps and Skills, and requests Approval correctly.

### Scope

| Component | Work |
|---|---|
| **Memory** | Implement Profile, Activity Log, Long-term Memory (Vectorize), the `remember` tool, **Dreaming** (03:00 local time), and Memory Changelog with undo |
| **Proactivity** | Implement Routine (cron plus IANA timezone, DST-safe), Trigger (Composio Triggers), Heartbeat (every 4 hours, quiet hours 22:00–07:00), and daily Run budgets |
| | Build **Desk** and push notifications (Web Push and native Desktop notifications) |
| | Build **Task** list: the Chief of Staff creates, updates, and closes Tasks |
| **Tools** | Connect Apps through Composio BYOK (Tool Router v3.1, per-User session, `find_app_tools` and `use_app_tool`, destructive blocking via `tools`/`tags`) and custom HTTPS MCP servers |
| | Build Skills: install from GitHub or `skills.sh`, show a review screen before install, pin commit SHA, store in R2, and invoke with `$` (Skill scripts activate in M3) |
| **Permissions** | Enforce Action Class tool allowlist, Policy (3 presets plus overrides), server-rendered Approval from `ApprovalStore` (`interrupts`/`resolveInterrupt`; chat cards when online, Desk queue for background Runs, 24-hour expiry), and loop guards |
| **Vault** | Implement built-in Vault (`UserHub` DO plus Secrets Store master key) and User-owned Infisical (REST v4 plus Agent Vault proxy with HTTP session logs enabled, no Database or SSH services, and output redaction), plus `request_secret` cards |
| Composer | Enable `@` suggestions for Apps, files, and Memory, and `$` suggestions for Skills |

### Exit Criteria

- [ ] A 07:00 morning summary Routine runs at exactly 07:00 in the User timezone, including across DST transitions (verified with a fake clock).
- [ ] Dreaming updates Long-term Memory from daily activity, and the User can undo every change in Memory Changelog.
- [ ] A `send` action during a background Run creates a pending Approval in Desk. After the User approves it, exactly that one action runs.
- [ ] The User cannot set `spend` or `destructive` to permanent `Allow`.
- [ ] Canary Secret tests confirm that no Secret value enters Model context or logs.
- [ ] The User installs a Skill from GitHub through the review screen and invokes it with `$`.
- [ ] Gmail and Calendar work end to end using the User's Composio BYOK Key.

---

## M3 — Computer and Coding Agents

**Outcome:** A Bot runs terminal commands, Skill scripts, and Coding Agents on the Desktop or Computer of the User, including during scheduled Runs.

### Scope

| Area | Work |
|---|---|
| **Computer** | Integrate Instabox via BYOK Key: create or attach one Computer per User, auto-pause (30-minute default), per-Bot working directory, and per-Run Secret injection (Infisical Agent Vault proxy and Instabox Org Secrets) |
| **Bridge** | Embed the Rust daemon in Tauri (tray, launch at login, `keyring` Keychain), Ed25519 Pairing, `DesktopRelay` DO, and outbound WebSocket ([bridge.md](../architecture/bridge.md), [ADR 0003](../adr/0003-desktop-bridge-via-cloud-relay.md)) |
| **Coding Agents** | Support Claude Code (`claude -p --output-format stream-json`), Codex (`codex app-server` and `codex exec`), and agy (ACP or `agy -p`), including installation and login detection |
| | Support Coding Agents both as a **Brain** (`@claude-code`) and as a delegation tool. Forward Coding Agent permission prompts into Duck Bot Approvals |
| **Scheduled Coding Agents** | Run the scheduler in `BotAgent` DO with per-vendor KV policy (BYOK API key default for Claude Code and Codex; Business/Enterprise Codex personal access token option; local Desktop allowed for `agy`), Computer or Desktop execution, and Missed Run plus Catch-up ([analysis](../analysis/scheduled-coding-agents.md), [ADR 0005](../adr/0005-scheduled-coding-agents-cloud-scheduler.md)) |
| Isolation | Enforce one git worktree per Run, native CLI sandbox mode, local directory allowlist, timeout and cost budget, web and tray kill switch (5 seconds maximum), and branch or pull request output only |
| Skills | Activate Skill scripts (always Action Class `execute`, restricted to Computer or Desktop) |
| Composer | Add `@claude-code`, `@codex`, and `@agy` suggestions |

### Exit Criteria

- [ ] From a mobile web browser, the User starts a Claude Code session on a paired laptop and views live streamed output.
- [ ] A scheduled Coding Agent Routine (BYOK default for Claude Code and Codex, or local `agy` when the laptop is awake) runs in isolation and opens a branch or pull request.
- [ ] When the Desktop sleeps or goes offline, the Routine falls back to Computer (when BYOK is configured) or records a Missed Run in Desk and follows Catch-up.
- [ ] Security audit confirms that Duck Bot never reads or stores Coding Agent login tokens.
- [ ] The kill switch stops an active Run within 5 seconds.
- [ ] Setting a vendor policy flag in KV to `blocked` stops new Runs immediately without a deploy.

---

## Out of Scope for Phase 1

Mobile, multi-Bot, Group, Channel, Kanban, email, theme presets, OpenUI production rollout, paid Apple Developer signing and notarization, Windows and Linux desktop builds, browser automation, managed credits, and multi-user accounts.

## Lessons Applied from `twibbot/app`

| `twibbot/app` | Duck Bot |
|---|---|
| Routines run in UTC only | Store IANA timezone per User and Routine; schedule as absolute timestamps |
| Background `Ask` actions fail immediately | Queue background Approvals in Desk while the Run waits |
| No Memory consolidation | Dreaming plus Memory Changelog with undo |
| 4,700-line `bot-agent.ts` and 71 KB `AGENTS.md` | Split `packages/harness` by component and keep one concise `AGENTS.md` per app |
| HTTP and NDJSON transport only | Persistent WebSocket to `BotAgent` DO across all Surfaces |
| Separate `connect` CLI | Embedded Rust daemon inside Tauri |
| `agy` blocked | `agy` allowed under current Terms §6 (headless and ACP) |
| Operator-owned Composio key | User-owned BYOK Composio key |
| Minimal live service verification | Every milestone exit checklist includes live manual service verification |
