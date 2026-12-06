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
  DO --> B{Brain}
  B -->|Model| LLM[TanStack AI chat&#40;&#41;<br/>BYOK via AI Gateway]
  B -->|Coding Agent| EX[Desktop / Computer]
  LLM --> P{Policy}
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
| **Tools** | Apps (Composio BYOK), custom MCP, Skills, Coding Agents on Desktop/Computer, terminal on Computer | Inter-Bot tools (delegation, Channel posting, Task claiming), send email | Managed browser automation |
| **Surface** | Web, Desktop (macOS) | Android (Expo), Email, Desktop (Windows/Linux) | Telegram, WhatsApp, iMessage, iOS |
| **Memory** | Profile, Activity Log, Long-term Memory, Dreaming, Memory Changelog | Shared User Memory across Bots, per-Channel Memory | — |
| **Proactivity** | Routine, Trigger (Composio), Heartbeat, Task (list), Desk | Kanban, multi-Bot Task leases, inbound email Triggers | — |
| **Permissions** | Action Class, Policy, Approval, Vault (built-in + Infisical), execution isolation | Per-Bot Policy in Group/Channel, inter-Bot delegation limits | Per-member Policy (multi-user) |

---

## 1. Tools

Duck Bot follows **API over Browser**. A Bot always selects the most structured path available.

| Priority | Path | Example | Execution Location |
|---|---|---|---|
| 1 | **App** (Composio BYOK) | Gmail, Calendar, Notion, GitHub | Worker to Composio API |
| 2 | **Custom HTTPS MCP** | User-owned MCP server | Worker |
| 3 | **Skill** | `$weekly-review`, `$deploy` | Instructions in DO; scripts on Computer or Desktop only |
| 4 | **Terminal** | `git`, `pnpm test` | Computer (Instabox) |
| 5 | **Coding Agent** | `@claude-code`, `@codex`, `@agy` | Desktop or Computer |
| 6 | Browser | Sites without APIs | Deferred to Phase 3+ |

**Apps:** Composio Tool Router v3.1 (Hobby plan includes 100,000 tool calls and 50,000 trigger events per month free, which fits BYOK) creates one session per User using a *search then execute* pattern (`COMPOSIO_SEARCH_TOOLS` and `COMPOSIO_MULTI_EXECUTE_TOOL`). The harness exposes these as `find_app_tools` and `use_app_tool` so hundreds of tool schemas never fill the context window. Deterministic blocking of destructive tools uses server-side per-session `tools` and `tags` policies combined with Duck Bot's Policy allowlist. Do not rely on Composio Firewall, Approvals, or Hooks as primary controls because those features are experimental or paid-gated. Composio holds narrow-scope OAuth tokens; Vault holds the User's Composio BYOK Key.

**Skills:** Duck Bot uses the standard Agent Skills format (`SKILL.md` plus optional files):

- Users install Skills from GitHub or [skills.sh](https://skills.sh). Duck Bot pins each Skill to a commit SHA and stores its files in R2.
- Before install, the UI shows every file, script, and requested Action Class for review.
- The harness loads Skill instructions when the User invokes `$` or when the Bot selects the Skill.
- Skill scripts **never** run on a Worker. They run only on a Computer or Desktop under Action Class `execute`.

**Coding Agents** operate in two modes:

- As a **tool**: a Bot delegates a single coding task.
- As a **Brain**: the User routes a full work turn to a Coding Agent with `@claude-code`.

See [bridge.md](./bridge.md) for invocation rules.

**Loop guards** (carried over from `twibbot/app`):

- The harness blocks the 6th consecutive identical tool call.
- A work turn receives a warning at minute 1, a wrap-up prompt at minute 3, and loses tool access at minute 5.
- Long-running work runs asynchronously on Computer or Desktop to stay clear of the 15-minute Durable Object alarm limit.

## 2. Surface

Duck Bot names the interaction component **Surface** to prevent naming collisions with the Phase 2 **Channel** feature.

- Every app Surface connects to the **same `BotAgent` DO** over WebSocket. Conversations, active turn status, and Approvals stay synchronized across web, desktop, and mobile.
- Text Surfaces outside the app (email in Phase 2, messaging apps in Phase 3+) enter through adapters that convert inbound messages into standard Bot work turns and format replies for that Surface.

**Rich Chat Composer** runs on all app Surfaces:

| Feature | Behavior |
|---|---|
| `@` | Phase 1: Apps (`@gmail`), Coding Agents (`@claude-code`), files, and Memory. Phase 2: other Bots |
| `$` | Invoke a Skill |
| Auto-markdown | `- ` creates a bullet list, `1. ` creates a numbered list, ```` ``` ```` creates a code block, `> ` creates a quote, and `**`, `_`, `` ` `` format inline text |
| Shortcuts | `⌘B`, `⌘I`, `⌘E`, `⌘↵` to send, `↑` to edit the last message, paste URL to create a link, and paste image to attach |

The Composer uses Tiptap (ProseMirror, `@tiptap/react` 3.x) and serializes to Markdown or JSON. On mobile (Phase 2), the same editor runs inside an Expo DOM component with `width: 100%` on the DOM root, a `ResizeObserver` height bridge (40–220 px), a floating `@`/`$` popover above the composer, an explicit exit code-block control, autocapitalize disabled on `pre`/`code`, and an 8-second native fallback. Real-device testing on Android 16 (Google WebView 158, Gboard 18.6) passed with 1.3s warm load and 88–165 ms Tiptap startup.

## 3. Memory

| Layer | Contents | When Loaded | Storage |
|---|---|---|---|
| **Profile** | Stable preferences and facts (name, timezone, communication style, work rules) | Always in the system prompt | SQLite in `BotAgent` DO |
| **Activity Log** | Chronological record of the day: messages, Runs, tool outputs, Approvals | Today loaded in summary; older days searched on demand | SQLite in `BotAgent` DO, archived to R2 |
| **Long-term Memory** | Durable facts and insights | Semantic recall per work turn | SQLite in `BotAgent` DO plus Vectorize |

A Bot writes to Long-term Memory in two ways:

- **Directly**, via the `remember` tool when the User asks the Bot to remember a fact.
- **Through Dreaming.**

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

- **No upfront Approval.** Every change appears in Memory Changelog and supports one-click undo.
- **Never edit Profile silently.** Profile changes affect every work turn, so Dreaming proposes them in Desk for User confirmation.
- **Cost cap:** Maximum one Dreaming Run per day per Bot, using the cheapest *background Model* selected by the User.
- **Skip empty days:** If today's Activity Log is empty, skip Dreaming.
- Archive processed Activity Logs to R2 while keeping them searchable.

This is a new capability compared to `twibbot/app`, which only kept append-only `memory_revisions` without consolidation.

## 4. Proactivity

| Trigger Type | Definition | Default Limits |
|---|---|---|
| **Routine** | Cron schedule plus IANA timezone (defaults to User timezone; overridable per Routine) | Minimum hourly cadence, maximum 20 Routines per Bot |
| **Trigger** | External App event (Composio Triggers); inbound email in Phase 2 | Debounce per source |
| **Heartbeat** | Periodic Bot review of calendar, inbox, Tasks, and Desk to decide if action is needed | Every 4 hours; paused during quiet hours (22:00–07:00) |
| **Dreaming** | Daily Memory review | Once per day |

Every trigger produces a **Run** counted against a daily per-Bot budget because the User pays BYOK Model costs. A Heartbeat with nothing to report ends silently with no notification.

**Correct timezone handling:** `twibbot/app` ran Routines in UTC only. In Duck Bot:

1. Each Routine stores `{cron, timezone, catchUp}`.
2. The harness computes the next Run time in that IANA timezone and schedules it as an absolute timestamp in `BotAgent` DO.
3. After each Run, or whenever the User changes timezone, Duck Bot recomputes the next timestamp. DST transitions work automatically.

**Desk** is the single proactive feed. Desk collects Routine and Heartbeat results, pending Approvals, Missed Runs, proposed Profile edits, and Dreaming summaries. Important Desk items trigger push notifications.

**Task** is a work unit with status `todo -> in_progress -> blocked -> done`, one assigned Bot, an origin, and optional dependencies.

- **Phase 1:** The Chief of Staff manages Tasks in a list view.
- **Phase 2:** Tasks gain a Kanban view and time-limited multi-Bot leases.

## 5. Permissions

### Action Classes and Policy

| Action Class | Examples | Default | Permanent `Allow` Permitted? |
|---|---|---|---|
| `read` | Read email, search files | `Allow` | Yes |
| `write` | Create draft, edit document | `Ask` | Yes |
| `send` | Send email or message on behalf of the User | `Ask` | Yes |
| `execute` | Skill script, terminal, Coding Agent | `Ask` | Yes, scoped per directory or Routine |
| `spend` | Purchase, billing top-up | `Ask` | **No** |
| `destructive` | Delete data, force-push, cancel subscription | `Ask` | **No** |

- Every tool must register an Action Class. Unregistered tools fail closed by default (the `twibbot/app` allowlist rule).
- Policy offers three presets: *Ask for changes* (default), *Act freely*, and *Ask everything*, plus per-Bot overrides per Action Class.

### Approval

- **Server source of truth (mandatory):** Risky Approval cards must render deterministically from `ApprovalStore` on the server via TanStack AI 1.x `useChat` (`interrupts` and `resolveInterrupts`, narrowed on `kind: 'server-tool-approval'` to call per-item `resolveInterrupt`) — **never** from model-generated OpenUI Lang output. Events from model-generated cards (choices and forms in Phase 2) count as ordinary User input and must pass server Zod validation.
- **When the User is online:** Approval appears as an inline chat card. Approving authorizes exactly one call with the exact same inputs.
- **During a background Run:** Approval enters Desk and sends a push notification. The Bot can continue other work while the Run stays in `waiting` state until resolved. This improves on `twibbot/app`, which rejected background `Ask` actions immediately.
- Unresolved Approvals expire after 24 hours.

### Execution Isolation

- Skill scripts and Coding Agents run only on a Computer or Desktop inside a per-Bot working directory with clean environment variables.
- Coding Agents run in native sandbox mode. Output is always a branch or pull request, never a push to the default branch.
- The Desktop tray always provides a local kill switch to stop all running processes.

### Vault

See [ADR 0008](../adr/0008-vault-secrets-never-in-context.md) for full details.

- A Bot sees only Secret names. The system injects Secret values at execution time (Worker REST calls or Infisical Agent Vault proxy on Computer or Desktop) and redacts all Secret values from tool outputs.
- Vault supports two backends: built-in (`UserHub` DO encrypted with a master key in Cloudflare Secrets Store, default for BYOK Keys) and User-owned Infisical (REST v4 plus Agent Vault proxy with per-Run session tokens; keep HTTP session logs enabled because they record metadata only, and never route Database or SSH through Agent Vault).
- If a Bot needs a missing Secret, it sends a `request_secret` card. The User writes the Secret directly into Vault without sending it through chat.
