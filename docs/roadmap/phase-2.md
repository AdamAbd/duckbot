# Fase 2 — Multi-Bot, Kolaborasi & Mobile

**Tujuan:** satu User punya *tim* Bot yang berkolaborasi di Group, Channel, dan Kanban, serta bisa diakses dari Android dan email. Fase 2 tetap **single-user** ([ADR 0006](../adr/0006-single-user-accounts.md)): setiap ruang berisi satu User dan banyak Bot.

---

## 2.1 Mobile (Android)

| Area | Pekerjaan |
|---|---|
| App | Expo + Expo Router di `apps/mobile`, memakai `packages/features`, `data`, `domain`, `tokens` yang sama |
| UI | Implementasi `name.native.tsx` (React Native Reusables + Uniwind) untuk setiap komponen yang dipakai layar ([ADR 0004](../adr/0004-shared-ui-platform-files.md)) |
| Composer | Editor Tiptap yang sama lewat Expo DOM component |
| Auth | Better Auth Expo plugin + SecureStore |
| Push | FCM untuk Desk dan Approval, dengan aksi Approve/Deny langsung dari notifikasi |
| Bridge | Mobile bisa memerintah Desktop lewat `DesktopRelay`, tanpa perubahan protokol |

**Exit:** semua layar Fase 1 tersedia di Android dengan perilaku sama, dan Approval bisa dijawab dari notifikasi.

## 2.2 Multi-Bot

- User bisa membuat banyak Bot. Masing-masing punya persona, Brain, Policy, Skills, Routines, dan Memory sendiri.
- **Memory bersama milik User**: Profile dibagi ke semua Bot, sedangkan Long-term Memory tetap per Bot kecuali ditandai bersama.
- Delegasi antar-Bot (`delegate_task`, `message_bot`) dengan batas hop dan anggaran. Chief of Staff bisa mengelola Bot lain.
- Satu Computer dipakai bersama, dengan direktori kerja dan Policy `execute` per Bot.
- Composer: `@` juga menyebut Bot.

## 2.3 Group

Percakapan **sinkron** antara User dan beberapa Bot.
- Satu **lead Bot** memutuskan siapa yang menjawab.
- Ada batas ronde balas-membalas antar-Bot agar tidak berputar tanpa akhir.
- Setiap Bot tetap tunduk pada Policy-nya sendiri.
- Runtime: satu DO per Group.

## 2.4 Channel

Ruang topik **asinkron** bergaya Slack, mengacu pada model [Vercel Board](https://vercel.com/docs/board) (Board → Channel → Thread → Message).

| Konsep | Di Duck Bot |
|---|---|
| Channel | Topik seperti `#inbox-triage` atau `#repo-duckbot`. Bot dan User menjadi anggota |
| Thread | Posting pembuka (hasil Routine, temuan, laporan) beserta balasannya |
| Message | Markdown + label `key=value` + lampiran + data terstruktur (misalnya kartu Approval) |
| Langganan | Bot bisa berlangganan Channel dan bangun saat ada Thread baru (Trigger internal) |

Hasil Routine bisa diarahkan ke Channel tertentu, bukan hanya ke Desk. Runtime: satu DO per Channel.

## 2.5 Kanban

Kanban adalah **tampilan** atas semua Task milik User (Vercel Board tidak punya kanban, jadi ini tambahan Duck Bot).
- Kolom mengikuti status: `todo`, `in_progress`, `blocked`, `done`.
- Kartu menunjukkan Bot penanggung jawab, asal, dan dependency.
- **Lease**: Bot yang mengklaim Task memegang lease berbatas waktu, sehingga dua Bot tidak mengerjakan Task yang sama. Lease yang habis mengembalikan Task ke `todo`.
- Task bisa ditautkan ke Thread di Channel untuk diskusi.

## 2.6 Email

| Arah | Default | Opsi |
|---|---|---|
| Inbound | Cloudflare Email Routing, alamat per Bot di domain Duck Bot | — |
| Outbound | Cloudflare Email Service milik operator, dengan cap harian ketat | BYOK Resend + domain milik User |

Ini satu-satunya pengecualian dari prinsip BYOK ([ADR 0007](../adr/0007-byok-everything.md)).
- Email masuk menjadi Trigger atau giliran kerja.
- Email keluar selalu berkelas `send`.

## 2.7 Customization

- Mode light / dark / system.
- Beberapa preset tema (gaya tweakcn) di `packages/tokens`, berlaku di web, desktop, dan mobile.
- Avatar Bot memakai `duckvatar`.
- Tidak ada tema per Bot.

## 2.8 Desktop

- Build Windows dan Linux, termasuk verifikasi bridge Coding Agent di Windows (wrapper `.cmd`, PATH), jika belum selesai di Fase 1.

---

## Setelah Fase 2 (Fase 3+)

| Item | Catatan |
|---|---|
| Multi-user / Workspace | Butuh migrasi kepemilikan data dan kajian ToS vendor soal berbagi entitlement |
| Messaging app | Telegram (token bot milik User), lalu WhatsApp/iMessage |
| iOS | Expo sudah siap. Butuh push APNs dan review App Store |
| Managed credits | Hanya jika ada model bisnis |
| Browser automation | Jalan terakhir setelah API/MCP |
| Open UI (Thesys) | Menunggu integrasi dengan TanStack AI |
