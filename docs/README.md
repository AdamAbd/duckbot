# Duck Bot — Development Plan

Duck Bot is an always-on AI platform. Each User owns one or more **Bots** that work proactively, starting with a **Chief of Staff**. The User can access a Bot from web, Desktop, and (in Phase 2) mobile with one shared UI and logic layer.

The design follows the Agent Harness framework from Sarah (Composio), ["I reverse engineered Grok Bot, Muse and Instinct"](https://x.com/sarahfim/status/2125402373149557079). A Model is only the core. The surrounding harness makes a Bot useful across five components: **Tools, Surface, Memory, Proactivity, and Permissions**.

> Bold terms refer to [GLOSSARY.md](../GLOSSARY.md). Hard-to-reverse architecture decisions live in [docs/adr/](./adr).

## Reading Order

| # | Document | Contents |
|---|---|---|
| 1 | [GLOSSARY.md](../GLOSSARY.md) | Domain vocabulary: Bot, Brain, Surface, Routine, Dreaming, Policy, Desk, Task |
| 2 | [architecture/harness.md](./architecture/harness.md) | Mapping of the 5 harness components across Phases 1, 2, and 3+, including Dreaming and Usage |
| 3 | [architecture/routes.md](./architecture/routes.md) | Canonical route table across web, Desktop, and mobile |
| 4 | [architecture/chat.md](./architecture/chat.md) | Chat UX (bubbles, Worked Trace, steer, Stop, message actions) and chat component mapping |
| 5 | [roadmap/phase-1.md](./roadmap/phase-1.md) | Phase 1: M1 Foundation, M2 Harness, and M3 Computer & Coding Agents |
| 6 | [roadmap/phase-2.md](./roadmap/phase-2.md) | Phase 2: M4–M8 (Mobile, OpenUI, Multi-Bot, Group, Channel, Kanban, MCP Control Plane, Email, Theme, Desktop Win/Linux) and Phase 3+ |
| 7 | [architecture/monorepo.md](./architecture/monorepo.md) | Monorepo layout, shared packages, tech stack, DevEx, testing, and observability |
| 8 | [architecture/cloudflare.md](./architecture/cloudflare.md) | Cloudflare services, Durable Objects, data placement, and platform limits |
| 9 | [architecture/bridge.md](./architecture/bridge.md) | Web-to-Desktop Bridge, Pairing, and Coding Agent invocation |
| 10 | [analysis/scheduled-coding-agents.md](./analysis/scheduled-coding-agents.md) | Evaluation of ToS, execution security, and reliability for scheduled Coding Agents |
| 11 | [roadmap/phase-3.md](./roadmap/phase-3.md) | Deploy on your cloud proposal, provider requirements and recovery tests |
| 12 | [roadmap/phase-3-computers.md](./roadmap/phase-3-computers.md) | M13–M18 proposal for screen control, terminal access, wake and remote login. Includes the ComputeSDK review. |
| 13 | [roadmap/phase-3-ui.md](./roadmap/phase-3-ui.md) | M19–M24 proposal for Solid Layers, raised controls and the Base UI migration. |
| 14 | [roadmap/phase-3-expansion.md](./roadmap/phase-3-expansion.md) | M25–M29 proposal for native Model Effort adapters, 4-layer Model catalog, Stateless Push Relay ([ADR 0013](./adr/0013-self-hosting-and-push-relay.md)), iOS, messaging Surfaces, shared Bots, and Cloud Browser. |
| 15 | [roadmap/phase-3-observability.md](./roadmap/phase-3-observability.md) | M30–M33 proposal for Cloudflare Native Observability and Issues, PostHog flags and privacy-mode AI metrics, Sentry cross-platform crashes and agent tracing, and Better Stack Free uptime. |
| 16 | [roadmap/phase-3-apps.md](./roadmap/phase-3-apps.md) | M34–M35 proposal for direct MCP sign-in and App Accounts ([ADR 0015](./adr/0015-direct-mcp-first.md)) |
| 17 | [roadmap/phase-3-models.md](./roadmap/phase-3-models.md) | M36, M37, and M44 proposal for Model options, one Coding Agent row for each computer, and Advanced Models for decisions, images, voice, and live voice |
| 18 | [roadmap/phase-3-cli.md](./roadmap/phase-3-cli.md) | M38–M40 proposal for a command line tool that pairs a server, folder access from each Surface, and Coding Agents for each computer |
| 19 | [roadmap/phase-3-account.md](./roadmap/phase-3-account.md) | M41–M42 proposal for the account picture, the device list, password change and reset, data download, and account deletion |
| 20 | [roadmap/phase-3-notifications.md](./roadmap/phase-3-notifications.md) | M43 proposal for the Notifications tab, the device list, a test notification, and quiet hours |
| 21 | [roadmap/phase-3-skills.md](./roadmap/phase-3-skills.md) | M45 proposal for the Skill catalog with topics, a ranked list, safety checks, and own Skills |
| 22 | [roadmap/phase-3-ready-made-bots.md](./roadmap/phase-3-ready-made-bots.md) | M46 proposal for a tab with official Bots that the User adds as a copy |
| 23 | [roadmap/phase-3-email.md](./roadmap/phase-3-email.md) | M47 proposal for Bot email with Cloudflare or Resend ([ADR 0016](./adr/0016-email-for-bots-byok.md)) |
| 24 | [roadmap/phase-3-admin.md](./roadmap/phase-3-admin.md) | M48 proposal for the owner page with analytics and the catalogs of Skills and Bots ([ADR 0017](./adr/0017-admin-owner-only.md)) |
| 25 | [roadmap/phase-3-performance.md](./roadmap/phase-3-performance.md) | M49–M50 proposal for a lower server cost and fast pages and chats |
| 26 | [analysis/phase-1-2-audit.md](./analysis/phase-1-2-audit.md) | Audit scores for Phase 1 and Phase 2, and the Entry Gate for Phase 3 |
| 27 | [analysis/phase-3-feature-inventory.md](./analysis/phase-3-feature-inventory.md) | Routes, actions, recovery paths, and missing states of the 21 feature groups before the visual change |
| 28 | [analysis/settings-dialog-base-ui.md](./analysis/settings-dialog-base-ui.md) | Comparison of the Settings Modal on Radix UI and Base UI, and the result for the migration |
| 29 | [analysis/decision-model-cases.md](./analysis/decision-model-cases.md) | Labeled test set of the Decision Model, for the check of the owner |
| 30 | [analysis/opencode-vendor-policy.md](./analysis/opencode-vendor-policy.md) | Vendor policy check and permission trial of OpenCode, for the decision of the owner |
| 31 | [testing.md](./testing.md) | Test commands, mobile test environments, and browser runtime research |

## Core Principles

1. **One login equals one person** through Phase 2 ([ADR 0006](./adr/0006-single-user-accounts.md)).
2. **BYOK for all third-party services** (Model, Composio, Instabox, and Infisical). This includes email for Bots after M47. The current code still uses an operator domain ([ADR 0007](./adr/0007-byok-everything.md), [ADR 0016](./adr/0016-email-for-bots-byok.md)).
3. **Interactive Brain.** A User can select a Coding Agent for direct chat. Background work uses BYOK Models ([ADR 0012](./adr/0012-interactive-agent-brain.md)).
4. **Official interfaces only for Usage.** Vendor session limits never come from local tokens or undocumented endpoints ([ADR 0009](./adr/0009-usage-official-interfaces-only.md)).
5. **API over Browser.** Bots operate Apps through direct MCP first, then Composio ([ADR 0015](./adr/0015-direct-mcp-first.md)). Browser automation is the last resort.
6. **Proactive over Reactive.** Routine, Trigger, Heartbeat, and Dreaming are core features, not add-ons.
7. **Security by Design.** More autonomy requires stricter Policies, tighter execution isolation, and Vault Secret handling ([ADR 0008](./adr/0008-vault-secrets-never-in-context.md)).
8. **Shared everything.** Developers write each screen once and run it on web, Tauri, and Expo ([ADR 0004](./adr/0004-shared-ui-platform-files.md)).
9. **Bots live in the cloud.** User machines only run heavy or local tasks ([ADR 0001](./adr/0001-bot-durable-object-schedules-computer-executes.md)).

## Phase Summary

| Phase | Focus | Surfaces | Outcome |
|---|---|---|---|
| **1 — M1** Foundation | Monorepo (`vp`), auth (Google/GitHub/email), BYOK chat, Composer, Usage, observability | Web, Desktop (macOS) | The User signs in, saves a Model BYOK Key, and chats with the Chief of Staff |
| **1 — M2** Harness | Memory, Dreaming, Routine (chat-only + week agenda), Trigger, Heartbeat, Policy, Vault (built-in + Infisical), Apps, Skills (`/`), Task List, Desk | Web, Desktop | The Bot works proactively, remembers the User, and asks for Approval correctly |
| **1 — M3** Computer & Coding Agents | Instabox, Bridge, Claude Code/Codex/Antigravity (`agy`), scheduled Coding Agents (per-vendor policy) | Web, Desktop | The Bot runs code on Desktop or Computer, including unattended Runs |
| **2 (M4–M8)** | M4 Mobile Android & OpenUI, M5 Multi-Bot, M6 Group & Channel, M7 Kanban & MCP Control Plane, M8 Email, Theme & Desktop Win/Linux | + Mobile, Email | A team of Bots owned by one User collaborates across Surfaces |
| **3 Entry Gate** | [Defects EG-01 to EG-12](./analysis/phase-1-2-audit.md) | Web, Desktop and mobile | Phase 1 and Phase 2 work safely before a Phase 3 release. |
| **3 (M9–M12) · Proposal** | [Deploy on your cloud](./roadmap/phase-3.md) | Web, Desktop and mobile | The User installs Duck Bot on Cloudflare. A second provider enters testing. |
| **3 (M13–M18) · Proposal** | [View and control](./roadmap/phase-3-computers.md) | Web, Desktop and mobile | The User can view and control a Computer or paired Desktop. |
| **3 (M19–M24) · Proposal** | [Solid Layers](./roadmap/phase-3-ui.md) | Web, Desktop and mobile | The User sees one solid style with raised controls on each Surface. |
| **3 (M25–M29) · Proposal** | [Model Effort, Surfaces, and Shared Bots](./roadmap/phase-3-expansion.md) | + iOS, Telegram, WhatsApp, iMessage | Native Effort adapters, 4-layer Model catalog, Push Relay ([ADR 0013](./adr/0013-self-hosting-and-push-relay.md)), messaging Surfaces, shared Bots, and Cloud Browser. |
| **3 (M30–M33) · Proposal** | [Observability, Crashes, and Feature Flags](./roadmap/phase-3-observability.md) | Web, Desktop and mobile | The operator finds failures without access to chat text. |
| **3 (M34–M35) · Proposal** | [Direct Apps and App Accounts](./roadmap/phase-3-apps.md) | Web, Desktop and mobile | The User connects Apps such as Notion without a Composio Key and uses up to 5 accounts for each App. |
| **3 (M36, M37, M44) · Proposal** | [Model Options and Advanced Models](./roadmap/phase-3-models.md) | Web, Desktop and mobile | The User selects options for each Model, and Models for decisions, images, voice, and live voice. |
| **3 (M38–M40) · Proposal** | [Command Line, Folder Access, and Coding Agents](./roadmap/phase-3-cli.md) | Web, Desktop, mobile, and servers | The User pairs a server with one command and manages folders and Coding Agents from each Surface. |
| **3 (M41–M42) · Proposal** | [Account, Devices, and User Data](./roadmap/phase-3-account.md) | Web, Desktop and mobile | The User logs out other devices, downloads all data, and deletes the account. |
| **3 (M43) · Proposal** | [Notifications](./roadmap/phase-3-notifications.md) | Web, Desktop and mobile | The User selects what to hear about, on which device, and when. |
| **3 (M45) · Proposal** | [Skill catalog](./roadmap/phase-3-skills.md) | Web, Desktop and mobile | The User finds a safe Skill by topic and adds their own Skills. |
| **3 (M46) · Proposal** | [Ready-made Bots](./roadmap/phase-3-ready-made-bots.md) | Web, Desktop and mobile | The User adds an official Bot for a task and starts a chat. |
| **3 (M47) · Proposal** | [Email for Bots](./roadmap/phase-3-email.md) | Web, Desktop and mobile | The User connects Cloudflare or Resend, and all Bots send and receive email. |
| **3 (M48) · Proposal** | [Admin](./roadmap/phase-3-admin.md) | Web, Desktop and mobile | The owner sees how Duck Bot is used, manages the catalogs, and stops a dangerous Skill. |
| **3 (M49–M50) · Proposal** | [Server Cost and Speed](./roadmap/phase-3-performance.md) | Web, Desktop and mobile | Pages and chats open fast, and each User causes less server work. |

## Rejected Research Takeaways

Duck Bot explicitly rejects these patterns from competitor research:

- **Per-Bot spend or money amounts in the UI:** Conflicts with the calm UI rule (no costs shown on Kanban cards, Worked Trace, or Usage).
- **Slack "Also send to Channel" and separate Threads view:** Creates duplicate noise; replies appear in Desk (`Done while you were away`).
- **Per-Bot themes or identity colors:** The Bot Tint in Groups and Channels is the only exception. Conflicts with the unified calm design system ([phase-2.md](./roadmap/phase-2.md#theme-and-avatars)).
- **Model selector pill in the chat header:** The Bot Identity in the Top Bar shows the active Model but does not change it. The User selects Models in Settings and Bot Panel.
- **Free fallback Model.** The User must supply a BYOK Model for background work and failover.
- **Indonesian-first UI copy:** Duck Bot UI copy is English only.
- **Dynamic Workers / operator-paid sandbox:** Conflicts with [ADR 0001](./adr/0001-bot-durable-object-schedules-computer-executes.md) and [ADR 0007](./adr/0007-byok-everything.md).
- **Drag-to-schedule Routine calendar:** Routines are created, edited, and paused in chat only; `/routines` is a read-only week agenda.
- **OpenMausBot parallel lists (`X5`):** Duck Bot has one Sidebar. The main items are above the list of Bots, Groups, and Channels.
- **Document-style or activity-first Bot turns (chat directions B and C):** Bot replies stay grey bubbles in every chat ([chat.md](./architecture/chat.md)).
- **Queue or steer setting for messages sent while a Bot works:** A new message always steers the current turn.
- **Status dots in the Sidebar:** Rows use the unread badge and a plain-words status line.
- **Empty chat layout (centred Composer, a prompt line, and buttons below the Composer):** A new chat is a normal thread that starts with an introduction from the Bot ([chat.md](./architecture/chat.md#new-chat)).
- **Live thinking text:** The working Worked Trace shows the step name and elapsed time only. Thinking text shows only in Advanced Mode, in the open Worked Trace.
- **Retry that keeps the earlier reply:** `Retry` replaces the earlier reply.
- **Actions under every reply:** Message actions show beside the bubble on hover, or after press and hold on mobile ([chat.md](./architecture/chat.md#message-actions)).
- **Reactions as Approvals:** Only the buttons on an Approval card approve or deny.
- **Old AI SDK Elements registry (`elements.ai-sdk.dev`):** Replaced by shadcn AI Elements ([ADR 0011](./adr/0011-chat-components-shadcn-ai-elements.md)).
- **UI SDK (`@ui-sdk/react`):** Duck Bot uses shadcn/ui on Base UI. UI SDK is in beta ([ADR 0014](./adr/0014-shadcn-base-ui.md)).

## References

- Previous project: `twibbot/app` (private). Each document notes which patterns Duck Bot reuses and which patterns it improves.
- [Vercel Board](https://vercel.com/docs/board): reference model for Channel, Thread, and Task.
- [OpenUI (Thesys)](https://github.com/thesysdev/openui): Generative UI spike (Web and Android) passed with a live BYOK Model (`gpt-6-luna`, 7/7 runs, 0 parse errors). See [roadmap/phase-2.md](./roadmap/phase-2.md#m4--mobile-android-and-generative-ui) and [ADR 0002](./adr/0002-agents-sdk-host-tanstack-ai-loop.md).
- Visual roadmap, flowchart, components, and research: Figma file **Duck Bot**:
  - `Duck Bot Page`: `Development Plan` (boards `01 Overview` through `14 Phase 3 · Direct Apps and App Accounts`) and `Duck Bot Flowchart` (14 lanes, `A`–`N`). Since 22 December 2026, each feature has its own page. Since 26 December 2026, there are 21 pages (`01` to `21`), and [phase-3-ui.md](./roadmap/phase-3-ui.md#feature-groups) lists them. The screen IDs keep these letters. Phase 1 flowchart lanes show the Phase 2 sidebar and multi-Bot sample data as an end-product preview. First-run screens `A2–A6` hide other Bots, Groups, and Channels.
    - Lanes `A–C`: `A` First run, `B` Chat, `C` Approvals & secrets. Lanes `D–F`: `D` Desk & memory, `E` Routines, `F` Computer & coding agents.
    - Desktop lanes `G–J`: `G` Settings (with User Menu and Notifications), `H` Settings drill-ins, `I` Bots, groups, channels & tasks, `J` Bot settings.
    - Auth and mobile lanes `K–N`: `K` Sign in & mobile auth, `L` Mobile, `M` Mobile settings, `N` Mobile bot settings.
  - [Desktop edge cases](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2235-170323) use the [Desktop recovery components](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2235-170088) and the existing Page Shell components.
    - D1–D6 show startup, Keychain access, network errors, and sign-in recovery.
    - D7–D8 show Pairing errors on the web. D9–D10 show partial results for `Pause all Runs`.
    - [D11 and D12](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2237-233423) show the browser after sign-in and the Bot Panel over the chat.
  - `Duck Bot Components`: `Cover`, `Flow Components`, `Feature Components`, `Page Shell`, and `Solid Layers Components`. The five `Global` pages have the shared components. Each feature page has its own components ([rules](./roadmap/phase-3-ui.md#figma-components)).
  - [Research · Liquid Glass](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2297-314356) is a record of the glass design that the owner rejected on 22 December 2026.
  - `Competitor`: 5 comparison boards.
  - `Research` pages: `Research · OpenBot`, `Research · OpenMausBot`, `Research · ChatGPT Dots`, `Research · Coworkers`, and `Research · Slack`.

## Design Backlog

These documented flows still need dedicated Figma screens:

- **Approvals and Policy:** *Act freely* Auto-Review toggle.
- **Memory:** Shared User Memory controls.
- **Computer and Coding Agents:** Desktop tray `"Stop all"` kill switch, Run metadata (auth source, branch), PR result, scheduled Runs, and KV-blocked state.
- **Settings and Skills:** Skill update diff review (opens from `G34`), MCP sign-in (M34), and Add Secret.
- **Collaboration (Phase 2):** Bot, Group, and Channel creation, Group Responder Mode selector (`I3`), Handoff Card `Pause`/`Reassign` (`I2`), R2 report link, and Task dependencies/Lease (`I7`).
- **Phase 2 Surfaces:** MCP Control Plane OAuth 2.1 and mobile-to-Desktop command flow.
