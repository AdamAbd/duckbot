# Evaluasi: Scheduled Coding Agents dari Desktop Tauri

**Pertanyaan:** Di twibbot, *scheduled tasks* wajib memakai BYOK API key agar tidak melanggar ToS. Apakah aman menjalankan Routine khusus Coding Agent (Claude Code, Codex, agy) dari aplikasi desktop Tauri memakai login subscription User? Evaluasi dilihat dari tiga sisi: **ToS provider**, **keamanan eksekusi/Permissions**, dan **reliabilitas** saat laptop sleep/offline.

**Kesimpulan singkat:** *Boleh, dengan syarat.*
- **ToS** cukup aman selama binary resmi dijalankan tanpa modifikasi di mesin User dengan login User sendiri, dan Duck Bot tidak pernah menyentuh kredensial.
- **Keamanan** bisa dibuat ketat dengan isolasi per Run.
- **Reliabilitas** adalah titik lemah utama. Karena itu scheduler harus tetap di cloud, dengan fallback ke Computer memakai BYOK API key.

Keputusan ini dicatat di [ADR 0005](../adr/0005-scheduled-coding-agents-cloud-scheduler.md).

> Status sumber per 6 Desember 2026. ToS vendor berubah cepat, jadi tinjau ulang sebelum setiap rilis besar. Itulah alasan izin per vendor disimpan sebagai data.

---

## 1. ToS provider

### Claude Code: 🟡 abu-abu, condong boleh

