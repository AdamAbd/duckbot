# Duck Bot — Agent Instructions

This repository holds the Duck Bot always-on AI platform. Every agent working in this repository must follow the rules below.

## 1. Documentation and Language Rules

- Write all documentation in English using **ASD-STE100 (Simplified Technical English)**.
- Keep sentences short (maximum 20 words for instructions, maximum 25 words for descriptions). Use active voice and simple present tense.
- Use `must` for mandatory rules and `can` for capabilities. Never use Latin abbreviations.
- Use exact Technical Names from [GLOSSARY.md](./GLOSSARY.md). Never use forbidden terms listed under *Do not use* (write `Bot`, `Surface`, `Computer`, `Desktop`, and `Secret`).
- Keep [GLOSSARY.md](./GLOSSARY.md), [docs/](./docs/README.md), and Figma **Duck Bot** synchronized when architecture decisions change. This covers `Duck Bot Page` (`Development Plan` boards 01–14 and `Duck Bot Flowchart`), the feature pages `01` to `21`, the `Global` pages, and `Duck Bot Components`.

## 2. Architecture Boundaries

Read [docs/README.md](./docs/README.md) and [docs/adr/](./docs/adr/) before modifying architecture.

- **Single-user through Phase 2 ([ADR 0006](./docs/adr/0006-single-user-accounts.md)):** Never add Workspace, Team, or multi-human tables or Better Auth organization plugins in Phase 1 or Phase 2.
- **Full BYOK except Phase 2 Email ([ADR 0007](./docs/adr/0007-byok-everything.md)):** Model vendors, Composio, Instabox, and Infisical always use User-owned BYOK Keys.
- **Interactive Brain ([ADR 0012](./docs/adr/0012-interactive-agent-brain.md))** — A User can select a Coding Agent for direct chat. Keep BYOK Models for background work and failover. Preserve Policy and Approval checks.
- **Official Usage interfaces only ([ADR 0009](./docs/adr/0009-usage-official-interfaces-only.md)):** Keep Duck Bot BYOK Usage separate from Coding Agent vendor session limits. Never read local vendor token files or poll vendor endpoints directly.
- **Downward-only package dependencies ([ADR 0004](./docs/adr/0004-shared-ui-platform-files.md)):**
  - `apps/*` -> `packages/features` (and `apps/web` -> `packages/harness`)
  - `packages/features` -> `packages/ui`, `packages/data`
  - `packages/ui` -> `packages/tokens`
  - `packages/data` -> `packages/domain`
  - `packages/harness` -> `packages/domain`, `packages/db`
- `packages/features` must **never** call TanStack Start server functions directly. Desktop and mobile have no same-origin server, so all data calls go through `packages/data` (HTTP and WebSocket).
- Only `apps/web` (Cloudflare Worker) imports `packages/harness`. UI packages never import it.
- Keep `packages/harness` split by harness component (`bot/`, `turn/`, `tools/`, `memory/`, `proactivity/`, `permissions/`, `surfaces/`). Never build a monolithic Bot file.
- Create one concise `AGENTS.md` inside each app (`apps/web`, `apps/desktop`, `apps/mobile`) as each app is scaffolded.

## 3. Runtime and Security Rules

