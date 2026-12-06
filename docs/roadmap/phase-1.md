# Fase 1 — Foundation, Shared Architecture & Single Bot MVP

**Tujuan:** setiap User punya satu **Chief of Staff** yang selalu hidup, menerapkan kelima komponen harness, dan bisa diakses dari web dan desktop (macOS).

Fase 1 dipecah menjadi tiga milestone berurutan. Setiap milestone punya exit criteria yang harus terpenuhi sebelum milestone berikutnya dimulai.

```mermaid
flowchart LR
  M1[M1 Foundation] --> M2[M2 Harness] --> M3[M3 Computer & Coding Agents]
```

---

## M1 — Foundation

**Hasil:** User bisa daftar, memasukkan BYOK Key, lalu chat dengan Chief of Staff dari web dan aplikasi desktop, dengan Composer yang nyaman.

### Lingkup

| Area | Pekerjaan |
|---|---|
| Monorepo | `vp` + pnpm workspace, struktur `apps/*` dan `packages/*` ([monorepo.md](../architecture/monorepo.md)), `vp check` / `vp test` di CI |
| Design system | `packages/tokens` (dari library Figma Duck Bot), `packages/ui` dengan pola `.web`/`.native`, shadcn (radix-nova/rhea), `shadcn lint`, `cn` |
| Web | TanStack Start di Cloudflare Workers, TanStack Router/Query/Form, Vite DevTools + TanStack Devtools |
| Desktop | Tauri 2 membundel SPA yang sama, bearer auth, auto-update, build macOS yang di-sign dan di-notarize |
| Auth | Better Auth: email + password, GitHub OAuth. Cookie (web), bearer (desktop) |
| Data | D1 + Drizzle (`packages/db`), migrasi pertama: User, Bot |
| Bot runtime | Bot DO (Agents SDK `Agent`) + loop TanStack AI `chat()`, `useChat` di klien ([ADR 0002](../adr/0002-agents-sdk-host-tanstack-ai-loop.md)) |
| Model | BYOK Key (Anthropic, OpenAI, Google, OpenRouter) lewat Cloudflare AI Gateway, disimpan di Vault built-in |
| Composer | Tiptap: auto-markdown, shortcut, `@`/`$` (daftar isi menyusul di M2/M3), render dengan TanStack Markdown |
| Kualitas | React Doctor, `emulate` untuk provider Model di CI, echo model untuk e2e |
| Observability | Cloudflare Workers Logs/Observability, log AI Gateway, Better Stack (logs, uptime, alert) |

### Exit criteria

