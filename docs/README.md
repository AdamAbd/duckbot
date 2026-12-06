# Duck Bot — Development Plan

Duck Bot adalah platform *always-on AI*. Setiap User punya **Bot** yang bekerja secara proaktif atas namanya, mulai dari **Chief of Staff**. Bot bisa diakses dari web, desktop, dan (Fase 2) mobile, dengan UI/UX dan business logic yang sama di semua platform.

Fondasi desainnya adalah kerangka *harness* dari artikel Sarah (Composio), ["I reverse engineered Grok Bot, Muse and Instinct"](https://x.com/sarahfim/status/2125402373149557079): LLM hanyalah inti. Yang membuat Bot berguna adalah sistem di sekelilingnya, yaitu **Tools, Channels (di Duck Bot: Surface), Memory, Proactivity, dan Permissions**.

> Istilah bercetak tebal merujuk ke [GLOSSARY.md](../GLOSSARY.md). Keputusan yang sulit dibalik dicatat di [docs/adr/](./adr).

## Urutan baca

| # | Dokumen | Isi |
|---|---|---|
| 1 | [GLOSSARY.md](../GLOSSARY.md) | Bahasa domain: Bot, Brain, Surface, Routine, Dreaming, Policy, … |
| 2 | [architecture/harness.md](./architecture/harness.md) | Pemetaan 5 komponen harness ke fitur Fase 1 & 2, termasuk Dreaming |
| 3 | [roadmap/phase-1.md](./roadmap/phase-1.md) | Fase 1: M1 Foundation → M2 Harness → M3 Computer & Coding Agents |
| 4 | [roadmap/phase-2.md](./roadmap/phase-2.md) | Fase 2: mobile, multi-Bot, Group/Channel/Kanban, email, theme, serta Fase 3+ |
| 5 | [architecture/monorepo.md](./architecture/monorepo.md) | Struktur monorepo, shared packages, tech stack, DevEx, testing |
| 6 | [architecture/cloudflare.md](./architecture/cloudflare.md) | Pemakaian layanan Cloudflare dan pembagian data |
| 7 | [architecture/bridge.md](./architecture/bridge.md) | Web-to-Desktop Bridge dan cara memanggil Coding Agent |
| 8 | [analysis/scheduled-coding-agents.md](./analysis/scheduled-coding-agents.md) | Evaluasi ToS, keamanan, dan reliabilitas scheduled Coding Agent dari Tauri |

## Prinsip yang mengikat semua keputusan

1. **Satu akun = satu orang** sampai Fase 2 ([ADR 0006](./adr/0006-single-user-accounts.md)).
2. **BYOK untuk semua layanan pihak ketiga** (Model, Composio, Instabox, Infisical). Satu-satunya pengecualian adalah email ([ADR 0007](./adr/0007-byok-everything.md)).
3. **API over Browser**: Bot bekerja lewat Apps (Composio) dan MCP. Browser automation adalah jalan terakhir.
4. **Proactive over Reactive**: Routine, Trigger, Heartbeat, dan Dreaming adalah fitur inti, bukan tambahan.
5. **Security by Design**: makin otonom sebuah aksi, makin ketat Policy, isolasi, dan penanganan Secret-nya ([ADR 0008](./adr/0008-vault-secrets-never-in-context.md)).
6. **Shared everything**: layar ditulis sekali dan berjalan di web, Tauri, dan Expo ([ADR 0004](./adr/0004-shared-ui-platform-files.md)).
7. **Bot selalu hidup di cloud.** Mesin User hanya tempat eksekusi ([ADR 0001](./adr/0001-bot-durable-object-schedules-computer-executes.md)).

## Ringkasan fase

| Fase | Fokus | Surface | Hasil akhir |
|---|---|---|---|
| **1 — M1** Foundation | Monorepo, auth, chat BYOK, Composer | Web, Desktop (macOS) | User bisa chat dengan Chief of Staff dari web dan desktop |
| **1 — M2** Harness | Memory + Dreaming, Routine, Trigger, Heartbeat, Policy, Vault, Apps, Skills, Task, Desk | Web, Desktop | Bot proaktif yang mengingat User dan meminta izin dengan benar |
| **1 — M3** Computer & Coding Agents | Instabox, Bridge, Claude Code/Codex/agy, scheduled Coding Agent | Web, Desktop | Bot bisa ngoding di laptop atau Computer milik User, juga saat User tidak ada |
| **2** | Android, multi-Bot, Group, Channel, Kanban, email, theme | + Mobile, Email | Tim Bot milik satu User yang berkolaborasi |
| **3+** | Multi-user, messaging app, iOS, managed credits, Open UI | + Telegram/WhatsApp | — |

## Referensi

- Proyek sebelumnya: `twibbot/app` (privat). Pola yang dipakai ulang dan yang diperbaiki dicatat di setiap dokumen.
- [Vercel Board](https://vercel.com/docs/board): acuan untuk Channel, Thread, dan Task.
