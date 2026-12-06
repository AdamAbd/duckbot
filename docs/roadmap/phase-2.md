# Phase 2 — Multi-Bot, Collaboration, and Mobile

**Goal:** One User operates a team of Bots that collaborate in Groups, Channels, and Kanban, with full access on Android and email. Phase 2 remains **single-user** ([ADR 0006](../adr/0006-single-user-accounts.md)): every space contains one User and multiple Bots.

Phase 2 consists of five milestones (**M4–M8**), matching the Figma roadmap board.

---

## M4 — Mobile (Android) and Generative UI

| Area | Work |
|---|---|
| App | Build Expo (SDK 54+) and Expo Router in `apps/mobile` using the shared `packages/features`, `data`, `domain`, and `tokens` packages |
| UI | Implement `name.native.tsx` (React Native Reusables installed with `--styling-library uniwind` plus `uniwind` 1.14.x) for every screen component ([ADR 0004](../adr/0004-shared-ui-platform-files.md)) |
| AI Streaming | Connect via WebSocket to `BotAgent` DO and/or the official TanStack AI React Native transport (`xhrHttpStream()` with server `toHttpResponse`) |
| Composer | Embed Tiptap 3.x inside an Expo DOM component (`width: 100%` on root, `ResizeObserver` 40–220 px height bridge, 1-line placeholder, explicit exit code-block button, disable autocapitalize on `pre`/`code`, idempotent `onReady`, Markdown/JSON payload, floating `@`/`$` popover above composer) plus an 8s native fallback. Verified on real Android 16 + Google WebView 158 + Gboard (1.3s warm, 88–165 ms Tiptap init) |
| Generative UI (OpenUI) | Roll out `@openuidev/react-lang` 1.2.x (`@openuidev/react-ui` on web and native components in `packages/ui`: Card, Stack, Text, Button, Buttons, ChoiceList, Form, Input, Select, Checkbox, FollowUps) for choice cards and forms. Verified on real Android with live BYOK Model (`gpt-6-luna`: 7/7 valid syntax, 0 parse errors, 1.7–3.4s TTFT, ~$0.00085 for 7 runs, `formState` fields wrapped as `{ value }`). **Mandatory security rule:** Approval cards must still render from server `ApprovalStore`, never from model-generated OpenUI Lang, and `formState` must pass server Zod validation |
| Auth | Integrate `@better-auth/expo` with SecureStore |
| Push | Add FCM notifications for Desk and Approval with inline Approve and Deny actions |
| Bridge | Send commands from mobile to Desktop through `DesktopRelay` with no protocol changes |

**Exit criteria:** Every Phase 1 screen works identically on Android, Tiptap passes real-device Android and IME rules, OpenUI renders streamed BYOK Model output with Zod-validated `formState`, and the User can resolve Approvals directly from push notifications.

## M5 — Multi-Bot

- The User can create multiple Bots. Each Bot has its own persona, Brain, Policy, Skills, Routines, and Memory.
- **Shared User Memory:** All Bots share Profile. Long-term Memory remains private per Bot unless the User marks an entry as shared.
- **Bot-to-Bot delegation:** Support `delegate_task` and `message_bot` with strict hop limits and per-Bot daily Run budgets. The Chief of Staff can coordinate specialist Bots.
- Multiple Bots share one Computer with separate working directories and separate `execute` Policies.
- Composer `@` mentions include other Bots.

## M6 — Group and Channel

### Group
A **synchronous** conversation between one User and multiple Bots.

- One **lead Bot** selects which Bot replies.
- A round limit prevents endless Bot-to-Bot loops.
- Every Bot follows its own Policy.
- Runtime: one `GroupDO` per Group.

### Channel
An **asynchronous** Slack-style topic space based on [Vercel Board](https://vercel.com/docs/board) (`Board -> Channel -> Thread -> Message`).

| Concept | Duck Bot Behavior |
|---|---|
| Channel | A named topic such as `#inbox-triage` or `#repo-duckbot`. The User and selected Bots are members (single-user only) |
| Thread | An opening post (Routine result, finding, or report) and its replies |
| Message | Markdown, `key=value` labels, attachments, and structured cards (for example, Approval cards) |
| Subscriptions | Bots subscribe to Channels and wake on new Threads through internal Triggers |

Routine outputs can post to a target Channel instead of only to Desk. Runtime: one `ChannelDO` per Channel.

## M7 — Kanban Board

Kanban is a **board view** over all Tasks owned by the User (Vercel Board does not include a kanban view).

- Columns map to Task status: `todo`, `in_progress`, `blocked`, and `done`.
- Each card shows the assigned Bot, origin, dependencies, linked Channel Thread or pull request, and cost.
- **Lease:** A Bot claiming a Task holds a time-limited lease so two Bots never work on the same Task. If the lease expires, the Task returns to `todo`.
- Tasks link directly to Channel Threads for discussion.

## M8 — Email, Theme, and Desktop Windows/Linux

### Email

| Direction | Default | Optional |
|---|---|---|
| Inbound | Cloudflare Email Routing (unlimited), one address per Bot on the Duck Bot domain | — |
| Outbound | Cloudflare Email Service (Beta: Free plan sends to verified addresses only; Paid plan includes 3,000 emails per month with a conservative new-account daily quota) | BYOK Resend with a User-owned domain |

Email is the only exception to the BYOK principle ([ADR 0007](../adr/0007-byok-everything.md)).

- Inbound email creates a Trigger or work turn. Replies stay inside the same Thread.
- Outbound email always uses Action Class `send`.

### Theme and Avatars
- Support light, dark, and system modes.
- Provide shared theme presets (tweakcn style) in `packages/tokens` across web, desktop, and mobile.
- Render Bot avatars with `duckvatar` (0.1.x, 6 states: `idle`, `thinking`, `working`, `waiting`, `blocked`, `done`). On mobile, render through `react-native-svg` or an Expo DOM component because `duckvatar` has no native React Native export yet.
- Do not support per-Bot themes.

### Desktop Windows and Linux
- Ship signed Windows and Linux builds.
- Verify Windows Coding Agent bridge behavior (`.cmd` wrappers and `PATH` resolution) before release.

### Phase 2 Infrastructure Evaluation
- Evaluate **Cloudflare Workflows** and **Queues** if cross-Bot Dreaming exceeds the 15-minute DO alarm limit or if push, email, and webhook fan-out requires queued delivery.

---

## Phase 3+ Backlog

| Item | Notes |
|---|---|
| Multi-user / Workspace | Invitations, roles (`owner`, `member`, `viewer`), data-ownership migration from User to Workspace, and ToS entitlement guards between humans |
| Messaging apps | Telegram (User-owned bot token), followed by WhatsApp and iMessage (for example, Photon Spectrum or Linq) |
| iOS | Expo codebase is ready. Requires APNs push, real-device iOS Tiptap WebView testing, and App Store review |
| Managed credits | Introduce only when Duck Bot defines a paid billing model |
| Browser automation | Last-resort fallback after Apps and MCP (Cloudflare Browser Rendering or isolated browser) |
