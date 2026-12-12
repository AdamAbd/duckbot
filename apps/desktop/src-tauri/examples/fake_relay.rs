//! Local fake relay for the manual proof: `cargo run --example fake_relay --features fake-relay -- 8787`.
//! Then launch the app with `DUCKBOT_API_URL=http://127.0.0.1:8787` and drive it with curl:
//! `POST /fake/confirm {"code"}`, `POST /fake/command {"name","payload"}`, `GET /fake/events`, `GET /fake/state`.

use duckbot_desktop_lib::bridge::fake_relay::FakeRelay;

#[tokio::main]
async fn main() {
    let port: u16 = std::env::args().nth(1).and_then(|p| p.parse().ok()).unwrap_or(8787);
    let relay = FakeRelay::start(port).await.expect("bind");
    println!("fake relay listening on {}", relay.origin);
    std::future::pending::<()>().await;
}
