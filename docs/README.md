# Duck Bot — Development Plan

Duck Bot is an always-on AI platform. Each User owns one or more **Bots** that work proactively, starting with a **Chief of Staff**. The User can access a Bot from web, desktop, and (in Phase 2) mobile with one shared UI and business logic layer.

The design follows the Agent Harness framework from Sarah (Composio), ["I reverse engineered Grok Bot, Muse and Instinct"](https://x.com/sarahfim/status/2125402373149557079). A Model is only the core. The surrounding harness makes a Bot useful across five components: **Tools, Surface (Channels), Memory, Proactivity, and Permissions**.

> Bold terms refer to [GLOSSARY.md](../GLOSSARY.md). Hard-to-reverse architecture decisions are recorded in [docs/adr/](./adr).

## Reading Order

| # | Document | Contents |
|---|---|---|
| 1 | [GLOSSARY.md](../GLOSSARY.md) | Domain vocabulary: Bot, Brain, Surface, Routine, Dreaming, Policy, Desk, Task |
| 2 | [architecture/harness.md](./architecture/harness.md) | Mapping of the 5 harness components across Phases 1, 2, and 3+, including Dreaming |
| 3 | [roadmap/phase-1.md](./roadmap/phase-1.md) | Phase 1: M1 Foundation, M2 Harness, and M3 Computer & Coding Agents |
| 4 | [roadmap/phase-2.md](./roadmap/phase-2.md) | Phase 2: M4–M8 (Mobile, OpenUI, Multi-Bot, Group, Channel, Kanban, Email, Theme, Desktop Win/Linux) and Phase 3+ |
| 5 | [architecture/monorepo.md](./architecture/monorepo.md) | Monorepo layout, shared packages, tech stack, DevEx, testing, and observability |
| 6 | [architecture/cloudflare.md](./architecture/cloudflare.md) | Cloudflare services, Durable Objects, data placement, and platform limits |
| 7 | [architecture/bridge.md](./architecture/bridge.md) | Web-to-Desktop Bridge, Pairing, and Coding Agent invocation |
| 8 | [analysis/scheduled-coding-agents.md](./analysis/scheduled-coding-agents.md) | Evaluation of ToS, execution security, and reliability for scheduled Coding Agents |

## Core Principles

1. **One account equals one person** through Phase 2 ([ADR 0006](./adr/0006-single-user-accounts.md)).
2. **BYOK for all third-party services** (Model, Composio, Instabox, and Infisical). Email in Phase 2 is the only exception ([ADR 0007](./adr/0007-byok-everything.md)).
3. **API over Browser.** Bots operate Apps through Composio and MCP. Browser automation is the last resort.
4. **Proactive over Reactive.** Routine, Trigger, Heartbeat, and Dreaming are core features, not add-ons.
5. **Security by Design.** More autonomy requires stricter Policy rules, tighter execution isolation, and Vault Secret handling ([ADR 0008](./adr/0008-vault-secrets-never-in-context.md)).
6. **Shared everything.** Developers write each screen once and run it on web, Tauri, and Expo ([ADR 0004](./adr/0004-shared-ui-platform-files.md)).
7. **Bots live in the cloud.** User machines only execute heavy or local tasks ([ADR 0001](./adr/0001-bot-durable-object-schedules-computer-executes.md)).

## Phase Summary

| Phase | Focus | Surfaces | Outcome |
|---|---|---|---|
| **1 — M1** Foundation | Monorepo (`vp`), auth, BYOK chat, Composer, observability | Web, Desktop (macOS) | The User signs in and chats with the Chief of Staff on web and desktop |
| **1 — M2** Harness | Memory, Dreaming, Routine, Trigger, Heartbeat, Policy, Vault (built-in + Infisical), Apps, Skills, Task, Desk | Web, Desktop | The Bot works proactively, remembers the User, and asks for Approval correctly |
| **1 — M3** Computer & Coding Agents | Instabox, Bridge, Claude Code/Codex/agy, scheduled Coding Agents (per-vendor policy) | Web, Desktop | The Bot runs code on the Desktop or Computer of the User, including unattended Runs |
| **2 (M4–M8)** | M4 Mobile Android & OpenUI, M5 Multi-Bot, M6 Group & Channel, M7 Kanban, M8 Email, Theme & Desktop Win/Linux | + Mobile, Email | A team of Bots owned by one User collaborates across Surfaces |
| **3+** | Multi-user / Workspace, messaging apps (Telegram, WhatsApp, iMessage), iOS, managed credits, browser automation | + Telegram, WhatsApp, iMessage | Multi-user expansion and additional Surfaces |

## References

- Previous project: `twibbot/app` (private). Each document notes which patterns Duck Bot reuses and which patterns it improves.
- [Vercel Board](https://vercel.com/docs/board): reference model for Channel, Thread, and Task.
- [OpenUI (Thesys)](https://github.com/thesysdev/openui): Generative UI spike (Web and Android) passed with a mock LLM. See [roadmap/phase-2.md](./roadmap/phase-2.md#m4--mobile-android-and-generative-ui) and [ADR 0002](./adr/0002-agents-sdk-host-tanstack-ai-loop.md).
- Visual roadmap boards: Figma file **Duck Bot** → page `Pages` → section `Development Plan` (6 frames synced with these documents).
