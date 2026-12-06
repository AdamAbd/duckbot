# Web-to-Desktop Bridge

Saat User memasang aplikasi Desktop, Coding Agent di laptopnya bisa dipakai dari Surface mana pun: web, desktop, dan nanti mobile. Bridge memakai **relay cloud lewat Durable Object**, bukan localhost ([ADR 0003](../adr/0003-desktop-bridge-via-cloud-relay.md)).

## Kenapa bukan localhost

| Opsi | Masalah |
|---|---|
| Web memanggil `127.0.0.1:port` | Sejak Chrome 142 memicu prompt Local Network Access, terbentur CORS, dan tidak bisa dari HP |
| Deep link `duckbot://` saja | Hanya membuka aplikasi. Tidak ada kanal dua arah untuk streaming |
| **Relay DO (dipilih)** | Desktop membuka WebSocket *keluar*, sehingga tembus NAT/firewall dan bekerja dari perangkat mana pun |

Deep link tetap dipakai, tapi hanya untuk alur Pairing ("Buka di Duck Bot Desktop").

## Komponen

```mermaid
flowchart LR
  WEB[Web / Mobile] -->|perintah + WS| BOT[(BotAgent DO)]
  BOT -->|kirim perintah| REL[(DesktopRelay DO)]
  REL <-->|WebSocket keluar<br/>ditandatangani kunci perangkat| DMN[Daemon Rust<br/>di Tauri]
  DMN -->|spawn binary resmi| CA[Claude Code / Codex / agy]
  CA -->|stream event| DMN
```

- **Daemon** adalah bagian Rust dari aplikasi Tauri. Ia menyala di tray dan saat login, tetap hidup ketika jendela ditutup, dan menjalankan Coding Agent.
- **`DesktopRelay` DO** dibuat satu per Desktop. Ia menyimpan antrean perintah dan meneruskan stream event ke Bot DO.
- **Bot DO** menjadi satu-satunya pihak yang memberi perintah ke Desktop. Surface tidak pernah bicara langsung ke Desktop. Dengan begitu, Policy dan Approval selalu berlaku.

## Pairing

1. User login di aplikasi Desktop. Daemon membuat **pasangan kunci Ed25519** dan menyimpan kunci privat di Keychain macOS.
2. Daemon meminta **kode Pairing 8 karakter** sekali pakai (berlaku singkat, dengan rate limit per User).
3. User memasukkan atau mengonfirmasi kode di web. Server mengikat `desktopId` + kunci publik ke User. D1 hanya menyimpan hash.
4. Setiap koneksi WebSocket berikutnya diautentikasi dengan tantangan yang ditandatangani kunci perangkat.
5. User bisa mencabut Desktop dari web. `DesktopRelay` langsung memutus koneksi dan menolak koneksi ulang.

Karena login Desktop sudah membuktikan identitas User, langkah 2–3 bisa otomatis untuk "komputer ini". Kode manual tetap tersedia sebagai cadangan.

## Protokol perintah

Perintah dari DO ke daemon dibatasi ke **daftar tertutup**. Tidak ada "jalankan shell bebas":

| Perintah | Isi |
|---|---|
| `agents.detect` | Coding Agent apa yang terpasang, versinya, dan status loginnya (tanpa membaca token) |
| `session.start` | `{agent, projectDir, prompt, mode, runId, budget}` → membuat worktree dan menjalankan binary |
| `session.input` | Pesan lanjutan / jawaban izin ke sesi berjalan |
| `session.cancel` | Menghentikan sesi (kill switch) |
| `projects.list` | Direktori yang sudah di-allowlist User |

- `projectDir` wajib berada di allowlist lokal yang diatur User **di aplikasi Desktop**, bukan dari cloud. Akun cloud yang dibobol pun tidak bisa menyuruh Desktop menyentuh direktori lain.
- Event dari daemon ke DO berupa `session.event` (teks, tool call, diff), `session.permission` (diteruskan menjadi Approval), dan `session.done` (branch/PR, ringkasan, biaya).

## Memanggil Coding Agent

Selalu memakai **binary resmi tanpa modifikasi** dengan login milik User sendiri. Duck Bot tidak pernah membaca, menyalin, atau mengirim token login.

| Coding Agent | Cara memanggil | Catatan |
|---|---|---|
| **Claude Code** | `claude -p --output-format stream-json` + `--permission-mode` dan allowlist tool | **Bukan** Claude Agent SDK. ToS Anthropic mewajibkan API key untuk produk pihak ketiga yang memakai Agent SDK |
| **Codex** | `codex app-server` (interaktif) / `codex exec` (Run) + `--sandbox workspace-write` | API key disarankan untuk otomasi. Login ChatGPT diizinkan untuk "trusted schedulers" |
| **agy** (Antigravity CLI) | ACP, atau `agy -p` headless | ToS mengizinkan wrapping harness tanpa modifikasi lewat interface resmi |

ACP dipakai bila vendor mendukungnya. Selain itu, dipakai mode headless resmi masing-masing vendor. Izin vendor untuk Run terjadwal disimpan sebagai data, lihat [analisis](../analysis/scheduled-coding-agents.md).

## Keamanan

- **Isolasi per Run:**
  - Setiap Run memakai git worktree terpisah.
  - Coding Agent berjalan dengan mode sandbox native-nya.
  - Env proses tidak diwarisi dari shell User; Secret diinjeksi per Run dari Vault.
- **Hasil:** berupa branch/PR. Daemon menolak push ke default branch.
- **Kill switch:** tersedia di web (`session.cancel`) dan lokal (menu tray "Hentikan semua"). Target: berhenti dalam ≤ 5 detik.
- **Kesadaran User:** indikator tray selalu menunjukkan sesi yang sedang berjalan. Notifikasi native muncul saat Run dimulai dari jarak jauh.
- **Capability Tauri** dibatasi ke perintah yang eksplisit. Shell plugin hanya mengizinkan binary Coding Agent dan `git` dengan validator argumen.
