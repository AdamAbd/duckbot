# Monorepo & Shared Cross-Platform Architecture

Satu monorepo `vp` + pnpm workspace. Layar ditulis sekali dan berjalan di web, Tauri, dan Expo ([ADR 0004](../adr/0004-shared-ui-platform-files.md)). Polanya diambil dari twibbot dan sudah terbukti di sana.

## Struktur

```
duckbot/
├── apps/
│   ├── web/            TanStack Start di Cloudflare Workers
│   │                   (UI SSR + API HTTP + export class Durable Object)
│   ├── desktop/        Tauri 2: membundel SPA build dari apps/web
│   │   └── src-tauri/  daemon bridge (Rust), tray, launch at login, runner Coding Agent
│   └── mobile/         Expo + Expo Router (Fase 2)
├── packages/
│   ├── features/       layar & alur, platform-neutral (chat, desk, routines, settings…)
│   ├── ui/             satu kontrak props; name.web.tsx (shadcn) + name.native.tsx (RNR + Uniwind)
│   ├── tokens/         theme.css: satu-satunya tempat warna, radius, dan font
│   ├── data/           kontrak API + TanStack Query hooks + klien WebSocket ke Bot DO
│   ├── domain/         skema Zod & aturan murni (Action Class, cron+timezone, vendor flags)
│   ├── harness/        isi Bot DO, dipecah per komponen harness (lihat di bawah)
│   └── db/             skema Drizzle D1 + migrasi
├── docs/               dokumen ini
├── GLOSSARY.md
└── AGENTS.md           ringkas; tiap app punya AGENTS.md sendiri
```

### Aturan dependensi (hanya ke bawah)

```mermaid
flowchart TD
  web[apps/web] & desktop[apps/desktop] & mobile[apps/mobile] --> features
  web --> harness
  features --> ui & data
  ui --> tokens
  data --> domain
  harness --> domain & db
```

- `features` **tidak boleh** memanggil server function TanStack Start. Desktop dan mobile tidak punya server same-origin, jadi semua akses lewat `packages/data` (HTTP + WebSocket).
- `harness` hanya dipakai oleh Worker. UI tidak pernah mengimpornya.
- `domain` tidak bergantung pada apa pun yang spesifik platform.

### `packages/harness`

Dipecah sejak awal agar tidak mengulang `bot-agent.ts` di twibbot yang mencapai 4.700 baris:

```
harness/
├── bot/            class BotAgent (tipis: wiring + lifecycle)
├── turn/           giliran kerja: konteks, loop TanStack AI chat(), pagar loop
├── tools/          registry + Action Class; apps/ (Composio), skills/, terminal/, coding-agent/
├── memory/         profile, activity-log, long-term (Vectorize), dreaming, changelog
├── proactivity/    routine (cron+tz), trigger, heartbeat, run, missed-run, task, desk
├── permissions/    policy, approval, vault (built-in, infisical)
└── surfaces/       websocket hub; email (Fase 2)
```

## Bagaimana setiap platform berbagi

| Lapisan | Web | Desktop (Tauri) | Mobile (Expo) |
|---|---|---|---|
| Layar (`features`) | ✅ sama | ✅ sama (SPA) | ✅ sama |
| Komponen (`ui`) | `.web.tsx` (shadcn) | `.web.tsx` | `.native.tsx` (RNR + Uniwind) |
| Token (`tokens`) | Tailwind v4 | Tailwind v4 | Uniwind |
| Data (`data`) | Query + WS | Query + WS | Query + WS (`expo/fetch`) |
| Auth | Cookie | Bearer | Expo plugin + SecureStore |
| Composer | Tiptap | Tiptap | Tiptap via Expo DOM component |
| Kemampuan native | — | Bridge, tray, notifikasi | Push FCM |

Tauri membundel SPA, bukan memuat URL remote, agar konten remote tidak pernah mendapat akses IPC native. Capability Tauri dibatasi ke daftar perintah yang eksplisit.

## Tech stack

| Area | Pilihan |
|---|---|
| Toolchain | Vite+ (`vp`): dev, build, check (Oxlint + Oxfmt + tsc), test (Vitest), task runner |
| Web framework | TanStack Start, Router, Query, Form |
| AI | TanStack AI (`chat()` di DO, `useChat` di klien), host Agents SDK ([ADR 0002](../adr/0002-agents-sdk-host-tanstack-ai-loop.md)) |
| Markdown | TanStack Markdown untuk render pesan; Tiptap untuk input |
| Styling | Tailwind CSS v4, shadcn (radix-nova, radix-rhea untuk chat), `cn` |
| Desktop | Tauri 2 |
| Mobile | Expo, Expo Router, React Native Reusables, Uniwind |
| Backend | Cloudflare Workers + Durable Objects ([cloudflare.md](./cloudflare.md)) |
| Database | D1 + Drizzle ORM |
| Auth | Better Auth (email + password, GitHub; bearer; Expo) |
| Integrasi | Composio (BYOK), Instabox (BYOK), Infisical (milik User) |

## DevEx & kualitas

| Alat | Kegunaan |
|---|---|
| **Vite DevTools + TanStack Devtools** | Dipakai berdampingan: modul/HMR/bundle di Vite DevTools; Router/Query/Form/AI di panel TanStack Devtools |
| **`shadcn lint`** | Menjaga komponen tetap sesuai registry dan token |
| **React Doctor** | Lint React, aksesibilitas, bundle, dan arsitektur sebelum merge |
| **`vp check` / `vp test`** | Format, lint, typecheck, unit test di CI |

## Testing

- **Provider Model:** [`emulate`](https://github.com/vercel-labs/emulate) layanan `ai` memberi balasan deterministik (OpenAI/Anthropic/Gemini, streaming, tool loop, error) di CI tanpa key.
- **E2E harness:** echo model dengan probe (`/tool`, `/memory`, `/slowstep`) untuk menguji Policy, Approval, dan Memory.
- **Layanan pihak ketiga** (Composio, Instabox, Infisical, Coding Agent) hanya diuji terhadap fake di CI. Layanan nyata diverifikasi manual sebagai bagian dari exit criteria milestone.
- **Waktu:** semua logika Routine/Heartbeat/Dreaming menerima jam yang bisa dipalsukan (test DST dan timezone).
- **Budget testing Cloudflare:** maksimal US$1 per layanan per sesi uji ke resource nyata.

## Observability

| Sumber | Tujuan |
|---|---|
| Cloudflare Workers Logs & Observability | Log, trace, dan error Worker/DO |
| Cloudflare AI Gateway | Log panggilan Model, biaya, latensi, rate limit |
| Better Stack | Agregasi log dari web, desktop, dan mobile; uptime monitor; alert/on-call |

Aturan wajib: isi percakapan, Memory, dan nilai Secret **tidak pernah** dikirim ke log mana pun. Yang dicatat hanya ID, durasi, status, dan ukuran. Scrubbing diuji otomatis.
