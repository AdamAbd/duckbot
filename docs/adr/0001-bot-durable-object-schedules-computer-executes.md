# Satu Durable Object per Bot; eksekusi di Computer atau Desktop

Setiap Bot hidup sebagai satu Durable Object yang memegang state, percakapan, Memory, dan jadwal (Routine, Heartbeat, Dreaming lewat alarm/`schedule()`), serta menjadi pusat koneksi semua Surface. Pekerjaan yang butuh terminal, script Skill, atau Coding Agent tidak pernah berjalan di Worker: DO mendelegasikannya ke Computer (Instabox) atau Desktop. Kami memilih ini agar Bot tetap *always-on* meski laptop User tidur, sementara eksekusi berat dan berisiko terisolasi di mesin milik User.

## Consequences

- Computer bersifat opsional. Tanpa Computer, Bot tetap bisa chat, memakai Memory, Apps, Routine, dan Dreaming; hanya terminal, script Skill, dan Coding Agent yang membutuhkan Desktop atau Computer.
- Duck Bot tidak menyediakan shell bawaan (Dynamic Worker/Sandbox) atas biaya operator, sesuai prinsip BYOK.

## Considered Options

- **Loop Bot berjalan di Desktop (Tauri)**: ditolak, karena Bot mati saat laptop sleep/offline.
- **Loop Bot berjalan di Computer**: ditolak, karena setiap Bot jadi wajib punya Computer (biaya dan latensi bangun dari auto-pause).
