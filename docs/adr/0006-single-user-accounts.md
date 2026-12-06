# Satu akun untuk satu orang sampai Fase 2

Duck Bot tidak mengenal Workspace, Team, atau undangan anggota di Fase 1 dan 2; setiap data dimiliki langsung oleh satu User, dan Group/Channel berisi satu User dengan banyak Bot. Alasannya dua: ToS vendor (Anthropic, OpenAI, Antigravity) melarang berbagi atau *pooling* entitlement, sehingga login Coding Agent dan BYOK Key harus jelas milik satu orang; dan model tenancy tunggal jauh lebih sederhana untuk Permissions, Vault, dan billing.

## Consequences

- Multi-user (Workspace dengan banyak manusia) dijadwalkan setelah Fase 2 dan akan membutuhkan migrasi kepemilikan data dari User ke Workspace; biaya ini diterima secara sadar.
