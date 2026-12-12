//! Shared app state managed by Tauri.

use std::sync::Mutex;

use crate::token_store::TokenStore;

pub struct AppState {
    pub tokens: Box<dyn TokenStore>,
    /// Deep links that arrived before the SPA subscribed (cold start). Drained once.
    pub pending_links: Mutex<Vec<String>>,
    /// Validated `DUCKBOT_API_URL` from the launch environment, if any.
    pub api_url_override: Option<String>,
}

impl AppState {
    pub fn new(tokens: Box<dyn TokenStore>, api_url_override: Option<String>) -> Self {
        Self { tokens, pending_links: Mutex::new(Vec::new()), api_url_override }
    }

    pub fn push_links(&self, links: impl IntoIterator<Item = String>) {
        if let Ok(mut pending) = self.pending_links.lock() {
            pending.extend(links);
            // Bound the queue: a flood of links must not grow memory.
            let len = pending.len();
            if len > 16 {
                pending.drain(..len - 16);
            }
        }
    }

    pub fn take_links(&self) -> Vec<String> {
        self.pending_links.lock().map(|mut p| std::mem::take(&mut *p)).unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::token_store::MemoryTokenStore;

    #[test]
    fn pending_links_are_bounded_and_drained_once() {
        let state = AppState::new(Box::new(MemoryTokenStore::default()), None);
        state.push_links((0..20).map(|i| format!("duckbot://x/{i}")));
        let links = state.take_links();
        assert_eq!(links.len(), 16);
        assert_eq!(links.first().map(String::as_str), Some("duckbot://x/4"));
        assert!(state.take_links().is_empty());
    }
}
