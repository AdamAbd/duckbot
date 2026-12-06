# Web-to-Desktop Bridge lewat relay cloud, bukan localhost

Desktop membuka WebSocket *keluar* ke sebuah Durable Object per Desktop; web (dan nanti mobile) mengirim perintah ke Coding Agent lokal lewat DO itu, dengan Pairing berbasis kode sekali pakai dan kunci perangkat. Memanggil `127.0.0.1` langsung dari web ditolak karena sejak Chrome 142 memicu prompt Local Network Access, terbentur CORS, dan tidak bisa dipakai dari HP. Pola ini sudah dibuktikan di twibbot (`HostLink` DO + `twibbot connect`), tetapi di Duck Bot daemon-nya menyatu dengan aplikasi Tauri.
