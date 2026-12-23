# Bot Harness

This document maps Duck Bot features across Phases 1, 2, and 3+ onto the five harness components: **Tools, Surface, Memory, Proactivity, and Permissions**.

Every Bot work turn passes through one unified pipeline, regardless of what triggered it:

```mermaid
flowchart LR
  subgraph Triggers
    U[User Message<br/>from Surface]
    R[Routine]
    T[Trigger]
    H[Heartbeat]
  end
  U & R & T & H --> DO[BotAgent DO<br/>work turn]
  DO --> M[Memory<br/>Profile + recall]
  DO --> MODEL[Brain: TanStack AI chat&#40;&#41;<br/>BYOK Model via AI Gateway]
  MODEL --> P{Policy Gate}
  P -->|Allow| TOOLS[Tools: Apps, Skills,<br/>terminal, Coding Agent]
  P -->|Ask| AP[Approval → Desk]
  P -->|Deny| X[Denied]
  TOOLS --> LOG[Activity Log]
  LOG --> DR[Nightly Dreaming]
  DR --> M
```

## Component Matrix

| Component | Phase 1 | Phase 2 | Phase 3+ |
|---|---|---|---|
| **Tools** | Apps (Composio BYOK), custom MCP, Skills (`/`), Coding Agents on Desktop/Computer, terminal on Computer | Inter-Bot tools (Handoff Cards, Channel posting, Task claiming), MCP Control Plane, send email | Managed browser automation |
| **Surface** | Web, Desktop (macOS), Rail + Contacts Panel, Quiet-pill Top Bar & Composer, Settings Modal, Bot Panel, Usage | Android (Expo), Email, Desktop (Windows/Linux), Groups (Responder Modes), Channels & Thread Panel | Telegram, WhatsApp, iMessage, iOS |
| **Memory** | Profile, Profile Proposals, Activity Log, Long-term Memory, Dreaming, Memory Changelog | Shared User Memory across Bots, per-Channel Memory, Cross-Bot Dreaming digest | — |
| **Proactivity** | Routine (chat-only creation + week-strip agenda), Trigger (Composio), Heartbeat, Task (list), Desk | Kanban, multi-Bot Task Leases, inbound email & Channel Triggers | — |
| **Permissions** | Action Class, Policy, Policy Gate, Approval, Vault (built-in + Infisical), execution isolation | Per-Bot Policy in Group/Channel, inter-Bot delegation limits | Per-member Policy (multi-user) |

---

## 1. Tools

Duck Bot follows **API over Browser**. A Bot always selects the most structured path available.

| Priority | Path | Example | Execution Location |
|---|---|---|---|
| 1 | **App** (Composio BYOK) | Gmail, Calendar, Notion, GitHub | Worker to Composio API |
| 2 | **Custom HTTPS MCP** | User-owned MCP server | Worker |
| 3 | **Skill** | `/weekly-review`, `/deploy` | Instructions in DO; scripts on Computer or Desktop only |
| 4 | **Terminal** | `git`, `pnpm test` | Computer (Instabox) |
| 5 | **Coding Agent** | Claude Code, Codex, Antigravity (`agy`) via Bot delegation | Desktop or Computer |
| 6 | Browser | Sites without APIs | Deferred to Phase 3+ |

**Apps:** Composio Tool Router v3.1 creates one session per User using a *search then execute* pattern (`COMPOSIO_SEARCH_TOOLS` and `COMPOSIO_MULTI_EXECUTE_TOOL`). The Hobby plan ($0) includes 100,000 tool calls and 50,000 trigger events per month (20,000 tool calls and 10,000 trigger events for Composio-managed apps). The harness exposes these as `find_app_tools` and `use_app_tool` so hundreds of tool schemas never fill the context window. `find_app_tools` gives the Bot Policy level of each tool. The Model calls `use_app_tool` for `allow` and `use_app_tool_with_approval` for `ask`. The Policy Gate checks each call again. Deterministic blocking of destructive tools uses server-side per-session `tools` and `tags` policies combined with Duck Bot's Policy allowlist. Do not rely on Composio Firewall, Approvals, or Hooks as primary controls. Hobby does not include Firewall. Firewall needs a paid Pro add-on or an Enterprise plan. Composio holds narrow-scope OAuth tokens; Vault holds the User's Composio BYOK Key. After saving the Composio BYOK Key, an App sign-in link expires in 10 minutes (Composio docs).

