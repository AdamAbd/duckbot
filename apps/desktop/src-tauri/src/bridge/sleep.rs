//! Linux sleep and wake signals. A missing system bus leaves the normal heartbeat in control.

use std::sync::Arc;
use std::time::Duration;

use futures_util::StreamExt;
use zbus::{zvariant::OwnedFd, Connection};

use super::service::Bridge;

#[zbus::proxy(
    default_service = "org.freedesktop.login1",
    default_path = "/org/freedesktop/login1",
    interface = "org.freedesktop.login1.Manager"
)]
trait Manager {
    #[zbus(signal)]
    fn prepare_for_sleep(&self, sleeping: bool) -> zbus::Result<()>;

    fn inhibit(&self, what: &str, who: &str, why: &str, mode: &str) -> zbus::Result<OwnedFd>;
}

async fn listen(bridge: &Bridge) -> zbus::Result<()> {
    let connection = Connection::system().await?;
    let manager = ManagerProxy::new(&connection).await?;
    let mut signals = manager.receive_prepare_for_sleep().await?;
    let delay = || manager.inhibit("sleep", "Duck Bot", "Send Desktop presence", "delay");
    // If logind refuses the delay, still try to send the event before suspension.
    let mut lock = delay().await.ok();
    while let Some(signal) = signals.next().await {
        let sleeping = signal.args()?.sleeping;
        bridge.prepare_for_sleep(sleeping).await;
        if sleeping {
            drop(lock.take());
        } else {
            lock = delay().await.ok();
        }
    }
    Ok(())
}

pub(super) async fn watch(bridge: Arc<Bridge>) {
    loop {
        let _ = listen(&bridge).await;
        tokio::time::sleep(Duration::from_secs(60)).await;
    }
}
