# Scheduled Coding Agents: scheduler di cloud, Desktop sebagai executor

Routine yang memakai Coding Agent dijadwalkan oleh DO Bot, dan dijalankan di Desktop memakai binary resmi tanpa modifikasi dengan login User sendiri; Duck Bot tidak pernah mengumpulkan, menyimpan, atau menjadi perantara token Coding Agent. Bila Desktop offline, Run pindah ke Computer memakai BYOK Key dari Vault (bukan login subscription); bila keduanya tidak tersedia, Run menjadi Missed Run dan mengikuti Catch-up. Izin subscription per vendor disimpan sebagai data (`allowed | discouraged | blocked`) karena ToS vendor berubah lebih cepat daripada siklus rilis.

## Considered Options

- **Selalu BYOK API key (pola twibbot, `routines: false`)**: paling aman secara ToS, tetapi membuang kuota subscription yang sah dipakai User di mesinnya sendiri.
- **Subscription login dijalankan di cloud milik Duck Bot**: ditolak; Anthropic melarang pihak ketiga merutekan kredensial plan atas nama User.

## Consequences

- Setiap Run Coding Agent berjalan di git worktree tersendiri dengan mode sandbox native CLI, allowlist direktori, env yang tidak diwarisi, timeout/budget, dan kill switch; hasilnya berupa branch/PR, tidak pernah push ke default branch.
- Cadence minimal per jam, tanpa pooling login, dengan disclosure di UI.
- Analisis lengkap: `docs/analysis/scheduled-coding-agents.md`.