**Connection order:** The table shows the current code. [ADR 0015](../adr/0015-direct-mcp-first.md) puts the official MCP server of a vendor before Composio, except for Google. M34 makes this change.

**Custom HTTPS MCP:** The User adds a custom MCP server in Settings `Apps` -> `Add custom MCP`. It accepts a server without sign-in or with one Vault Secret in the `Authorization` header. OAuth sign-in is planned for [M34](../roadmap/phase-3-apps.md). MCP tool annotations are untrusted hints (MCP spec 2026-07-28; `destructiveHint` defaults to `true`). The User confirms each tool's Action Class before Bots use it.

**Skills:** Duck Bot uses the standard Agent Skills format (`SKILL.md` plus optional files):

- Users install Skills from GitHub or [skills.sh](https://skills.sh). Duck Bot pins each Skill to a commit SHA and stores its files in R2.
- Before install or update, the UI shows every file, script, and requested Action Class for review.
- The harness loads Skill instructions when the User invokes `/` or when the Bot selects the Skill.
- Skill scripts **never** run on a Worker. They run only on a Computer or Desktop under Action Class `execute`.

**Coding Agents** can handle direct chat or delegated coding tasks. The same Policy gate checks both paths. See [ADR 0012](../adr/0012-interactive-agent-brain.md).

**Loop and reliability guards:**

- The harness blocks the 6th consecutive identical tool call.
- A work turn warns at minute 1, prompts wrap-up at minute 3, and removes tool access at minute 5.
- Never start a new work turn inside an active turn.
- Cap tool output size and redact Secrets and PII before storage.
- Mark a BYOK Key rejected only after repeated `401` or `403` responses.
- Run long work asynchronously on Computer or Desktop to avoid the 15-minute Durable Object alarm limit.

## 2. Surface

Duck Bot names the interaction component **Surface** to prevent naming collisions with the Phase 2 **Channel** feature.

- Every app Surface connects to the **same `BotAgent` DO** over WebSocket. Conversations, active turn status, and Approvals stay synchronized across web, desktop, and mobile.
- See [routes.md](./routes.md) for the canonical route table shared across web, Desktop, and mobile.
- Text Surfaces outside the app (email in Phase 2, messaging apps in Phase 3+) use adapters. Each adapter converts inbound messages into standard Bot work turns.

### Shell and Calm UI Layout

Desktop and web Surfaces use one calm shell:

- **Rail:** Vertical icon rail with `Chats`, `Desk`, `Tasks`, `Routines`, the **Usage Ring**, **Settings**, and the User avatar (**User Menu**).
- **Contacts Panel:** Lists `Pinned`, `Bots`, `Groups`, `Channels`, and a `Connect apps` pill. Phase 1 accounts have one Chief of Staff (no Groups or Channels).
- **Quiet-pill Top Bar:** Centred Bot Identity pill with `History` and `More` actions on chat pages only.
- **Quiet-pill Composer:** Single 48 px line (`+`, placeholder, mic, send). While the Bot works, a round, neutral Stop icon button replaces send. A message sent while the Bot works steers the current turn (no queue).
- **Worked Trace:** One row per Bot work turn. It shows the current step and elapsed time while the Bot works, then folds to `Worked for <time>` with expandable steps and a deterministic error badge if any tool fails. Never display money amounts in the UI. See [chat.md](./chat.md) for all chat UX rules.
- **Settings Modal:** Global modal with seven tabs: `Account`, `Models`, `Apps`, `Skills`, `Vault`, `Computers` (grouped into `Desktops` and `Computers`), and `Usage`.
- **Bot Panel:** Right-side panel for one Bot with `Profile`, `Policy` (`Simple` / `Advanced`), and `Memory` tabs plus drill-ins (`Brain`, `Apps`, `Skills`, `Computer`, `Runs`, `Activity log`).
- The read tool `get_current_model` returns the active provider, configured Model ID, and Model Slot. It follows failover.
- **Model Slots and Effort:** Global defaults for `Main Model`, `Background Model`, and `Backup Model`, each with an `Effort` level (`Low`, `Medium`, `High`, `Max`). Each Bot can override these in `Brain`. Vendor adapters in `packages/domain` map Effort to vendor-supported values (Claude Code: `low/medium/high/xhigh/max`; Codex: `minimal/low/medium/high/xhigh`). `turn/model-router.ts` selects the protocol that accepts Effort together with tools: OpenAI Responses for GPT-5.4 and later, Anthropic Messages for Claude, and Chat Completions for all other Models. Only the Anthropic API gets `Max`; other vendors get `High`. A Model without Effort support gets no Effort field.
- **Auth Layout:** Split layout with a Brand Panel (brand-blue `#0B4EB6` and yellow duckvatar) and Google, GitHub, and email sign-in. Mobile uses a bottom drawer for email.

**Approved layout exceptions:**

1. **One 400 px right panel:** Either the **Thread Panel** or the **Bot Panel** can open on desktop, never both at once.
2. **640 px Composer pickers:** Mention (`@`) and Skill (`/`) popovers (`B4`, `B5`) intentionally use 640 px to match the Composer width. Small menus such as Desk filters and the User Menu use 288 px.
3. **Suggestion Chips:** Up to three small action buttons can appear outside a card.

### Usage

The **Usage** Settings tab and Rail **Usage Ring** strictly separate two data sources ([ADR 0009](../adr/0009-usage-official-interfaces-only.md)):

1. **Bots:** Duck Bot data showing per-vendor BYOK Model usage and Runs per Bot. Routines and Heartbeats appear only here.
2. **Coding agents on `<Desktop name>`:** Vendor session limits from interactive Desktop sessions.

Four mandatory safety rules apply to the Coding Agent usage section:

1. Read vendor limits only through official interfaces (for Claude Code, statusline JSON `rate_limits.five_hour` and `rate_limits.seven_day` during an active interactive subscription session). Never read OS Keychain or local token files, and never call vendor endpoints directly.
2. Routines and Heartbeats must never appear under Coding Agent vendor limits. Heartbeats use a BYOK Model ([ADR 0001](../adr/0001-bot-durable-object-schedules-computer-executes.md), [ADR 0007](../adr/0007-byok-everything.md)); scheduled Coding Agent Runs follow [ADR 0005](../adr/0005-scheduled-coding-agents-cloud-scheduler.md).
3. Always show when vendor data was captured (for example, `checked 10:12`).
4. Send only numeric usage percentages and reset times to the cloud, never login tokens. Show no money amounts.

An optional **Usage warning** toggle (`Warn me at 80%`) posts a `usage-warning` card to Desk (`Needs you`) as a percent of a limit. The card shows capture time (`checked hh:mm`) and never shows money.

### Composer

**Composer** (`Rich Chat Composer`) runs on all app Surfaces:

| Feature | Behavior |
|---|---|
| `@` | Mention Bots (Phase 2) and Apps (`@gmail`). Coding Agents are reached through Bot delegation, not direct `@` mentions |
| `/` | Invoke a Skill |
| Auto-markdown | `- ` bullet list, `1. ` numbered list, ```` ``` ```` code block, `> ` quote, and `**`, `_`, `` ` `` inline formatting |
| Shortcuts | `⌘B`, `⌘I`, `⌘E`, `⌘↵` send, `↑` edit last message, paste URL to link, paste image to attach |

Mention (`@`) and Skill (`/`) chips in the Composer use neutral colors only, with no amber or blue.

The Composer uses Tiptap (ProseMirror, `@tiptap/react` 3.x) and serializes to Markdown or JSON. On mobile (Phase 2), it runs inside an Expo DOM component (`width: 100%` on root, `ResizeObserver` 40–220 px height bridge). It adds a floating `@`/`/` popover, an exit code-block control, autocapitalize off on `pre`/`code`, and an 8-second native fallback. Real-device testing on Android 16 (Google WebView 158, Gboard 18.6) passed with 1.3s warm load and 88–165 ms Tiptap startup.

## 3. Memory

| Layer | Contents | When Loaded | Storage |
|---|---|---|---|
| **Profile** | Stable preferences and facts (name, timezone, communication style, work preferences) | Always in the system prompt | SQLite in `BotAgent` DO |
| **Activity Log** | Chronological record of the day: messages, Runs, tool outputs, Approvals | Today loaded in summary; older days searched on demand | SQLite in `BotAgent` DO, archived to R2 |
| **Long-term Memory** | Durable facts and insights | Vector recall per work turn | SQLite in `BotAgent` DO plus Vectorize |

The User reads the Activity Log in Bot Panel `Memory` -> `Activity log`, one day at a time, with search across archived days.

A Bot writes to Long-term Memory in two ways:

- **Directly**, via the `remember` tool when the User asks the Bot to remember a fact.
- **Through Dreaming.**

### Reference Mapping to Cognitive-Science Memory Types

These four cognitive-science terms serve as a reference mapping only. They are not Duck Bot product terms and must never appear in the UI.

| Cognitive-Science Type | Duck Bot Term | Scope |
|---|---|---|
| `Working` | Work turn state (not a Memory layer) | Current chat messages and loaded state during one work turn |
| `Episodic` | **Activity Log** | Chronological record of daily messages, Runs, tool outputs, and Approvals |
| `Semantic` | **Profile** and **Long-term Memory** | Profile always loads; Long-term Memory loads by recall in each work turn |
| `Procedural` | **Skills** | Installed instruction packages (`SKILL.md`) invoked with `/` or selected by a Bot |

Skills and work turn state are not Memory layers. Memory has three layers: Profile, Activity Log, and Long-term Memory.

### Dreaming

Dreaming is a system Routine owned by each Bot. By default, Dreaming runs at **03:00 in the local timezone of the User**. The User can change this time.

```mermaid
sequenceDiagram
  participant DO as BotAgent DO (03:00 local alarm)
  participant AL as Activity Log (today)
  participant LTM as Long-term Memory
  participant CL as Memory Changelog
  DO->>AL: read last 24 hours of activity
  DO->>LTM: recall related memories
  DO->>DO: Model evaluates new, conflicting, or stale facts
  DO->>LTM: add, update, or delete entries
  DO->>CL: record every change and reason
  DO->>DO: post optional daily summary to Desk
```

Dreaming rules:

- **No upfront Approval:** Every change appears in Memory Changelog with one-click undo. The User can inspect, edit, or export all Memory layers as JSON or Markdown.
- **Never edit Profile silently:** Dreaming queues a **Profile Proposal** card in Desk via `ApprovalStore` for User confirmation. Approving a Profile Proposal writes Profile and adds a Memory Changelog entry with undo. Denying it blocks the same proposal for 30 days.
- **Cost cap:** Maximum one Dreaming Run per day per Bot, using the User's selected **Background Model**.
- **Skip empty days:** If today's Activity Log is empty, skip Dreaming.
- **Archive:** Archive processed Activity Logs to R2 while keeping them searchable.
- **Phase 2 expansion:** Cross-Bot Dreaming can produce a weekly team digest and propose recurring patterns as new Skills or Routines.

This improves on `twibbot/app`, which only kept append-only `memory_revisions` without Dreaming.

## 4. Proactivity

| Trigger Type | Definition | Default Limits |
|---|---|---|
| **Routine** | Schedule expression plus IANA timezone (defaults to User timezone; overridable per Routine) | Minimum hourly cadence, maximum 20 Routines per Bot |
| **Trigger** | External App update (signed Composio Triggers); Phase 2 adds inbound email and internal Channel Triggers (`new Thread`, `label change`, `Task ready`) | Debounce per source |
| **Heartbeat** | Periodic Bot review of calendar, email, Tasks, and Desk to decide if action is needed | Every 4 hours; paused during quiet hours (22:00–07:00). The User can change quiet hours in Bot Panel `Policy` -> `Runs`. The 4-hour interval is fixed. |
| **Dreaming** | Daily Memory review | Once per day |

Every trigger produces a **Run** counted against a daily per-Bot budget because the User pays BYOK Model usage. Each Bot has a daily Run limit (default 50) and a Coding Agent time limit (default 30 minutes). Limits use counts and time, never money. The User changes both in Bot Panel `Policy` -> `Runs`. A Heartbeat with nothing to report ends silently with no notification.

**Chat-only Routines and Week Agenda:** Users create, edit, and pause Routines in chat only (no "New routine" form button). Phase 1 includes a read-only week-strip Routine agenda (`/routines`) with date range and Bot filter.

**Chat-only Triggers:** Users create, edit, and pause Triggers in chat only. Creating a Trigger is a `write` action and asks for Approval because it changes the User's App account. `/routines` lists Triggers in a `Triggers` section. Polled Composio Triggers (such as Gmail) can arrive minutes late (Composio docs).

**Correct timezone handling:** `twibbot/app` ran Routines in UTC only. In Duck Bot:

1. Each Routine stores `{schedule, timezone, catchUp}`.
2. The harness computes the next Run time in that IANA timezone and schedules an absolute timestamp in `BotAgent` DO.
3. After each Run, or whenever the User changes timezone, Duck Bot recomputes the next timestamp. DST transitions adjust automatically.

**Watch-before-wake and anti-spam:** A Routine can run a lightweight deterministic check (such as a URL or App state hash) before waking the Model. The harness tracks `mark_reported` items so Bots never repeat reported findings. Activity Milestone Timelines log notable outcomes only.

**Desk** is the single proactive view on desktop and mobile (`/desk`). Desk shows two sections in one list with Bot and Type filters and no tabs. **Needs you** holds pending Approvals, `request_secret` cards, Missed Runs, Profile Proposals, and Usage warnings. **Done while you were away** holds expired Approvals, Routine results, Channel replies, and Dreaming summaries. Important `Needs you` items trigger notifications.

### Notifications

Duck Bot sends four notification kinds: **Approval needed**, **Secret needed**, **Missed Run**, and **Run started**.

Notifications deliver through four Surfaces: **Mobile push** (Phase 2 FCM), **Web Push**, **Desktop native notification**, and **in-app toast**. Ask for browser notification permission only when the first `Needs you` item arrives, never at sign-up.

Android uses Firebase Cloud Messaging (FCM) for `Needs you` items.
The production Worker gets an OIDC token from `FCM_OIDC`.
Google Security Token Service exchanges the token through Workload Identity Federation.
The Worker requests a short-lived FCM access token for the `duckbot-fcm` service account.
The Worker keeps only the FCM access token in memory. It requests a new token before expiry.
See [Android push](../../apps/web/AGENTS.md#android-push) for deployment steps.
The mobile app must use the same Firebase project.
The Worker sends a fixed message and identifiers. The server checks each Approval answer.
An unregistered device loses its subscription. A temporary delivery error keeps the subscription.

The User can enable an 80% warning in Usage.
A new Coding Agent limit warning appears in Desk when a Desktop report crosses the threshold.
The daily Run warning for each Bot stays separate.

Phase 1 Desktop native notifications have no action buttons. A click opens the Desktop app, and the tray menu keeps the kill switch. Phase 2 adds Desktop notification action buttons in Rust on macOS because the Tauri notification plugin supports actions on mobile only.

Users manage notification preferences in Settings `Account` -> `Notifications` (not a separate Settings tab):

- **Device switch:** The first row is a switch named `This browser`, `This Desktop`, or `This phone`. It turns notifications on or off for that device.
- **Account events**. The User can change event preferences when device notifications are off. The Desktop Run notice stays on.
- **Blocked state:** When the browser or OS blocks notifications, the device switch is off and disabled. One help line tells the User to allow notifications in the site or system settings.
- **Mobile:** The Settings list has its own `Notifications` row. It opens the same switches on one screen.
- **`Needs you` (default on):** Covers Approvals, Secret requests, and Missed Runs.
- **`Done while you were away` (default off):** Covers results from Routines and Channels.
- **`Run started on a Desktop` (always on):** The User cannot turn this switch off because every remote-started Run must announce itself on that Desktop.

**Task** is a work unit with status `todo -> in_progress -> blocked -> done`, one assigned Bot, an origin, and optional dependencies.

- **Phase 1:** The Chief of Staff manages Tasks in a List view (`/tasks`).
- **Phase 2:** Tasks gain a Kanban board view (`/tasks?view=board`) and time-limited multi-Bot Leases.
- **Lease (M7):** A Bot (chat tools `claim_task`, `release_task`) or an MCP Control Plane agent claims a Task. The Durable Object of the Bot that owns the Task applies the rule in one step, so only one claim wins. The holder can claim again to renew. A Lease lasts 1 to 240 minutes (30 by default). An alarm at the expiry time sends the Task back to `todo`. A Bot or an agent cannot claim a Task while its dependencies are not `done`. The User can always move or release a Task.
- **Task and Channel Thread (M7):** A Task can link to one Channel Thread. `Discuss` in the Task detail starts a Thread with a Task card. When a linked Task becomes ready (it goes back to `todo`, or its last dependency becomes `done`), the Thread gets a `Task ready` post and the `task-ready` Channel Trigger wakes the subscribed Bots.
- **MCP Control Plane (M7):** External Coding Agents connect to `/mcp` with OAuth 2.1 (Dynamic Client Registration, PKCE, consent). Each tool needs one scope (`tasks:read`, `tasks:write`, `channels:post`, `bots:message`). No tool resolves Approvals, reads Secrets, changes Policy, or deletes Bots or Memory. Coding Agents stay tools: a `message_bot` call starts a normal Bot run under the Bot's own Policy and Run limit.

## 5. Permissions

### Action Classes and Policy

| Action Class | Examples | Default | Permanent `Allow` Permitted? |
|---|---|---|---|
| `read` | Read email, search files | `Allow` | Yes |
| `write` | Create draft, edit document | `Ask` | Yes |
| `send` | Send email or message on behalf of the User | `Ask` | Yes |
| `execute` | Skill script, terminal, Coding Agent | `Ask` | Yes, scoped per directory or Routine |
| `spend` | Purchase, billing top-up | `Ask` (default) or `Deny` | **No** |
| `destructive` | Delete data, force-push, cancel subscription | `Ask` | **No** |

- Every tool must register an Action Class. Unregistered tools fail closed by default (the `twibbot/app` allowlist rule).
- Policy (UI tab label `Policy`) offers three presets: *Ask for changes* (default), *Act freely* (with optional Background Model Auto-Review for `write`, `send`, and `execute`; a tool that always asks, for example `send_email`, goes to the User), and *Ask everything*. Each Bot can also override individual Action Classes. Every new Bot starts in read-only first look until the User connects an App or elevates Policy.
- When any tool fails during a work turn, the harness adds a deterministic error badge to the `Worked` trace row. The badge shows the number of failed steps, for example `1 failed`. Bot prose never masks tool failures, and the Bot reply must name the failure.

### Approval

- **Server source of truth (mandatory):** Risky Approval cards and Profile Proposal cards must render deterministically from server `ApprovalStore`, never from model-generated OpenUI Lang output.
- **TanStack AI interrupt narrowing:** Use `useChat` (`threadId` required) with `interrupts` and `resolveInterrupts`, and call per-item `resolveInterrupt(approved, { editedArgs? })`. Server-only tools without `approvalSchema` emit `kind: 'server-tool-approval'`. Server tools with `approvalSchema` emit `kind: 'generic'`. Client-registered tools emit `kind: 'tool-approval'`. Model-generated Generative UI events count as ordinary User input and must pass server Zod validation.
- **When the User is online:** Approval appears as an inline chat card. Approving authorizes exactly one call with the exact same inputs. When the inline Approval card is out of view, a docked Approval card shows above the Composer.
- **During a background Run:** Approval enters Desk (`Needs you`) and sends a push notification. The Bot can continue other work while the Run stays in `waiting` state until resolved.
- Unresolved Approvals expire after 24 hours. An expired Approval counts as Deny, and Desk moves it to `Done while you were away` (Cloudflare Agents HITL docs).
- **One-call Coding Agent Approvals:** Duck Bot never offers Coding Agent "approve for session" choices. `Approve` always authorizes one call.
- **Policy for Coding Agent prompts:** The server applies the Bot Policy to each prompt of a Coding Agent. `Deny` refuses it. `Ask` creates an Approval. `Allow` runs it only when the Desktop reports that the action stays in the Run folder. These prompts always ask the User:
  - a shell command that deletes data, for example `rm` (Action Class `destructive`)
  - a request to leave the vendor sandbox, or to change a file outside the Run folder
  - each shell command on a Desktop that is not macOS, because Claude Code can run there without its sandbox
  - each prompt from Codex or Antigravity
- **Auto-Review (`Double-check risky steps`):** With *Act freely*, the Background Model checks each `write`, `send`, and `execute` call that would run with no Approval. This includes App tools and Coding Agent prompts.
  - `ALLOW` runs the call. Any other answer, an error, or no answer in 30 seconds opens a normal Approval.
  - Auto-Review only adds a check. A call that the Policy asks about always goes to the User.
  - Each checked call uses the Background Model one time.
  - The chat message of the User to a Coding Agent is not checked. The prompts of that Coding Agent are checked.

### Execution Isolation

- Skill scripts and Coding Agents run only on a Computer or Desktop inside a per-Bot working directory with clean environment variables.
- Coding Agents run in native sandbox mode. Output is always a branch or pull request, never a push to the default branch.
- The Desktop tray always provides a local kill switch to stop all running processes within 5 seconds.

### Vault

See [ADR 0008](../adr/0008-vault-secrets-never-in-context.md) for full details.

- A Bot sees only Secret names. The system injects Secret values at runtime (Worker REST calls or Infisical Agent Vault proxy) and redacts all Secret values from tool outputs.
- Vault supports two backends. Built-in Vault encrypts BYOK Keys in `UserHub` DO with a master key in Cloudflare Secrets Store. User-owned Infisical uses REST v4 plus Agent Vault proxy with per-Run session tokens. Keep HTTP session logs enabled because they record metadata only. Never route Database or SSH through Agent Vault.
- If a Bot needs a missing Secret, it sends a host-plus-header bound masked `request_secret` card. The User writes the Secret directly into Vault without sending it through chat.
- M1 builds the masked `request_secret` card for the Model BYOK Key on `A3` only. In the flowchart, the "Connect email & calendar" Suggestion Chip on `A4` appears from M2 (hidden in M1). It opens an inline masked `request_secret` card in chat (`A5`) for the Composio BYOK Key. The value goes directly to Vault and never enters chat messages. After the key is saved, `A6` asks the User to sign in to Google. The App sign-in link expires in 10 minutes (Composio docs). Settings `Apps` manages Apps later.
