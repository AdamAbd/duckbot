# Monorepo and Shared Cross-Platform Architecture

Duck Bot uses one `vp` and Bun workspace monorepo. Developers write each screen once and run it on web, Tauri Desktop, and Expo mobile ([ADR 0004](../adr/0004-shared-ui-platform-files.md)). This layout comes from `twibbot/app`, where it already works in production.

## Directory Structure

```
duckbot/
├── apps/
│   ├── web/            TanStack Start on Cloudflare Workers
│   │                   (SSR UI, HTTP/WebSocket API, Durable Object exports)
│   ├── desktop/        Tauri 2 bundling the SPA build of apps/web (macOS first)
│   │   └── src-tauri/  Tauri adapter, tray, autostart, and Keychain
│   └── mobile/         Expo and Expo Router (Phase 2, Android first)
├── packages/
│   ├── bridge/         Shared Rust crate for Pairing, folders, relay, and Coding Agent Runs
│   ├── features/       Platform-neutral screens and flows (chat, desk, tasks, routines, settings)
│   ├── ui/             One prop contract: name.web.tsx (shadcn) and name.native.tsx (RNR + Uniwind)
│   ├── tokens/         theme.css: single source of colors, shadows, radii, and fonts
│   ├── data/           API contracts, TanStack Query hooks, and WebSocket client to BotAgent DO
│   ├── domain/         Zod schemas and pure rules (Action Class, schedule + IANA timezone, Effort mapping, vendor policy)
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
  desktop --> bridge[packages/bridge]
  web --> harness
  features --> ui & data
  ui --> tokens
  data --> domain
  harness --> domain & db
```

- `packages/features` must **never** call TanStack Start server functions directly. Desktop and mobile have no same-origin server, so all data access goes through `packages/data` (HTTP and WebSocket).
- Inject platform APIs (OS keyring, native notifications, and deep links) through adapters so `packages/features` stays platform-neutral.
- Only the Cloudflare Worker imports `packages/harness`. UI packages never import it.
- `packages/domain` has zero platform-specific dependencies. It includes the Model catalog with the Effort levels of each BYOK Model, and the `Effort` mapping of each Coding Agent (`Low`/`Medium`/`High`/`Extra`/`Max` -> `low/medium/high/xhigh/max`).
- Tailwind and Uniwind class names must be static strings so the build scanner never drops dynamic classes.

### `packages/harness` Layout

Split by harness component from day one to avoid repeating the 4,700-line `bot-agent.ts` file from `twibbot/app`:

```
harness/
├── bot/            Thin BotAgent class (wiring and lifecycle)
├── turn/           Work turn orchestration: Memory loading, TanStack AI chat() loop, loop guards
├── tools/          Tool registry and Action Classes; apps/ (Composio), skills/, terminal/, coding-agent/
├── memory/         Profile, Profile Proposals, Activity Log, Long-term Memory (Vectorize), Dreaming, Memory Changelog
├── proactivity/    Routine (schedule + timezone), Trigger, Heartbeat, Run, Missed Run, Task, Desk
├── permissions/    Policy, Policy Gate, Approval (ApprovalStore), Vault (built-in and Infisical)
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

Tauri bundles the static SPA instead of loading a remote URL so remote web content never gains native IPC access. Tauri capabilities allow only an explicit list of commands. Tauri uses bearer tokens in the OS keyring rather than cookies because the Tauri WebView rejects `Secure` cookies on localhost.

## Tech Stack (Verified December 2026)

| Area | Choice |
|---|---|
| Toolchain | Vite+ (`vite-plus` 1.11.x, CLI `vp`) with Bun 1.4.x workspaces: `vp dev`, `vp build`, `vp check` (Oxfmt, Oxlint, tsgolint), `vp test` (Vitest), `vp run` |
| Web framework | TanStack Start, Router, Query, and Form |
| AI | `@tanstack/ai` 1.15.x (`chat()`, `decodeWsFrame`/`encodeWsFrame`, `useChat` with `threadId` + `interrupts`/`resolveInterrupts`, AG-UI), hosted on base `Agent` (`agents` 0.37.x) ([ADR 0002](../adr/0002-agents-sdk-host-tanstack-ai-loop.md)) |
| Markdown and typography | `@tanstack/markdown/react` (`Markdown`, 1.2.x, plus `./extensions/streaming`) and `shadcn/typeset` (`typeset-chat`); Tiptap 3.x for chat input |
| Styling | Tailwind CSS v4, shadcn 4.x on Base UI (`base-nova` for UI, `base-rhea` for chat; the migration from Radix UI is complete, see [ADR 0014](../adr/0014-shadcn-base-ui.md)), `cn`. `packages/ui` overrides shadcn text-size defaults to enforce 14 / 12 / 24 (`Button sm` 0.8rem, `DialogTitle` and `DrawerTitle` `text-base`, `SelectLabel` and `SidebarGroupLabel` `text-xs`, Sonner 13px) |
| Chat components | shadcn AI Elements patterns (`base-rhea`) mapped from TanStack AI (`@tanstack/ai-react/ui`, `useChat`), with `.native.tsx` twins for Expo ([ADR 0011](../adr/0011-chat-components-shadcn-ai-elements.md), [chat.md](./chat.md)) |
| Generative UI (Phase 2) | OpenUI (`@openuidev/react-lang` 1.3.x, `@openuidev/react-ui` 0.20.x on web, 11 core and up to 20 custom native components in `packages/ui`). Approval cards render only from server `ApprovalStore`, and Profile Proposals only from their own server store |
| Desktop | Tauri 2 (`@tauri-apps/cli` 2.13.x), embedded Rust daemon in `src-tauri/`, `TrayIconBuilder`, `plugin-autostart`, Rust `keyring` crate for OS Keychain (or `plugin-stronghold`) |
| Mobile (Phase 2) | Expo (SDK 54+), Expo Router, React Native Reusables (`@react-native-reusables/cli --styling-library uniwind`), `uniwind` 1.14.x (no `tailwind.config`) |
| Backend | Cloudflare Workers and Durable Objects ([cloudflare.md](./cloudflare.md)) |
| Database | Cloudflare D1 and Drizzle ORM |
| Auth | `better-auth` 1.7.x (email and password, Google OAuth, GitHub OAuth; `bearer()` plugin; `@better-auth/expo` + SecureStore) |
| Services | Composio (Tool Router v3.1, BYOK), Instabox (BYOK), Infisical (REST v4 + hosted Agent Vault proxy, User-owned) |

## DevEx and Code Quality

| Tool | Purpose |
|---|---|
| **Vite DevTools + TanStack Devtools** | Pin `@vitejs/devtools@0.8.3` (matches `vite-plus@1.9.0` peer range) alongside `@tanstack/react-devtools@0.10.15`, `@tanstack/devtools-vite@0.8.7`, and `@tanstack/react-ai-devtools@1.0.1`. Place `devtools()` first in `lazyPlugins` |
| **React Doctor** | Pin `react-doctor@0.9.23` and add `oxlint-plugin-react-doctor` to `lint.jsPlugins` in `vite.config.ts`. Always pass `--no-telemetry --no-supply-chain` when running in CI |
| **`vp check` and `vp test`** | Formatting (Oxfmt), linting (Oxlint), type-checking (tsgolint), and unit tests (Vitest) in CI. Configure `trustedDependencies` for `esbuild` and `workerd` under Bun |

> Note: The `shadcn` tool has no `shadcn lint` command. Token and component checks run through Oxlint (`vp check`) and `react-doctor`.

## Testing

- **Model vendors:** Use `fakeText()` (`@tanstack/ai/testing`) for unit tests and [`emulate`](https://github.com/vercel-labs/emulate) 0.15.x (`@emulators/ai`) via adapter `baseURL` for E2E tests. This covers streaming, tool loops, 429 `retry-after`, stalls, and disconnects with zero live API keys.
- **Browser E2E:** Run Playwright E2E suites against `emulate` for web and Desktop flows. Write Playwright artifacts to a dedicated output folder and wait for client hydration before asserting interactive UI.
- **Harness E2E:** An echo Model with probes (`/tool`, `/memory`, `/slowstep`) tests Policy, Approval, and Memory end to end.
- **Third-party services:** CI tests Composio, Instabox, Infisical, and Coding Agents against fakes only. Live services receive manual verification as part of milestone exit criteria.
- **Time:** All Routine, Heartbeat, and Dreaming logic accepts an injectable fake clock to verify timezone and DST behavior.
- **Cloudflare live test budget:** Maximum US$1 per service per live verification session.

## Observability

| Source | Purpose | Phase |
|---|---|---|
| **Cloudflare Workers Observability + Issues** | Source of truth for Worker and Durable Object logs, traces, 5xx errors, and native Issues automations (zero SDK overhead) | 1+ |
| **Cloudflare AI Gateway** | Model call logs, latency, usage tracking, and rate limits | 1+ |
| **Better Stack (Free tier only)** | One public status page plus external uptime and heartbeat pings (do not duplicate Cloudflare backend logs) | 1+ |
| **PostHog** | Product analytics, feature flags (`featureFlagsPollingInterval: null` in DOs, `ctx.waitUntil(captureImmediate())`), and privacy-mode AI Observability (`privacyMode: true`; Session Replay disabled on chat, Memory, Desk, and Vault) | 3 (M31) |
| **Sentry** | Native and JS crash reporting on Web, Desktop (`tauri-plugin-sentry` + Rust `minidump`), and Mobile (`@sentry/react-native`), plus distributed AI traces via TanStack AI `otelMiddleware` and `@sentry/cloudflare` (`instrumentAgentWithSentry`) | 3 (M32) |

**Mandatory privacy rule:** Chat contents, Memory contents, and Secret values must **never** enter any log, trace, or telemetry stream. Log only IDs, durations, statuses, token counts, and byte sizes. Enforce scrubbing with automated tests.
