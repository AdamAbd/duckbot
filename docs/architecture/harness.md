# Agent Harness

Bagaimana fitur Duck Bot di Fase 1 dan 2 memetakan lima komponen harness: **Tools, Channels (Surface), Memory, Proactivity, Permissions**.

Satu giliran kerja Bot selalu melewati satu jalur yang sama, apa pun pemicunya:

```mermaid
flowchart LR
  subgraph Pemicu
    U[Pesan User<br/>dari Surface]
    R[Routine]
    T[Trigger]
    H[Heartbeat]
  end
  U & R & T & H --> DO[Bot DO<br/>giliran kerja]
  DO --> M[Memory<br/>Profile + recall]
  DO --> B{Brain}
  B -->|Model| LLM[TanStack AI chat&#40;&#41;<br/>BYOK via AI Gateway]
  B -->|Coding Agent| EX[Desktop / Computer]
  LLM --> P{Policy}
  P -->|Allow| TOOLS[Tools: Apps, Skills,<br/>terminal, Coding Agent]
  P -->|Ask| AP[Approval → Desk]
  P -->|Deny| X[Ditolak]
  TOOLS --> LOG[Activity Log]
  LOG --> DR[Dreaming malam hari]
  DR --> M
```

## Ringkasan pemetaan

| Komponen | Fase 1 | Fase 2 | Fase 3+ |
|---|---|---|---|
| **Tools** | Apps (Composio BYOK), Skills, Coding Agent di Desktop/Computer, terminal di Computer | Tool antar-Bot (delegasi, posting ke Channel, klaim Task), kirim email | Browser automation terkelola |
| **Surface** | Web, Desktop (macOS) | Android (Expo), Email, Windows/Linux | Telegram, WhatsApp, iOS |
| **Memory** | Profile, Activity Log, Long-term Memory, Dreaming, Memory Changelog | Memory bersama antar-Bot (milik User), Memory per Channel | — |
| **Proactivity** | Routine, Trigger (Composio), Heartbeat, Task (list), Desk | Kanban, Task multi-Bot dengan lease, Trigger dari email masuk | — |
| **Permissions** | Action Class + Policy, Approval, Vault (built-in + Infisical), isolasi eksekusi | Policy per Bot di Group/Channel, batas delegasi antar-Bot | Policy per anggota (multi-user) |

---

## 1. Tools

Prinsipnya **API over Browser**: Bot memilih jalur paling terstruktur yang tersedia.

| Prioritas | Jalur | Contoh | Di mana berjalan |
|---|---|---|---|
| 1 | **App** (Composio, BYOK) | Gmail, Calendar, Notion, GitHub | Worker → API Composio |
| 2 | **MCP** HTTPS kustom | MCP server milik User | Worker |
| 3 | **Skill** | `$weekly-review`, `$deploy` | Instruksi di DO; script hanya di Computer/Desktop |
| 4 | **Terminal** | `git`, `pnpm test` | Computer (Instabox) |
| 5 | **Coding Agent** | `@claude-code`, `@codex`, `@agy` | Desktop atau Computer |
| 6 | Browser | Situs tanpa API | Ditunda ke Fase 3+ |

**Apps.** Composio menyediakan *session* per User dengan pola *search → execute*. Bot tidak memuat ratusan definisi tool; ia memakai dua meta-tool, `find_app_tools` dan `use_app_tool`, seperti di twibbot. Token OAuth disimpan Composio, sedangkan BYOK Key Composio milik User disimpan di Vault.

