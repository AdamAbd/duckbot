# BYOK untuk semua layanan pihak ketiga, kecuali email

Model, Composio, Instabox, dan Infisical semuanya memakai BYOK Key atau akun milik User; Duck Bot tidak membayar pemakaian layanan pihak ketiga atas nama User. Ini menyimpang dari twibbot, yang memakai key Composio milik operator dengan cap bulanan: kami memilih friksi onboarding yang lebih tinggi demi biaya operator yang mendekati nol dan kejelasan bahwa setiap kuota adalah milik User sendiri. Satu-satunya pengecualian adalah email di Fase 2: menerima email butuh domain milik operator, sehingga inbound dan outbound default memakai Cloudflare Email milik operator dengan cap ketat, dan BYOK Resend tersedia untuk domain milik User.

## Consequences

- Tanpa BYOK Key Model, Bot tidak bisa berjalan; tidak ada model fallback gratis. Onboarding harus memandu User mendapatkan key.
- Kredit model yang dikelola Duck Bot (managed) ditunda sampai ada model bisnis.
