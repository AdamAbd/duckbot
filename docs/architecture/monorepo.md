# Monorepo and Shared Cross-Platform Architecture

Duck Bot uses one `vp` and pnpm workspace monorepo. Developers write each screen once and run it on web, Tauri desktop, and Expo mobile ([ADR 0004](../adr/0004-shared-ui-platform-files.md)). This layout comes from `twibbot/app`, where it already works in production.

## Directory Structure

```
duckbot/
├── apps/
│   ├── web/            TanStack Start on Cloudflare Workers
│   │                   (SSR UI, HTTP/WebSocket API, Durable Object exports)
│   ├── desktop/        Tauri 2 bundling the SPA build of apps/web (macOS first)
│   │   └── src-tauri/  Embedded Rust daemon (tray, autostart, keyring, Coding Agent runner)
│   └── mobile/         Expo and Expo Router (Phase 2, Android first)
├── packages/
│   ├── features/       Platform-neutral screens and flows (chat, desk, routines, settings)
│   ├── ui/             One prop contract: name.web.tsx (shadcn) and name.native.tsx (RNR + Uniwind)
│   ├── tokens/         theme.css: single source of colors, radii, and fonts
│   ├── data/           API contracts, TanStack Query hooks, and WebSocket client to BotAgent DO
│   ├── domain/         Zod schemas and pure rules (Action Class, cron + IANA timezone, vendor policy)
│   ├── harness/        BotAgent DO internals split by harness component (see below)
│   └── db/             Drizzle D1 schema and migrations
├── docs/               Architecture, roadmap, ADRs, and analysis documents
├── GLOSSARY.md         Canonical domain vocabulary (ASD-STE100 Technical Names)
└── AGENTS.md           Concise root guide; each app has its own AGENTS.md
```

### Dependency Rules (Downward Only)

```mermaid
flowchart TD
  web[apps/web] & desktop[apps/desktop] & mobile[apps/mobile] --> features
  web --> harness
  features --> ui & data
  ui --> tokens
  data --> domain
  harness --> domain & db
```

- `packages/features` must **never** call TanStack Start server functions directly. Desktop and mobile have no same-origin server, so all data access goes through `packages/data` (HTTP and WebSocket).
- Only the Cloudflare Worker imports `packages/harness`. UI packages never import it.
- `packages/domain` has zero platform-specific dependencies.

### `packages/harness` Layout

Split by harness component from day one to avoid repeating the 4,700-line `bot-agent.ts` file from `twibbot/app`:

```
harness/
├── bot/            Thin BotAgent class (wiring and lifecycle)
├── turn/           Work turn orchestration: context, TanStack AI chat() loop, loop guards
├── tools/          Tool registry and Action Classes; apps/ (Composio), skills/, terminal/, coding-agent/
├── memory/         Profile, Activity Log, Long-term Memory (Vectorize), Dreaming, Memory Changelog
├── proactivity/    Routine (cron + timezone), Trigger, Heartbeat, Run, Missed Run, Task, Desk
├── permissions/    Policy, Approval (ApprovalStore), Vault (built-in and Infisical)
└── surfaces/       WebSocket hub; email adapter (Phase 2)
```

## Platform Sharing Matrix

| Layer | Web | Desktop (Tauri) | Mobile (Expo) |
|---|---|---|---|
| Screens (`features`) | Shared | Shared (SPA bundle) | Shared |
| Components (`ui`) | `.web.tsx` (shadcn) | `.web.tsx` | `.native.tsx` (RNR + Uniwind) |
| Tokens (`tokens`) | Tailwind CSS v4 | Tailwind CSS v4 | Uniwind |
| Data (`data`) | Query + WebSocket | Query + WebSocket | Query + WebSocket (`xhrHttpStream` / `expo/fetch`) |
| Auth | Cookie | Bearer (`keyring` Keychain) | `@better-auth/expo` + SecureStore |
| Composer | Tiptap | Tiptap | Tiptap via Expo DOM + native fallback |
| Avatar (`duckvatar`) | React SVG | React SVG | `react-native-svg` or Expo DOM (no RN export yet) |
| Native features | — | Bridge daemon, tray, notifications | FCM push notifications |

Tauri bundles the static SPA instead of loading a remote URL so remote web content never gains native IPC access. Tauri capabilities allow only an explicit list of commands.

## Tech Stack (Verified December 2026)

