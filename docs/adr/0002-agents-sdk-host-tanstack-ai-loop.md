# ADR 0002: Agents SDK as Host, TanStack AI as Model Loop

- **Status:** Accepted
- **Date:** 2026-12-06
- **Updated:** 2026-12-09 (Phase 1 hand-coded cards), 2026-12-27 (separate store for Profile Proposals)

Each `BotAgent` Durable Object uses the base `Agent` class from Cloudflare Agents SDK (`agents` 0.35.x) as its host. The host provides `schedule()`, `queue()`, per-agent SQLite, and WebSocket Hibernation.

Inside the host, the Model loop uses TanStack AI (`@tanstack/ai` 1.12.x) `chat()`. WebSocket streaming uses the hibernatable WebSocket of `Agent` (`onMessage`, `decodeWsFrame`, `encodeWsFrame`, `keepAliveWhile`, and `shouldSendProtocolMessages()` returning `false`). Duck Bot avoids `toWebSocketResponse` because it does not survive DO hibernation. Clients use `useChat` (with required `threadId`) and native AG-UI (`@ag-ui/core`).

This differs from `twibbot/app`, which uses `@cloudflare/think` and `AIChatAgent` on top of the Vercel AI SDK. `@cloudflare/think` is experimental and tightly coupled to the Vercel AI SDK (`streamText` and AI SDK message formats). The base `Agent` class has no SDK coupling. TanStack AI 1.x is stable and provides `.server()` and `.client()` tools, built-in approval interrupts, and major Model vendor adapters.

## Consequences

- Duck Bot implements message persistence, stream resumption, and timezone scheduling on top of the base `Agent` class. Because `Agent.schedule()` runs schedules in UTC only, Duck Bot computes the next absolute timestamp from `{schedule, timezone}` (IANA) and calls `schedule(date, ...)`.
- Approval flows in TanStack AI 1.x must use `useChat()` (`interrupts` and `resolveInterrupts`), narrow on `kind`, and call per-item `resolveInterrupt(approved, { editedArgs? })`. Server-only tools without `approvalSchema` emit `kind: 'server-tool-approval'`. Server tools with `approvalSchema` emit `kind: 'generic'`. Client-registered tools emit `kind: 'tool-approval'`. Items with `kind: 'unbound'` have no `resolveInterrupt`. Never use the removed 0.x `addToolApprovalResponse` API.
- Risky Approval cards must always render deterministically from server `ApprovalStore`. Profile Proposal cards must render deterministically from their own store in the Memory of the Bot, also on the server. Never render either card from model-generated Generative UI output.
- Profile Proposals have a separate store because they authorize no tool call, and because a denial blocks the same proposal for 30 days.
- Message rendering uses `@tanstack/markdown/react` (`Markdown`, 1.2.x, with `./extensions/streaming`) and `shadcn/typeset` (`typeset-chat`).
- **OpenUI (Thesys, `@openuidev/react-lang` 1.3.x):** No official `@openuidev/tanstack-ai` adapter exists. OpenUI Lang is framework-agnostic streamed text with AG-UI support. A real Android 16 spike with a live BYOK Model (`gpt-6-luna`) passed 7 of 7 runs with zero parse errors. It tested 11 core native components (1.7–3.4s TTFT) with `formState` wrapped as `{ value }`. Phase 1 uses hand-coded native components for Choice List and Form cards. OpenUI stays in Phase 2 (M4) with thin stream glue to TanStack AI.