**Skills.** Format standar Agent Skills (`SKILL.md` + file pendukung):
- Di-install dari GitHub atau [skills.sh](https://skills.sh), di-pin ke commit SHA, dan disimpan di R2.
- Sebelum install, User melihat review berisi daftar file, script, dan Action Class yang diminta.
- Instruksi dimuat ke konteks saat dipanggil dengan `$` atau saat dipilih otomatis oleh Bot.
- Script **tidak pernah** berjalan di Worker. Script dijalankan di Computer/Desktop dan selalu berkelas `execute`.

**Coding Agent** dapat dipakai dengan dua cara:
- Sebagai *tool*: Bot mendelegasikan satu tugas coding.
- Sebagai **Brain**: satu giliran kerja diarahkan ke Coding Agent dengan `@claude-code`.

Detail pemanggilan ada di [bridge.md](./bridge.md).

**Pagar loop** (pola twibbot):
- Panggilan tool identik ke-6 berturut-turut ditolak.
- Giliran kerja diberi peringatan di menit ke-1, diminta menyelesaikan di menit ke-3, dan kehilangan akses tool di menit ke-5.
- Pekerjaan panjang dijalankan asinkron di Computer/Desktop, bukan di dalam alarm DO yang dibatasi 15 menit.

## 2. Channels → Surface

Duck Bot menyebut komponen ini **Surface** agar tidak bertabrakan dengan fitur **Channel** di Fase 2.

- Semua Surface terhubung ke **Bot DO yang sama** lewat WebSocket. Percakapan, status giliran kerja, dan Approval tersinkron real time di web, desktop, dan mobile.
- Surface teks non-app (email di Fase 2, messaging app di Fase 3+) masuk lewat adaptor yang mengubah pesan masuk menjadi giliran kerja biasa. Balasannya dirender ulang sesuai kemampuan Surface tersebut.

**Rich Chat Composer** dipakai di semua Surface app:

| Fitur | Perilaku |
|---|---|
| `@` | Fase 1: Apps (`@gmail`), Coding Agent (`@claude-code`), file, Memory. Fase 2: + Bot lain |
| `$` | Memanggil Skill |
| Auto-markdown | `- ` jadi bullet, `1. ` jadi numbered list, ```` ``` ```` jadi blok kode, `> ` jadi quote, `**`/`_`/`` ` `` untuk inline |
| Shortcut | `⌘B/⌘I/⌘E`, `⌘↵` kirim, `↑` edit pesan terakhir, paste URL jadi link, paste gambar jadi lampiran |

Composer dibangun dengan Tiptap (ProseMirror) dan diserialisasi ke Markdown. Di mobile, komponen editor yang sama dipakai lewat Expo DOM component.

## 3. Memory

| Lapisan | Isi | Kapan dipakai | Penyimpanan |
|---|---|---|---|
| **Profile** | Preferensi dan fakta stabil (nama, timezone, gaya komunikasi, aturan kerja) | Selalu ada di system prompt | SQLite di Bot DO |
| **Activity Log** | Kronologi hari itu: pesan, Run, hasil tool, Approval | Hari berjalan dimuat ringkas; hari lalu dicari bila perlu | SQLite di Bot DO, diarsip ke R2 |
| **Long-term Memory** | Fakta dan insight tahan lama | Recall semantik per giliran kerja | SQLite di Bot DO + Vectorize |

Bot menulis Long-term Memory dengan dua cara:
- **Langsung**, lewat tool `remember` saat User berkata "ingat ya…".
- **Lewat Dreaming.**

### Dreaming

Dreaming adalah Routine sistem milik setiap Bot. Defaultnya berjalan pukul **03:00 waktu lokal User**, dan User bisa mengubah jamnya.

```mermaid
sequenceDiagram
  participant DO as Bot DO (alarm 03:00 lokal)
  participant AL as Activity Log (hari ini)
  participant LTM as Long-term Memory
  participant CL as Memory Changelog
  DO->>AL: baca aktivitas 24 jam terakhir
  DO->>LTM: recall memori terkait
  DO->>DO: Model menilai: fakta baru? kontradiksi? usang?
  DO->>LTM: tambah / revisi / hapus
  DO->>CL: catat setiap perubahan + alasannya
  DO->>DO: tulis ringkasan harian ke Desk (opsional)
```

Aturan Dreaming:
- **Tanpa approval di depan.** Semua perubahan tercatat di Memory Changelog dan bisa dibatalkan User.
- **Profile tidak diubah diam-diam.** Perubahan Profile diusulkan lewat Desk, karena Profile memengaruhi setiap giliran kerja.
- **Dibatasi biaya**: maksimal satu Dreaming per hari per Bot. Dreaming memakai Model termurah yang dipilih User sebagai *background model*.
- **Melewati hari kosong**: jika Activity Log hari itu kosong, Dreaming dilewati.
- Activity Log yang sudah diproses diarsip ke R2 dan tetap bisa dicari.

Ini fitur baru dibanding twibbot, yang hanya punya `memory_revisions` append-only tanpa konsolidasi.

## 4. Proactivity

| Pemicu | Definisi | Batas default |
|---|---|---|
| **Routine** | Jadwal cron + timezone IANA (default timezone User, bisa di-override per Routine) | Cadence minimal per jam, 20 Routine per Bot |
| **Trigger** | Kejadian dari App (Composio Triggers), Fase 2: email masuk | Debounce per sumber |
| **Heartbeat** | Bot meninjau konteks (kalender, inbox, Task, Desk) lalu memutuskan sendiri apakah perlu bertindak | Setiap 4 jam, tidak aktif di jam tenang 22:00–07:00 |
| **Dreaming** | Lihat Memory | 1× per hari |

Semua pemicu menghasilkan **Run** dengan anggaran harian per Bot, karena biayanya ditanggung BYOK Key milik User. Heartbeat yang tidak menemukan apa pun selesai diam-diam tanpa notifikasi.

**Timezone yang benar.** Routine twibbot hanya berjalan dalam UTC. Di Duck Bot:
- Routine menyimpan `cron` + `timezone`.
- Waktu Run berikutnya dihitung dalam timezone itu, lalu dijadwalkan sebagai timestamp absolut di DO. Penjadwalan tidak memakai cron UTC.
- Setelah setiap Run, jadwal berikutnya dihitung ulang. Karena itu, perubahan DST dan perubahan timezone User langsung berlaku.

**Desk** adalah satu-satunya feed proaktif. Isinya hasil Routine/Heartbeat, Approval yang menunggu, Missed Run, usulan perubahan Profile, dan ringkasan Dreaming. Item Desk yang penting dikirim sebagai push notification.

**Task** adalah unit kerja dengan status `todo → in_progress → blocked → done`, satu Bot penanggung jawab, asal, dan dependency.
- **Fase 1:** Chief of Staff membuat dan menutup Task, ditampilkan sebagai list.
- **Fase 2:** Kanban dan lease antar-Bot.

## 5. Permissions

### Action Class dan Policy

| Action Class | Contoh | Default | Bisa Allow permanen? |
|---|---|---|---|
| `read` | Baca email, cari file | Allow | Ya |
| `write` | Buat draft, edit dokumen | Ask | Ya |
| `send` | Kirim email/pesan atas nama User | Ask | Ya |
| `execute` | Script Skill, terminal, Coding Agent | Ask | Ya, per direktori/Routine |
| `spend` | Pembelian, top-up | Ask | **Tidak** |
| `destructive` | Hapus, force-push, batalkan langganan | Ask | **Tidak** |

- Setiap tool wajib terdaftar dengan Action Class-nya. Tool yang tidak terdaftar otomatis ditolak (pola allowlist twibbot).
- Ada tiga preset Policy: *Ask for changes* (default), *Act freely*, dan *Ask everything*. Setiap Bot bisa punya override per Action Class.

### Approval

- **Saat User hadir:** Approval muncul sebagai kartu di percakapan. Jawaban User membuka *tepat satu* panggilan dengan input yang persis sama.
- **Saat Run di background:** Approval masuk ke Desk dan dikirim sebagai push. Bot lanjut mengerjakan bagian lain, dan Run berstatus `waiting` sampai dijawab. Ini berbeda dengan twibbot, yang langsung menolak.
- Approval kedaluwarsa setelah 24 jam.

### Isolasi eksekusi

- Script dan Coding Agent hanya berjalan di Computer/Desktop, di direktori kerja per Bot, dengan env yang tidak diwarisi.
- Coding Agent memakai mode sandbox native-nya. Hasilnya berupa branch/PR, tidak pernah push ke default branch.
- Desktop selalu bisa menghentikan semua eksekusi (kill switch lokal).

### Vault

Rinciannya di [ADR 0008](../adr/0008-vault-secrets-never-in-context.md).
- Bot hanya mengenal nama Secret. Nilainya diinjeksikan ke aksi saat eksekusi dan disensor dari output.
- Ada dua backend: built-in (terenkripsi, untuk BYOK Key) dan Infisical milik User.
- Saat Bot butuh Secret yang belum ada, ia mengirim kartu `request_secret`. User mengisinya langsung ke Vault, tidak lewat chat.
