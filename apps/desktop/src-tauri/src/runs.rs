//! Local kill switch ("Pause all Runs" in the tray, `runs_pause_all` from the SPA).
//!
//! Stops every local Coding Agent session (process group, ≤ 5 s), tells the relay
//! (`sessions.stopped`, by `tray`), calls the server kill switch `POST /api/runs/pause-all` with
//! the Keychain bearer token, and tells the SPA (`duckbot://pause-all-runs`).

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::bridge::BridgeState;

pub const PAUSE_ALL_EVENT: &str = "duckbot://pause-all-runs";

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PauseAllResult {
    /// `paused` once local Runs are stopped.
    pub status: &'static str,
    /// Local Coding Agent Runs that were stopped.
    pub stopped_runs: Vec<String>,
    /// Server kill switch: `ok`, `not_available` (404), `signed_out`, `unreachable`, or `failed`.
    pub server: &'static str,
}

pub async fn pause_all<R: Runtime>(app: &AppHandle<R>) -> PauseAllResult {
    let bridge = app.state::<BridgeState>().0.clone();
    let (stopped_runs, server) = bridge.pause_all_local().await;
    let result = PauseAllResult { status: "paused", stopped_runs, server };
    let _ = app.emit(PAUSE_ALL_EVENT, result.clone());
    result
}
