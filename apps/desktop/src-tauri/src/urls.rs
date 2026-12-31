//! Pure URL rules: API origin override, external links, and deep links.

use url::Url;

pub const DEEP_LINK_SCHEME: &str = "duckbot";
const MAX_URL_LEN: usize = 2048;

fn is_loopback(url: &Url) -> bool {
    matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
}

/// Same rule as `src/config.ts`: `https:` anywhere, `http:` only on loopback. Returns the origin.
pub fn normalize_api_url(value: &str) -> Option<String> {
    let url = Url::parse(value.trim()).ok()?;
    if !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    let ok = url.scheme() == "https" || (url.scheme() == "http" && is_loopback(&url));
    // Every launch or saved origin must also be a single literal CSP source.
    let origin = url.origin().ascii_serialization();
    (ok && origin.bytes().all(|c| c.is_ascii_alphanumeric() || b":/.-[]".contains(&c))).then_some(origin)
}

/// Links the app may open in the system browser: `https:`, or `http:` on loopback (local OAuth).
pub fn is_allowed_external_url(value: &str) -> bool {
    if value.len() > MAX_URL_LEN {
        return false;
    }
    match Url::parse(value) {
        Ok(url) => {
            url.username().is_empty()
                && (url.scheme() == "https" || (url.scheme() == "http" && is_loopback(&url)))
        }
        Err(_) => false,
    }
}

/// Deep links the app accepts: `duckbot://…` only, bounded length. The SPA parses the path.
pub fn is_allowed_deep_link(value: &str) -> bool {
    value.len() <= MAX_URL_LEN && Url::parse(value).is_ok_and(|url| url.scheme() == DEEP_LINK_SCHEME)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launch_origin_must_be_safe_for_the_desktop_policy() {
        for value in ["https://*.example", "https://a;foo"] {
            assert!(normalize_api_url(value).is_none());
        }
    }

    #[test]
    fn api_url_rules() {
        assert_eq!(
            normalize_api_url("https://duckbot-web.example.dev/path/"),
            Some("https://duckbot-web.example.dev".into())
        );
        assert_eq!(normalize_api_url("http://localhost:3000"), Some("http://localhost:3000".into()));
        assert_eq!(normalize_api_url("http://127.0.0.1:3001/"), Some("http://127.0.0.1:3001".into()));
        assert_eq!(normalize_api_url("http://evil.example"), None);
        assert_eq!(normalize_api_url("https://user:pw@example.com"), None);
        assert_eq!(normalize_api_url("file:///etc/passwd"), None);
        assert_eq!(normalize_api_url("not a url"), None);
    }

    #[test]
    fn external_url_rules() {
        assert!(is_allowed_external_url("https://accounts.google.com/o/oauth2/auth?x=1"));
        assert!(is_allowed_external_url("http://localhost:3000/api/auth/desktop/start"));
        assert!(!is_allowed_external_url("http://example.com"));
        assert!(!is_allowed_external_url("file:///Applications"));
        assert!(!is_allowed_external_url("javascript:alert(1)"));
        assert!(!is_allowed_external_url("duckbot://auth/callback"));
        assert!(!is_allowed_external_url(&format!("https://a.dev/{}", "x".repeat(MAX_URL_LEN))));
    }

    #[test]
    fn deep_link_rules() {
        assert!(is_allowed_deep_link("duckbot://auth/callback?code=abc&state=def"));
        assert!(!is_allowed_deep_link("https://duckbot.app/auth"));
        assert!(!is_allowed_deep_link("duckbotx://auth"));
        assert!(!is_allowed_deep_link(&format!("duckbot://{}", "x".repeat(MAX_URL_LEN))));
    }
}
