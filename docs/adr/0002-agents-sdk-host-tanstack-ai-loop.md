# ADR 0002: Agents SDK as Host, TanStack AI as Model Loop

Each `BotAgent` Durable Object uses the base `Agent` class from Cloudflare Agents SDK (`agents` 0.35.x) as its host. The host provides `schedule()`, `queue()`, per-agent SQLite, and WebSocket Hibernation.

Inside the host, the Model loop uses TanStack AI (`@tanstack/ai` 1.11.x) `chat()` with `toWebSocketResponse` and `resumeWebSocketResponse`. Clients use `useChat` with native AG-UI (`@ag-ui/core`).

This intentionally differs from `twibbot/app`, which uses `@cloudflare/think` and `AIChatAgent` on top of the Vercel AI SDK. `@cloudflare/think` is still experimental and tightly coupled to the Vercel AI SDK (`streamText` and AI SDK message formats). The base `Agent` class has no SDK coupling. TanStack AI 1.x is stable and provides `.server()` and `.client()` tools, built-in approval interrupts, and Cloudflare, Anthropic, OpenAI, and OpenRouter adapters.

## Consequences

- Duck Bot must implement message persistence, stream resumption, and timezone scheduling on top of the base `Agent` class. Because `Agent.schedule()` runs cron expressions in UTC only, Duck Bot computes the next absolute timestamp from `{cron, timezone}` (IANA) and calls `schedule(date, ...)`.
- Approval flows in TanStack AI 1.x must use `useChat().interrupts` and `interrupt.resolveInterrupt(true | false)`. Do not use the removed 0.x `addToolApprovalResponse` API.
- Risky Approval cards must always render deterministically from `ApprovalStore` on the server. Never render risky Approval cards from model-generated Generative UI output.
- Message rendering uses `@tanstack/markdown` (1.2.x, with streaming extensions) and `shadcn/typeset` (`typeset-chat`).
- **OpenUI (Thesys, `@openuidev/react-lang` 1.2.x):** No official `@openuidev/tanstack-ai` adapter exists. However, OpenUI Lang is framework-agnostic streamed text with AG-UI support. A mock-LLM spike passed on web and Android (Undroid) for choice cards and forms. Production rollout is scheduled for Phase 2 (M4) after real BYOK Model validation (syntax accuracy and token cost) and completion of approximately 20 native components in `packages/ui`.