Sumber: [Legal & compliance](https://code.claude.com/docs/en/legal-and-compliance) dan [support](https://support.claude.com/en/articles/15036540).

- ❌ *"Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users… may not collect, store, or intermediate Claude.ai credentials or session tokens."*
- ❌ Produk pihak ketiga yang memakai **Agent SDK** harus memakai API key.
- ✅ Tidak melarang *"an end user from signing in to the unmodified Claude Code binary with their own Claude subscription"*.
- ⚠️ Limit subscription *"assume ordinary, individual usage of Claude Code and the Agent SDK."*
- ℹ️ Anthropic punya fitur resmi [cloud scheduled tasks](https://code.claude.com/docs/en/web-scheduled-tasks) (minimal per jam) yang memakai kuota subscription. Pemakaian terjadwal yang wajar jelas bukan hal asing bagi mereka.

**Penilaian:** Duck Bot yang menjalankan binary `claude` resmi di laptop User, dengan login User, atas jadwal yang dibuat User sendiri, paling dekat dengan pengecualian "end user + unmodified binary". Duck Bot tidak menawarkan login Claude dan tidak menyimpan token. Risikonya tafsiran "on behalf of their users", yang mengecil bila cadence wajar dan pemakaian personal.

### Codex: 🟢 boleh (API key lebih disarankan)

Sumber: [Codex auth](https://learn.chatgpt.com/docs/auth) dan [automations](https://learn.chatgpt.com/codex/automations).

- *"API keys are still the recommended default for automation."*
- *"Access tokens are intended for trusted scripts, schedulers, and private CI runners."*
- OpenAI sendiri punya automations yang membutuhkan aplikasi desktop menyala, mirip pola yang diusulkan di sini.

### agy (Google Antigravity CLI): 🟢 boleh

Sumber: [Antigravity terms §6](https://antigravity.google/terms).

- ❌ Dilarang: memakai *"entitlements or credentials (such as OAuth tokens)… directly within third-party software"*, memodifikasi atau membypass runtime, menjadikannya proxy model mentah, atau sharing/pooling.
- ✅ *"Running the unmodified Antigravity harness through its supported interfaces—such as wrapping it with a third-party user interface (e.g., via agent client protocol), calling it as a tool or subagent from another harness, using the Antigravity CLI in headless mode…—is permitted."*
- Sanksinya hanya suspend akses Antigravity, bukan akun Google. Keputusan twibbot memblokir agy didasarkan pada informasi lama.

### Ringkasan ToS

| | Login subscription di Desktop | Login subscription di cloud Duck Bot | BYOK API key di Computer |
|---|---|---|---|
| Claude Code | 🟡 condong boleh | ❌ dilarang | ✅ |
| Codex | 🟢 boleh | ❌ jangan | ✅ disarankan |
| agy | 🟢 boleh (headless/ACP) | ❌ dilarang | ✅ |

---

## 2. Keamanan eksekusi & Permissions

Routine Coding Agent adalah aksi paling otonom di Duck Bot: kode dijalankan di mesin User tanpa User hadir. Sesuai prinsip *Security by Design*, pembatasnya paling ketat:

| Risiko | Mitigasi |
|---|---|
| Akun cloud dibobol lalu menyuruh Desktop menjalankan apa pun | Protokol perintah tertutup (tidak ada shell bebas). `projectDir` harus ada di allowlist yang diatur **lokal** di Desktop. Perintah ditandatangani dan kunci perangkat tersimpan di Keychain |
| Coding Agent merusak repo atau mendorong kode buruk | Worktree per Run. Hasil berupa branch/PR, tidak pernah push ke default branch. `destructive` tidak bisa Allow permanen |
| Coding Agent mengakses file/jaringan di luar tugas | Mode sandbox native (`codex --sandbox workspace-write`, `claude --permission-mode` + allowlist tool). Env tidak diwarisi |
| Kebocoran Secret | Secret diinjeksi per Run dari Vault dan disensor dari output ([ADR 0008](../adr/0008-vault-secrets-never-in-context.md)) |
| Prompt injection dari isi repo/issue | Permintaan izin dari Coding Agent diteruskan sebagai Approval. Policy `execute` per Routine. Pagar loop dan budget/timeout |
| Run kabur menghabiskan kuota | Budget waktu/biaya per Run. Cadence minimal per jam. Anggaran Run harian. Kill switch web + tray (≤ 5 detik) |
| User tidak sadar ada yang berjalan | Indikator tray, notifikasi native saat Run dimulai, ringkasan di Desk |

---

## 3. Reliabilitas saat laptop sleep/offline

Desktop **tidak bisa** menjamin Routine berjalan:
- Laptop sleep atau mati.
- Laptop offline.
- Aplikasi ditutup paksa.
- Login Coding Agent kedaluwarsa.

Karena itu, jika Desktop dijadikan scheduler, Routine akan hilang tanpa jejak. Solusinya: **scheduler di cloud, Desktop hanya executor.**

```mermaid
flowchart TD
  A[Bot DO: waktu Routine tiba<br/>jam lokal User] --> B{Desktop online<br/>& login vendor valid<br/>& vendor flag allowed?}
  B -->|ya| C[Run di Desktop<br/>login subscription User]
  B -->|tidak| D{Computer tersedia<br/>& BYOK API key di Vault?}
  D -->|ya| E[Run di Computer<br/>BYOK API key]
  D -->|tidak| F[Missed Run → Desk]
  F --> G{Catch-up}
  G -->|run once| H[Jalankan sekali saat<br/>Desktop/Computer kembali]
  G -->|skip| I[Lewati, tunggu jadwal berikutnya]
  C & E --> J[Hasil: branch/PR + ringkasan ke Desk]
```

| Situasi | Perilaku |
|---|---|
| Desktop online | Run di Desktop |
| Desktop sleep/offline, ada Computer | Run di Computer dengan BYOK API key. Instabox auto-pause bangun sendiri |
| Tidak ada keduanya | Missed Run di Desk + push. Kebijakan Catch-up per Routine (default: *run once* untuk Routine harian, *skip* untuk Routine per jam) |
| Desktop menyala di tengah Run Computer | Run tetap di Computer. Tidak ada perpindahan di tengah jalan |
| Login vendor kedaluwarsa | Dianggap tidak tersedia, lanjut ke fallback. User diberi tahu untuk login ulang |

Opsional: selama Routine aktif dan laptop tersambung listrik, Desktop dapat meminta *power assertion* macOS agar laptop tidak idle-sleep. Fitur ini opt-in dan tidak menjadi jaminan.

---

## 4. Rekomendasi arsitektur

1. **Scheduler di Bot DO** dengan jam lokal User ([ADR 0001](../adr/0001-bot-durable-object-schedules-computer-executes.md)).
2. **Executor bertingkat:** Desktop (login subscription) → Computer (BYOK API key) → Missed Run + Catch-up.
3. **Duck Bot tidak pernah menyentuh kredensial Coding Agent.** Hanya binary resmi tanpa modifikasi yang dijalankan, dan tidak ada Agent SDK untuk login subscription.
4. **Flag izin per vendor sebagai data:**
   ```ts
   // packages/domain — bisa diubah tanpa deploy klien
   subscriptionRoutines: { claude: "allowed", codex: "allowed", agy: "allowed" } // "allowed" | "discouraged" | "blocked"
   ```
   `discouraged` menampilkan peringatan dan menyarankan BYOK. `blocked` langsung memaksa fallback ke Computer.
5. **Pagar ToS di produk:**
   - Cadence minimal per jam.
   - Login milik User sendiri, tanpa pooling ([ADR 0006](../adr/0006-single-user-accounts.md)).
   - Disclosure di UI: "Routine ini memakai kuota langganan Claude Anda di laptop ini".
   - BYOK API key ditawarkan sebagai opsi yang paling aman.
6. **Isolasi penuh per Run**, seperti di bagian 2.

## 5. Risiko yang tersisa

| Risiko | Kemungkinan | Respons |
|---|---|---|
| Anthropic memperketat tafsir "on behalf of users" | Sedang | Ubah flag ke `discouraged`/`blocked`. Fallback BYOK sudah ada |
| Vendor mengubah format output headless | Sedang | Adaptor per vendor di daemon, dengan test kontrak terhadap fixture |
| Windows: wrapper `.cmd` dan PATH | Tinggi (belum terverifikasi) | Fase 1 hanya macOS. Windows diverifikasi sebelum dirilis |
| User mengira Routine "pasti jalan" walau tanpa Computer | Tinggi | Missed Run selalu terlihat di Desk, dan onboarding menjelaskan rantai fallback |