- **Bot Runtime ([ADR 0002](./docs/adr/0002-agents-sdk-host-tanstack-ai-loop.md)):** Use the base `Agent` class (`agents` SDK) as the Durable Object host and `@tanstack/ai` `chat()` for the Model loop. Use the hibernatable WebSocket of `Agent` (`onMessage`, `decodeWsFrame`, `encodeWsFrame`, `keepAliveWhile`, and `shouldSendProtocolMessages() => false`) instead of `toWebSocketResponse`. Never adopt experimental `@cloudflare/think` or Vercel AI SDK.
- **DO Safety:** Derive every Durable Object ID from the authenticated session, never from URL parameters. Never rename scheduled callback methods (`fireRoutine`, `heartbeat`, `dream`, `continueBotDeletion`, `syncConversation`, `syncActivity`, `expireApproval`, `syncApprovalOnDesk`, `cleanAccountPictures`, `continueDataDownload`, `continueAccountDeletion`). Persist state to SQLite or `connection.state`, and wrap long operations in `keepAliveWhile()`.
- **Approvals:** Render risky Approval cards and Profile Proposal cards deterministically from server `ApprovalStore`. Use `useChat` (`threadId` required) with `interrupts` and `resolveInterrupts`, narrow on `kind`, and call per-item `resolveInterrupt`. Server tools without `approvalSchema` emit `server-tool-approval`, server tools with `approvalSchema` emit `generic`, and client tools emit `tool-approval`. Never render risky Approval cards from model-generated Generative UI output.
- **Chat components ([ADR 0011](./docs/adr/0011-chat-components-shadcn-ai-elements.md)):** Use shadcn AI Elements patterns (`base-rhea`), never the old `elements.ai-sdk.dev` registry. Never approve from a tool part or a local click. Give every chat component a `.native.tsx` twin with the same props and states. Follow [chat.md](./docs/architecture/chat.md) for chat UX.
- **Secrets ([ADR 0008](./docs/adr/0008-vault-secrets-never-in-context.md)):** Secret values must never enter prompts, chat messages, Memory, or logs. Redact tool outputs inside the harness. Never route Database or SSH services through Infisical Agent Vault.
- **Coding Agents ([ADR 0005](./docs/adr/0005-scheduled-coding-agents-cloud-scheduler.md)):** Spawn official, unmodified vendor binaries only. Never read, store, or intermediate vendor login tokens. Never use Claude Agent SDK with a User subscription login. Check Cloudflare KV vendor policy before every scheduled Run.
- **Privacy in Logs:** Never log chat contents, Memory, or Secret values to Cloudflare Workers Logs or Better Stack. Enforce scrubbing with automated tests.

## 4. Toolchain, Code Quality, and Testing

- Use `vp` (`vite-plus`) with Bun workspaces:
  - Run `vp check` (Oxfmt, Oxlint, tsgolint) and `vp test` (Vitest) before finishing any code change.
  - Enable `oxlint-plugin-react-doctor` in `vite.config.ts` `lint.jsPlugins`. Pass `--no-telemetry --no-supply-chain` if running the `react-doctor` binary in CI.
  - Allow build scripts for `esbuild` and `workerd` in root `package.json` (`trustedDependencies`).
  - Never run `shadcn lint` (that command does not exist).
- Pin pre-1.0 DevEx packages (`react-doctor@0.9.23`, `@vitejs/devtools@0.8.3`, `@tanstack/react-devtools@0.10.15`, `@tanstack/devtools-vite@0.8.7`, `@tanstack/react-ai-devtools@1.0.1`).
- Build new shadcn 4.x components on Base UI: use `base-nova` for UI components and `base-rhea` for chat components. Never import `radix-ui` or `@radix-ui/*`, and never add `@ui-sdk/*` to the application ([ADR 0014](./docs/adr/0014-shadcn-base-ui.md)). Override shadcn text-size defaults in `packages/ui` to enforce the 14 / 12 / 24 scale (`Button sm`, `DialogTitle`, `DrawerTitle`, `SelectLabel`, `SidebarGroupLabel`, and Sonner). Two exceptions are approved: Desk titles can be 16 or 18 px, and titles of dialogs, drawers and sheets are 16 px ([phase-3-ui.md](./docs/roadmap/phase-3-ui.md#closed-decisions)).
- Use `fakeText()` (`@tanstack/ai/testing`) for unit tests and `emulate` (`@emulators/ai` via adapter `baseURL`) for E2E tests. Never call paid live third-party APIs in CI.
- Limit live Cloudflare test sessions to a maximum budget of US$1 per service.
- Inject fake clocks in all Routine, Heartbeat, and Dreaming tests to verify IANA timezone and DST behavior.

## Agent skills

### Issue tracker

Issues and specs are GitHub issues in `AdamAbd/duckbot`. See [docs/agents/issue-tracker.md](./docs/agents/issue-tracker.md).

### Triage labels

The five standard triage roles use their default label names. See [docs/agents/triage-labels.md](./docs/agents/triage-labels.md).

### Domain docs

Single-context: one root `GLOSSARY.md` and `docs/adr/`. See [docs/agents/domain.md](./docs/agents/domain.md).
