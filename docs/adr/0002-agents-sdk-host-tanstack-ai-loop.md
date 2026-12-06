# Agents SDK sebagai host, TanStack AI sebagai loop LLM

Durable Object Bot dibangun dengan class `Agent` dasar dari Cloudflare Agents SDK (untuk `schedule()`, `queue()`, SQLite per-agent, hibernasi saat menunggu Approval), sedangkan loop LLM di dalamnya memakai TanStack AI `chat()` dan klien memakai `useChat` (AG-UI). Ini sengaja menyimpang dari twibbot, yang memakai `@cloudflare/think`/`AIChatAgent` berbasis AI SDK: kami ingin satu ekosistem TanStack di klien dan server, dan TanStack AI ≥1.0 sudah punya tool server/klien, approval bawaan, serta adapter Cloudflare/Anthropic/OpenAI/OpenRouter.

## Consequences

- Fitur yang terikat pada `AIChatAgent`/Think (persistensi pesan, resumable stream) harus kami tulis sendiri di atas `Agent`.
- "Open UI" (Thesys) belum punya integrasi TanStack AI, jadi ditunda.
