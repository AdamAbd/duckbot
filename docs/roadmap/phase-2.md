# Phase 2 — Multi-Bot, Collaboration, and Mobile

**Goal:** One User operates a team of Bots that collaborate in Groups, Channels, and Kanban, with full access on Android and email. Phase 2 remains **single-user** ([ADR 0006](../adr/0006-single-user-accounts.md)): every Group and Channel contains one User and multiple Bots.

Phase 2 consists of five milestones (**M4–M8**), matching the Figma roadmap board.

---

## M4 — Mobile (Android) and Generative UI

| Area | Work |
|---|---|
| App | Build Expo (SDK 54+) and Expo Router in `apps/mobile` using `packages/features`, `data`, `domain`, and `tokens`. Mobile uses the same canonical routes as desktop ([routes.md](../architecture/routes.md)). Note: iOS chrome in Figma mobile screens is illustrative; Phase 2 ships Android first |
| UI | Implement `name.native.tsx` (React Native Reusables with `--styling-library uniwind` plus `uniwind` 1.14.x) for every component ([ADR 0004](../adr/0004-shared-ui-platform-files.md)). Every chat component gets a native version with the same names, props, states, and look as the web version ([ADR 0011](../adr/0011-chat-components-shadcn-ai-elements.md)) |
| AI Streaming | Connect via WebSocket to `BotAgent` DO and/or the official TanStack AI React Native transport (`xhrHttpStream()` with server `toHttpResponse`) |
| Composer | Embed Tiptap 3.x inside an Expo DOM component with `width: 100%`, `ResizeObserver` 40–220 px height bridge, 1-line placeholder, and exit code-block button. Set autocapitalize off on `pre`/`code`, idempotent `onReady`, Markdown/JSON payload, floating `@`/`/` popover, and an 8s native fallback. Verified on real Android 16 + Google WebView 158 + Gboard (1.3s warm, 88–165 ms Tiptap init) |
| Generative UI (OpenUI) | Roll out `@openuidev/react-lang` 1.3.x (`@openuidev/react-ui` on web) for choice cards and forms, replacing the hand-coded Phase 1 Choice List and Form cards. Ship 11 core, up to 20 native components in `packages/ui` (Card, Stack, Text, Button, Buttons, ChoiceList, Form, Input, Select, Checkbox, FollowUps). Verified on real Android with live BYOK Model (`gpt-6-luna`: 7/7 valid syntax, 0 parse errors, 1.7–3.4s TTFT, `formState` wrapped as `{ value }`). **Mandatory security rule:** Approval cards and Profile Proposals always render from server `ApprovalStore`, never from OpenUI Lang, and `formState` must pass server Zod validation |
| Auth | Integrate `@better-auth/expo` with SecureStore |
| Push | Add FCM notifications for Desk and Approval with inline Approve and Deny actions |
| Bridge | Send commands from mobile to Desktop through `DesktopRelay` with no protocol changes |

**Exit criteria:** Every Phase 1 screen works identically on Android, and Tiptap passes real-device Android and IME checks. OpenUI renders streamed BYOK Model output with Zod-validated `formState`, and the User resolves Approvals from push notifications.

## M5 — Multi-Bot

- The User creates multiple Bots. Each Bot has its own identity, Brain, Policy, Skills, Routines, and Memory.
- **Shared User Memory:** All Bots share Profile. Long-term Memory remains private per Bot unless the User marks an entry as shared.
- **Bot-to-Bot delegation:** Support `delegate_task` and `message_bot` with strict hop limits, per-Bot daily Run budgets, and visible Handoff Cards (`Pause` and `Reassign`). The Chief of Staff coordinates specialist Bots.
- Keep the calm two-pane shell with three approved layout exceptions. Allow one 400 px right panel (Thread Panel or Bot Panel, never both), 640 px Mention and Skill pickers, and up to three Suggestion Chips. Small menus such as Desk filters and the User Menu use 288 px.
- Multiple Bots share one Computer with separate working directories and separate `execute` Policies.
- Composer `@` mentions include other Bots.

**Exit criteria:** Chief of Staff delegates tasks to specialist Bots within separate budgets and Policies.

## M6 — Group and Channel

### Group
A **synchronous** conversation between one User and multiple Bots (`/groups/<id>`).

- Four **Responder Modes** control replies. `Lead` (default): the lead Bot chooses speakers. `Auto`: the Background Model routes replies. `All`: each Bot replies once. `Mention`: only `@Bot` replies.
- A **Round Limit** prevents endless Bot-to-Bot loops.
- Every Bot follows its own Policy.
- Runtime: one `GroupDO` per Group.

