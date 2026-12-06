# Cloudflare

Duck Bot memakai ekosistem Cloudflare sepenuhnya untuk backend. Bot selalu hidup di Durable Object, sedangkan eksekusi berat terjadi di mesin milik User ([ADR 0001](../adr/0001-bot-durable-object-schedules-computer-executes.md)).

## Topologi

```mermaid
flowchart LR
  subgraph Klien
    W[Web]
    D[Desktop Tauri]
    M[Mobile Expo]
  end
  subgraph Worker["Worker: apps/web"]
    API[TanStack Start<br/>SSR + API]
    BOT[(BotAgent DO<br/>1 per Bot)]
    HUB[(UserHub DO<br/>1 per User)]
    REL[(DesktopRelay DO<br/>1 per Desktop)]
    GRP[(GroupDO / ChannelDO<br/>Fase 2)]
  end
  W & M -->|HTTP + WS| API
  D -->|HTTP + WS| API
  D -->|WS keluar| REL
  API --> BOT & HUB
  BOT --> REL
  BOT --> GW[AI Gateway] --> P[Provider Model<br/>BYOK]
  BOT --> CMP[Composio API]
  BOT --> IB[Instabox API<br/>Computer]
  BOT --> VEC[(Vectorize)]
  API & BOT & HUB --> D1[(D1)]
  BOT --> R2[(R2)]
  HUB --> SS[Secrets Store]
  HUB --> INF[Infisical milik User]
```

## Pemakaian per layanan

| Layanan | Dipakai untuk | Fase |
|---|---|---|
| **Workers** | TanStack Start (SSR + API), satu Worker di M1 | 1 |
| **Durable Objects (SQLite)** | `BotAgent`, `UserHub`, `DesktopRelay`; Fase 2: `GroupDO`, `ChannelDO` | 1, 2 |
| **Agents SDK** | Class `Agent` sebagai host DO: `schedule()`, `queue()`, WebSocket, hibernasi | 1 |
| **D1** + Drizzle | Data direktori lintas entitas (lihat pembagian data) | 1 |
| **R2** | File Skill (di-pin SHA), lampiran, arsip Activity Log | 1 |
| **Vectorize** | Recall Long-term Memory | 1 |
| **AI Gateway** | Rute BYOK Key ke provider; logging, caching, rate limit | 1 |
| **Secrets Store** | Kunci enkripsi untuk Vault built-in | 1 |
| **Workers Logs & Observability** | Log dan trace | 1 |
| **Email Routing / Email Workers** | Email masuk ke Bot | 2 |
| **Email Service** | Email keluar dari domain Duck Bot (dengan cap) | 2 |

**Sengaja tidak dipakai:**
- **Cron Triggers.** Semua jadwal dimiliki Bot DO agar timezone per User benar.
- **Sandbox/Containers dan Dynamic Workers** sebagai shell bawaan. Prinsip BYOK: eksekusi terjadi di Computer/Desktop milik User.
- **Workflows/Queues** di Fase 1. `queue()` milik Agents SDK sudah cukup, dan keduanya dievaluasi ulang jika fan-out multi-Bot di Fase 2 membutuhkannya.

## Durable Object

| DO | Kunci | Memegang |
|---|---|---|
| `BotAgent` | `userId:botId` | Percakapan, Profile, Activity Log, Long-term Memory, Memory Changelog, Routine & Run, Approval, Task, Skills terpasang, jadwal (alarm) |
| `UserHub` | `userId` | Desk, push subscription, BYOK Key (terenkripsi), konfigurasi Infisical, session Composio, Policy preset akun |
| `DesktopRelay` | `desktopId` | Koneksi WebSocket keluar dari Desktop, antrean perintah, status Coding Agent lokal |
| `GroupDO` / `ChannelDO` (Fase 2) | `groupId` / `channelId` | Pesan, Thread, giliran antar-Bot, Approval di ruang itu |

Aturan:
- **Nama DO selalu diturunkan dari sesi yang terautentikasi**, tidak pernah dari URL (pola twibbot).
- **Nama callback scheduler** (`fireRoutine`, `heartbeat`, `dream`, …) tidak boleh diganti, karena jadwal yang sudah tersimpan akan rusak.
- **Alarm DO dibatasi 15 menit wall time.** Pekerjaan panjang dikirim ke Computer/Desktop secara asinkron, lalu hasilnya kembali sebagai pesan.

## Pembagian data

| Disimpan di | Data | Alasan |
|---|---|---|
| **D1** | Tabel Better Auth, `bots` (direktori), `desktops` + `pairings` (hanya hash), `computers`, katalog Skill terpasang (metadata), Fase 2: `groups`, `channels`, `channel_members` | Perlu di-query lintas Bot/User dan dari halaman daftar |
| **DO SQLite** | Semua state per Bot/User/ruang (lihat tabel DO) | Konsisten secara transaksional dengan giliran kerja, tanpa latensi D1 |
| **R2** | Isi file Skill, lampiran, arsip Activity Log | Objek besar dan jarang dibaca |
| **Vectorize** | Embedding Long-term Memory | Pencarian semantik |

## Routine & timezone di DO

1. Routine disimpan sebagai `{cron, timezone, catchUp}`, dengan timezone IANA (default timezone User).
2. Waktu Run berikutnya dihitung dalam timezone tersebut, lalu dijadwalkan sebagai **timestamp absolut** dengan `schedule(date, "fireRoutine", {routineId})`.
3. Setelah Run, atau saat User mengganti timezone, jadwal dihitung ulang. DST tertangani otomatis.
4. Anggaran Run harian dihitung per hari **lokal** User.

## Batas yang perlu diingat

| Batas | Nilai | Dampak |
|---|---|---|
| Alarm/handler DO | 15 menit wall time | Pekerjaan panjang selalu asinkron |
| D1 | 10 GB per DB, 2 MB per baris, 30 detik per query | Data per Bot di DO SQLite, bukan D1 |
| Secrets Store | Masih open beta, 100 secret per akun | Hanya menyimpan **kunci enkripsi**; Secret User terenkripsi di DO |
| Email Service | Public beta | Fase 2. Siapkan fallback BYOK Resend |