| Area | Choice |
|---|---|
| Toolchain | Vite+ (`vite-plus` 1.9.x, CLI `vp`): `vp dev`, `vp build`, `vp check` (Oxfmt, Oxlint, tsgolint), `vp test` (Vitest), `vp run` |
| Web framework | TanStack Start, Router, Query, and Form |
| AI | `@tanstack/ai` 1.11.x (`chat()`, `toWebSocketResponse`, `useChat`, `interrupts`/`resolveInterrupt`, AG-UI), hosted on `agents` 0.35.x ([ADR 0002](../adr/0002-agents-sdk-host-tanstack-ai-loop.md)) |
| Markdown and typography | `@tanstack/markdown` 1.2.x (`/react`, `/extensions/streaming`) plus `shadcn/typeset` (`typeset-chat`); Tiptap 3.x for chat input |
| Styling | Tailwind CSS v4, shadcn 4.x (select Radix explicitly because Base UI is now default: `radix-nova` and `radix-rhea`), `cn` |
| Generative UI (Phase 2) | OpenUI (`@openuidev/react-lang` 1.2.x, `@openuidev/react-ui` 0.20.x on web, approximately 20 custom native components in `packages/ui`); Approval cards remain server-rendered from `ApprovalStore` |
| Desktop | Tauri 2 (`@tauri-apps/cli` 2.13.x), embedded Rust daemon in `src-tauri/`, `TrayIconBuilder`, `plugin-autostart`, Rust `keyring` crate for OS Keychain (or `plugin-stronghold`) |
| Mobile (Phase 2) | Expo (SDK 54+), Expo Router, React Native Reusables (`@react-native-reusables/cli --styling-library uniwind`), `uniwind` 1.14.x (no `tailwind.config`) |
| Backend | Cloudflare Workers and Durable Objects ([cloudflare.md](./cloudflare.md)) |
| Database | Cloudflare D1 and Drizzle ORM |
| Auth | `better-auth` 1.7.x (email and password, GitHub OAuth; `bearer()` plugin; `@better-auth/expo` + SecureStore) |
| Integrations | Composio (Tool Router v3.1, BYOK), Instabox (BYOK), Infisical (REST v4 + hosted Agent Vault proxy, User-owned) |

## DevEx and Code Quality

| Tool | Purpose |
|---|---|
| **Vite DevTools + TanStack Devtools** | `@vitejs/devtools` (0.9.x, experimental) alongside `@tanstack/react-devtools` (0.10.x) and `@tanstack/react-ai-devtools` (1.0.x). Place `devtools()` first in the Vite plugins array. Pin pre-1.0 versions and verify side-by-side operation in M1 |
| **React Doctor** | `react-doctor` (0.9.x, pinned) and `oxlint-plugin-react-doctor` inside `vp` Oxlint for React, accessibility, and architecture checks |
| **`vp check` and `vp test`** | Formatting (Oxfmt), linting (Oxlint), type-checking (tsgolint), and unit tests (Vitest) in CI |

> Note: The `shadcn` CLI has no `shadcn lint` command. Token and component rules run through Oxlint (`vp check`) and `react-doctor`.

## Testing

- **Model providers:** [`emulate`](https://github.com/vercel-labs/emulate) 0.15.x (`@emulators/ai`) supplies deterministic OpenAI and Anthropic responses (streaming, tool loops, 429 `retry-after`, stalls, and disconnects) in CI without live API keys.
- **Harness E2E:** An echo Model with probes (`/tool`, `/memory`, `/slowstep`) tests Policy, Approval, and Memory end to end.
- **Third-party services:** CI tests Composio, Instabox, Infisical, and Coding Agents against fakes only. Live services receive manual verification as part of milestone exit criteria.
- **Time:** All Routine, Heartbeat, and Dreaming logic accepts an injectable fake clock to verify timezone and DST behavior.
- **Cloudflare live test budget:** Maximum US$1 per service per live verification session.

## Observability

| Source | Purpose |
|---|---|
| Cloudflare Workers Logs and Observability | Worker and Durable Object logs, traces, and errors |
| Cloudflare AI Gateway | Model call logs, latency, cost tracking, and rate limits |
| Better Stack | Log aggregation from Cloudflare Workers (Logpush or Tail Worker), web, desktop, and mobile; uptime monitors and alerts (provisioned when Phase 1 completes) |

**Mandatory privacy rule:** Chat contents, Memory contents, and Secret values must **never** enter any log stream. Log only IDs, durations, statuses, and byte sizes. Enforce scrubbing with automated tests.