- [ ] User baru bisa daftar, memasukkan BYOK Key, dan menerima balasan *streaming* dari Chief of Staff di web dan di aplikasi desktop macOS yang sudah di-notarize.
- [ ] Percakapan yang sama tersinkron real time antara web dan desktop.
- [ ] Composer lolos checklist auto-markdown dan shortcut di [harness.md](../architecture/harness.md#2-channels--surface).
- [ ] CI hijau: `vp check`, `vp test`, e2e dengan `emulate`, `shadcn lint`, React Doctor.
- [ ] Tidak ada isi percakapan di log Better Stack (terverifikasi dengan test scrubbing).

---

## M2 — Harness

**Hasil:** Chief of Staff menjadi proaktif. Ia mengingat User, bekerja sesuai jadwal dan kejadian, memakai Apps dan Skills, serta selalu meminta izin dengan benar.

### Lingkup

| Komponen | Pekerjaan |
|---|---|
| **Memory** | Profile, Activity Log, Long-term Memory (Vectorize), tool `remember`, **Dreaming** (03:00 waktu lokal), Memory Changelog + undo |
| **Proactivity** | Routine (cron + timezone IANA, aman terhadap DST), Trigger (Composio Triggers), Heartbeat (4 jam, jam tenang), anggaran Run harian |
| | **Desk**, push notification (Web Push; notifikasi native di desktop) |
| | **Task** (list): Chief of Staff membuat, memperbarui, dan menutup Task |
| **Tools** | Apps via Composio (BYOK, session per User, `find_app_tools`/`use_app_tool`), MCP HTTPS kustom |
| | Skills: install dari GitHub/skills.sh, review sebelum install, pin SHA, simpan di R2, panggil dengan `$` (script baru aktif di M3) |
| **Permissions** | Action Class + allowlist tool, Policy (3 preset + override), Approval (kartu di chat, antre di Desk saat background, kedaluwarsa 24 jam), pagar loop |
| **Vault** | Backend built-in (Secrets Store), backend Infisical (Machine Identity), kartu `request_secret`, sensor output |
| Composer | `@` untuk Apps/file/Memory, `$` untuk Skill |

### Exit criteria

- [ ] Routine "ringkasan pagi 07:00" berjalan tepat pukul 07:00 di timezone User, termasuk melewati pergantian DST (test dengan jam palsu).
- [ ] Dreaming mengubah Long-term Memory dari aktivitas hari itu, dan setiap perubahan bisa di-undo dari Memory Changelog.
- [ ] Aksi `send` dalam Run background menjadi Approval di Desk. Setelah disetujui, tepat satu aksi itu yang dijalankan.
- [ ] Aksi `spend`/`destructive` tidak bisa di-set Allow permanen.
- [ ] Tidak ada nilai Secret di konteks Model maupun di log (test dengan Secret kanari).
- [ ] Skill dari GitHub bisa di-install lewat layar review dan dipanggil dengan `$`.
- [ ] Gmail dan Calendar bekerja end-to-end memakai BYOK Key Composio milik User.

---

## M3 — Computer & Coding Agents

**Hasil:** Bot bisa menjalankan terminal, script Skill, dan Coding Agent di laptop User (Desktop) atau di mesin cloud milik User (Computer), juga lewat Routine saat User tidak ada.

### Lingkup

| Area | Pekerjaan |
|---|---|
| **Computer** | Instabox lewat BYOK Key: buat/hubungkan box, auto-pause, direktori kerja per Bot, injeksi Secret per Run. Satu Computer per User |
| **Bridge** | Daemon Rust di Tauri (tray, launch at login), Pairing, `DesktopRelay` DO, WebSocket keluar ([bridge.md](../architecture/bridge.md), [ADR 0003](../adr/0003-desktop-bridge-via-cloud-relay.md)) |
| **Coding Agent** | Claude Code (`claude -p --output-format stream-json`), Codex (`codex app-server`), agy (ACP / `agy -p`), dengan deteksi instalasi dan status login |
| | Coding Agent sebagai **Brain** (`@claude-code`) dan sebagai tool delegasi. Izin dari Coding Agent diteruskan menjadi Approval |
| **Scheduled Coding Agent** | Scheduler di Bot DO, executor di Desktop, fallback ke Computer dengan BYOK API key, Missed Run + Catch-up, flag izin per vendor ([analisis](../analysis/scheduled-coding-agents.md), [ADR 0005](../adr/0005-scheduled-coding-agents-cloud-scheduler.md)) |
| Isolasi | Worktree per Run, mode sandbox native, allowlist direktori, timeout/budget, kill switch dari web dan lokal, hasil berupa branch/PR |
| Skills | Script Skill aktif (selalu `execute`, hanya di Computer/Desktop) |
| Composer | `@claude-code`, `@codex`, `@agy` |

### Exit criteria

- [ ] Dari browser di HP, User bisa memulai sesi Claude Code di laptopnya yang sudah di-Pairing dan melihat output-nya secara streaming.
- [ ] Routine Coding Agent saat laptop menyala berjalan di Desktop dan menghasilkan branch/PR.
- [ ] Routine Coding Agent saat laptop tidur berjalan di Computer dengan BYOK API key. Tanpa Computer, Run tercatat sebagai Missed Run dan mengikuti Catch-up.
- [ ] Duck Bot tidak pernah membaca atau menyimpan token login Coding Agent (diaudit).
- [ ] Kill switch menghentikan Run aktif dalam ≤ 5 detik.
- [ ] Mengubah flag vendor ke `blocked` langsung mencegah Run subscription baru tanpa deploy.

---

## Di luar lingkup Fase 1

Mobile, multi-Bot, Group/Channel/Kanban, email, theme preset, Windows/Linux, browser automation, managed credits, dan multi-user.

## Pelajaran dari twibbot yang diterapkan

| twibbot | Duck Bot |
|---|---|
| Routine hanya UTC | Timezone IANA per User/Routine, dijadwalkan sebagai timestamp absolut |
| Approval di background langsung ditolak | Approval masuk antrean di Desk, Run menunggu |
| Tanpa konsolidasi memori | Dreaming + Memory Changelog |
| `bot-agent.ts` 4.700 baris, `AGENTS.md` 71 KB | `packages/harness` dipecah per komponen, `AGENTS.md` per app |
| HTTP/NDJSON saja | WebSocket ke Bot DO untuk semua Surface |
| CLI `connect` terpisah | Daemon menyatu di Tauri |
| agy diblokir | agy diizinkan sesuai ToS terbaru (headless/ACP) |
| Key Composio milik operator | BYOK Composio |
| Hampir tidak ada verifikasi ke layanan nyata | Setiap exit criteria memasukkan verifikasi manual ke layanan nyata |
