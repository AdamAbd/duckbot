# Duck Bot

Platform *always-on AI*: setiap User memiliki Bot yang bekerja secara proaktif atas namanya di web, desktop, dan mobile.

## Pengguna

**User**:
Satu orang dengan satu akun Duck Bot. Akun tidak pernah dibagi; semua Bot, BYOK Key, dan login Coding Agent di dalamnya milik orang itu sendiri.
_Avoid_: Account, Member, Workspace, Team

## Bot dan otaknya

**Bot**:
Asisten AI milik User yang punya persona, Memory, Skills, Routines, dan Policy sendiri.
_Avoid_: Agent, assistant

**Chief of Staff**:
Bot pertama dan default milik setiap User, yang mengelola pekerjaan User secara proaktif.
_Avoid_: main bot, default agent

**Brain**:
Mesin yang dipakai Bot untuk berpikir dalam satu giliran kerja: sebuah Model atau sebuah Coding Agent.
_Avoid_: Engine, LLM

**Model**:
Model bahasa dari sebuah provider yang diakses dengan BYOK Key milik User.
_Avoid_: LLM, provider

**Coding Agent**:
Program agent coding resmi dari vendor (Claude Code, Codex, agy) yang dijalankan tanpa modifikasi, dengan login atau BYOK Key milik User, di Desktop atau Computer.
_Avoid_: Engine, agent, CLI

**BYOK Key**:
Kunci API milik User untuk layanan pihak ketiga (provider Model, Composio, Instabox).
_Avoid_: API token, credential

## Interaksi

**Surface**:
Tempat User berinteraksi dengan Bot: web, desktop, mobile, messaging app, atau email.
_Avoid_: Channel (untuk konsep ini), touchpoint, inbox, interface

**Group**:
Percakapan sinkron antara User dan beberapa Bot sekaligus, dipimpin satu Bot.
_Avoid_: Group chat, room, party

**Channel**:
Ruang topik asinkron bergaya Slack tempat Bot memposting hasil kerja sebagai Thread untuk diikuti User.
_Avoid_: Room, space, board

**Thread**:
Satu topik di dalam Channel: sebuah posting pembuka beserta balasannya.
_Avoid_: Conversation, topic, post

**Desk**:
Feed tempat hasil kerja proaktif Bot, Approval yang menunggu, dan Missed Run dikumpulkan untuk User.
_Avoid_: Inbox, feed, notifications

## Tempat eksekusi

**Desktop**:
Aplikasi Duck Bot di komputer User yang sudah di-Pairing dan dapat menjalankan Coding Agent lokal atas perintah dari mana pun User berada.
_Avoid_: Host, local agent, connector

**Computer**:
Mesin cloud milik User (awalnya Instabox) tempat Bot menjalankan terminal, script Skill, dan Coding Agent.
_Avoid_: Sandbox, box, VM

**Pairing**:
Pengikatan satu Desktop ke satu User sehingga Desktop itu dipercaya menerima perintah.
_Avoid_: Linking, connect

## Kemampuan

**App**:
Aplikasi pihak ketiga yang terhubung lewat Composio dan dipakai Bot melalui API, bukan browser.
_Avoid_: Integration, connector, toolkit

**Skill**:
Paket instruksi (dengan file pendukung opsional) yang di-install dari GitHub atau skills.sh dan dapat dipanggil dengan `$`.
_Avoid_: Plugin, command, prompt template

**Task**:
Unit kerja dengan status, satu Bot penanggung jawab, asal (User, Routine, atau Bot lain), dan dependency opsional.
_Avoid_: Todo, ticket, job, open item

## Memory

**Memory**:
Segala yang diingat Bot tentang User, terdiri dari Profile, Activity Log, dan Long-term Memory.
_Avoid_: Context, knowledge

**Profile**:
Preferensi dan fakta stabil tentang User yang selalu diketahui Bot.
_Avoid_: Persona, user settings

**Activity Log**:
Catatan kronologis tentang apa yang dilakukan dan dialami Bot dalam satu hari.
_Avoid_: Daily notes, history, transcript

**Long-term Memory**:
Fakta dan insight tahan lama yang dapat dipanggil kembali saat relevan.
_Avoid_: MEMORY.md, knowledge base

**Dreaming**:
Peninjauan harian oleh Bot atas Activity Log untuk menambah, merevisi, atau menghapus Long-term Memory.
_Avoid_: Consolidation, reflection, summarization

**Memory Changelog**:
Riwayat setiap perubahan Long-term Memory yang dapat dilihat dan dibatalkan User.
_Avoid_: Memory history, revisions

## Proactivity

**Routine**:
Pekerjaan terjadwal milik Bot yang berjalan menurut jam lokal User.
_Avoid_: Cron, scheduled task, job

**Trigger**:
Peristiwa dari luar (misalnya kejadian di sebuah App) yang membangunkan Bot untuk bertindak.
_Avoid_: Event, hook, webhook

**Heartbeat**:
Peninjauan berkala oleh Bot atas konteks User untuk memutuskan sendiri apakah ada yang perlu dikerjakan.
_Avoid_: Check-in, polling, watch

**Run**:
Satu kali eksekusi Routine, Trigger, atau Heartbeat.
_Avoid_: Execution, job, invocation

**Missed Run**:
Run Routine yang tidak dapat berjalan karena tidak ada Desktop maupun Computer yang tersedia.
_Avoid_: Failed run, skipped run

**Catch-up**:
Kebijakan per Routine tentang nasib Missed Run: dijalankan sekali saat tempat eksekusi tersedia lagi, atau dilewati.
_Avoid_: Retry, backfill

## Permissions

**Action Class**:
Kategori risiko sebuah aksi Bot: `read`, `write`, `send`, `spend`, `destructive`, atau `execute`.
_Avoid_: Scope, permission level

**Policy**:
Keputusan Allow, Ask, atau Deny untuk tiap Action Class pada satu Bot.
_Avoid_: Rule, setting, preset

**Approval**:
Permintaan izin dari Bot kepada User untuk satu aksi spesifik yang Policy-nya Ask.
_Avoid_: Confirmation, prompt, permission request

**Vault**:
Tempat penyimpanan Secret milik User; nilainya tidak pernah terlihat oleh Bot.
_Avoid_: Keychain, secrets manager, credentials store

**Secret**:
Nilai rahasia (key, token, password) yang diinjeksikan ke sebuah aksi tanpa pernah melewati percakapan Bot.
_Avoid_: Credential, env var