### Channel
An **asynchronous** Slack-style topic area (`/channels/<id>`) based on [Vercel Board](https://vercel.com/docs/board) (`Board -> Channel -> Thread -> Message`).

| Concept | Duck Bot Behavior |
|---|---|
| Channel | A named area such as `#inbox-triage` or `#repo-duckbot`. The User and selected Bots are members (single-user only) |
| Thread | An opening message (Routine result, finding, or report) and its replies. The Channel shows only the opening message and a **Reply Summary** (repliers, reply count, and last reply time) |
| Message | Markdown, `key=value` labels, attachments, and structured cards (such as Approval cards) |
| Subscriptions | Bots subscribe to Channels and wake through internal Channel Triggers (`new Thread`, `label change`, `Task ready`) |

Thread layout follows Slack: on desktop, a Thread opens in the 400 px **Thread Panel** to the right of the Channel (`/channels/<id>?thread=<id>`). On mobile, a Thread opens full screen. The panel has a Reply composer only (no "Also send to Channel" control). New replies appear in Desk (`Done while you were away`) as `channel-reply`, so Duck Bot has no separate Threads view.

Routine outputs can post to a target Channel instead of only to Desk. A Bot can also publish a static read-only report to R2 behind a revocable link while Duck Bot stays strictly single-User. Runtime: one `ChannelDO` per Channel.

**Exit criteria:** A single-User Bot team collaborates in Groups and Channels with no infinite reply loops.

## M7 — Kanban Board and MCP Control Plane

Kanban is a **board view** (`/tasks?view=board`) over all Tasks owned by the User, extending the Phase 1 Task List (`/tasks`).

- Columns map to Task status: `todo`, `in_progress`, `blocked`, and `done`.
- Filter cards by assigned Bot, status, and label.
- Each card shows the assigned Bot, origin, dependencies, and linked Channel Thread or pull request (no money amounts).
- **Lease:** A Bot claiming a Task holds a time-limited Lease so two Bots never work on the same Task. If the Lease expires, the Task returns to `todo`.
- Tasks link directly to Channel Threads for discussion.
- **Routines:** The read-only week-strip Routine agenda ships in Phase 1 (M2). Routines stay chat-only for creation, edits, and pausing; Duck Bot does not add drag-to-schedule.
- **Bounded MCP Control Plane (OAuth 2.1):** Expose an authenticated Worker MCP server so external Coding Agents query Tasks, post to Channels, and message Bots. The MCP server must never resolve Approvals, read Vault Secrets, alter Policy, or delete Bots or Memory.

**Exit criteria:** The User tracks and manages all Bot Tasks from one board with zero duplicate claims.

## M8 — Email, Theme, and Desktop Windows/Linux

### Email

| Direction | Default | Optional |
|---|---|---|
| Inbound | Cloudflare Email Routing (unlimited), one address per Bot on the Duck Bot domain | — |
| Outbound | Cloudflare Email Service (Beta: Free sends to verified addresses only; Paid includes 3,000 emails per month with a daily quota) | BYOK Resend with a User-owned domain |

Email is the only exception to the BYOK principle ([ADR 0007](../adr/0007-byok-everything.md)).

- Inbound email creates a Trigger or work turn. Replies stay inside the same Thread.
- Outbound email always uses Action Class `send` and displays a native send-preview Approval card (`Send`, `Edit`, `Deny`).
- Each Bot address uses the form `<bot>.<handle>@<domain>` (domain to be decided). Because Cloudflare Email Routing limits each domain to 200 rules (Cloudflare Email Routing docs), one catch-all rule sends all mail to the Worker.
- The send-preview card shows `Edit` as a ghost button on the left, and `Deny` and `Send` on the right. `Edit` sends `editedArgs`.
- When the daily send quota is reached (Cloudflare Email Service `E_DAILY_LIMIT_EXCEEDED`), the card disables `Send` and displays `Daily email limit reached`.

### Theme and Avatars
- Settings `Account` -> `Theme` offers `Light`, `Dark`, and `System` in M8 (Phase 1 has no Theme row). The choice applies to all Surfaces of the User.
- Keep shared theme tokens (tweakcn style) internal in `packages/tokens` across web, Desktop, and mobile. Presets are not selectable by the User in M8.
- Extend M1 static `duckvatar` sticker avatars with 6-state animations (`idle`, `thinking`, `working`, `waiting`, `blocked`, `done`). On mobile, render through `react-native-svg` or an Expo DOM component because `duckvatar` has no native React Native export yet.
- Never support per-Bot themes or per-Bot identity colors.

### Desktop Windows and Linux
- Ship signed Windows and Linux builds.
- Verify Windows Coding Agent Bridge behavior (`.cmd` wrappers and `PATH` resolution) before release.

### Desktop Native Notification Actions
- Build macOS Desktop native notification action buttons in Rust. The Tauri notification plugin supports actions on mobile only.

### Phase 2 Infrastructure Evaluation
- Evaluate **Cloudflare Workflows** and **Queues** if cross-Bot Dreaming exceeds the 15-minute DO alarm limit or if push, email, and Trigger fan-out requires queued delivery.

**Exit criteria:** User assigns tasks by email, switches themes across all Surfaces, and runs Desktop on Windows and Linux.

---

## Phase 3+ Backlog

| Item | Notes |
|---|---|
| Multi-user / Workspace | Invitations, roles (`owner`, `member`, `viewer`), Workspace ownership migration, per-member Policy ceilings, and strict zero-entitlement-pooling guards between human Coding Agent logins |
| Messaging apps | Telegram (User-owned bot token), followed by WhatsApp and iMessage with explicit E2E and relay privacy disclosures. Never index third-party contacts without consent |
| Ambient Surfaces & iOS | Expo iOS app (APNs push, App Store review), BYOK voice briefings, and glanceable Watch or CarPlay `Needs you` Approvals |
| Managed credits | Introduce only when Duck Bot defines a paid billing model while keeping BYOK permanent |
| Browser automation | Last-resort fallback after Apps and MCP: isolated Cloud Browser with Live Takeover (zero Secret screenshots) and Teach-by-Demo recording into commit-pinned Skills |
