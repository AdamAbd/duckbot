//! Loopback fixture for tests/linux_pair.py.
#[tokio::main]
async fn main() {
    let relay = duckbot_bridge::fake_relay::FakeRelay::start(0).await.unwrap();
    println!("{}", relay.origin);
    std::future::pending::<()>().await;
}
