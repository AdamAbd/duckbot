//! Vendor limits of a Coding Agent (`usage.snapshot`, §7.4, ADR 0009).
//!
//! Official interfaces only, and only inside a direct chat that uses the CLI's own login:
//! - Claude Code: the `usage_report` of the `/usage` command
//!   (<https://code.claude.com/docs/en/agent-sdk/typescript#sdkusagereport>).
//! - Codex: `account/rateLimits/read` and `account/rateLimits/updated` of App Server
//!   (<https://learn.chatgpt.com/docs/app-server>).
//! - Antigravity: no source, so its limits stay hidden.
//!
//! The vendor messages also contain account data. `Snapshot` has no field for a vendor text, so
//! only the numbers below can leave this Desktop.

use serde::Serialize;
use serde_json::Value;

use super::protocol::{Agent, AuthKind, RunMode, SessionStart};

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Limit {
    name: &'static str,
    used_percent: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    resets_at: Option<u64>,
}

/// The limits that a vendor sent in this Run. `None` = not sent, so Usage hides it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Limits {
    five_hour: Option<Limit>,
    weekly: Option<Limit>,
}

/// The complete `usage.snapshot` payload. The event frame adds the check time (`at`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Snapshot {
    agent: Agent,
    source: &'static str,
    limits: Vec<Limit>,
}

/// A Run with an API key has no subscription limits. A Routine never sends limits.
pub fn sends_limits(start: &SessionStart) -> bool {
    start.mode == RunMode::Interactive && start.auth == AuthKind::LocalLogin
}

impl Limits {
    fn some(self) -> Option<Self> {
        (self.five_hour.is_some() || self.weekly.is_some()).then_some(self)
    }

    /// A Codex update can omit a limit. The last value of this Run then stays.
    pub fn merge(&mut self, new: Limits) {
        self.five_hour = new.five_hour.or(self.five_hour.take());
        self.weekly = new.weekly.or(self.weekly.take());
    }

    pub fn snapshot(&self, agent: Agent) -> Snapshot {
        Snapshot {
            agent,
            source: if agent == Agent::Codex { "app_server" } else { "cli" },
            limits: self.five_hour.iter().chain(&self.weekly).cloned().collect(),
        }
    }
}

fn limit(name: &'static str, used: &Value, resets_at: Option<u64>) -> Option<Limit> {
    let used_percent = used.as_f64()?.clamp(0.0, 100.0);
    Some(Limit { name, used_percent, resets_at })
}

/// The assistant message that answers `/usage`. Older versions send no `usage_report`.
pub fn claude(message: &Value) -> Option<Limits> {
    let rows = message.pointer("/usage_report/rate_limits/limits")?.as_array()?;
    let find = |kind: &str, name| {
        let row = rows.iter().find(|r| r["kind"] == kind)?;
        limit(name, &row["percent"], row["resets_at"].as_str().and_then(iso_ms))
    };
    Limits {
        five_hour: find("session", "5h"),
        weekly: find("weekly_all", "7d"),
    }
    .some()
}

/// The result of `account/rateLimits/read` or the params of `account/rateLimits/updated`.
pub fn codex(body: &Value) -> Option<Limits> {
    let bucket = body.pointer("/rateLimitsByLimitId/codex").unwrap_or(&body["rateLimits"]);
    // Other limits, for example of one Model, are not the limits of the plan.
    if bucket["limitId"].as_str().is_some_and(|id| id != "codex") {
        return None;
    }
    let mut out = Limits::default();
    for window in [&bucket["primary"], &bucket["secondary"]] {
        let resets_at = window["resetsAt"].as_u64().and_then(epoch_ms);
        match window["windowDurationMins"].as_u64() {
            // Codex can round the length of a window.
            Some(295..=305) => out.five_hour = limit("5h", &window["usedPercent"], resets_at),
            Some(10_020..=10_140) => out.weekly = limit("7d", &window["usedPercent"], resets_at),
            _ => {}
        }
    }
    out.some()
}

/// Year 2100. A later time is not a reset time.
const MAX_MS: u64 = 4_102_444_800_000;

/// Codex sends Unix seconds. Accept milliseconds too: the protocol does not name the unit.
fn epoch_ms(n: u64) -> Option<u64> {
    let ms = if n < 100_000_000_000 { n * 1000 } else { n };
    (ms <= MAX_MS).then_some(ms)
}

/// `2026-12-27T18:00:00.123Z` or with an offset such as `+07:00`, to epoch milliseconds.
fn iso_ms(s: &str) -> Option<u64> {
    let b = s.as_bytes();
    if !s.is_ascii() || b.len() < 20 || (b[4], b[7], b[10], b[13], b[16]) != (b'-', b'-', b'T', b':', b':') {
        return None;
    }
    let num = |t: &str| t.bytes().all(|c| c.is_ascii_digit()).then(|| t.parse::<i64>().ok()).flatten();
    let (year, month, day) = (num(&s[0..4])?, num(&s[5..7])?, num(&s[8..10])?);
    let (hour, minute, second) = (num(&s[11..13])?, num(&s[14..16])?, num(&s[17..19])?);
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    let zone = s[19..].trim_start_matches(|c: char| c == '.' || c.is_ascii_digit());
    let offset = match zone.as_bytes() {
        b"Z" => 0,
        [sign @ (b'+' | b'-'), _, _, b':', _, _] => {
            let minutes = num(&zone[1..3])? * 60 + num(&zone[4..6])?;
            if *sign == b'+' {
                minutes
            } else {
                -minutes
            }
        }
        _ => return None,
    };
    // Days since 1970-01-01 in the Gregorian calendar. The year starts in March.
    let y = if month > 2 { year } else { year - 1 };
    let day_of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let days = 365 * y + y / 4 - y / 100 + y / 400 + day_of_year - 719_468;
    let ms = (days * 86_400 + hour * 3600 + (minute - offset) * 60 + second) * 1000;
    u64::try_from(ms).ok().filter(|ms| *ms <= MAX_MS)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn claude_usage_report_keeps_only_numbers() {
        let message = json!({
            "type": "assistant", "session_id": "ses_private",
            "message": {"content": [{"type": "text", "text": "a@example.com"}]},
            "usage_report": {
                "session": {"total_cost_usd": 1.5},
                "rate_limits": {
                    "account_id": "acc_private",
                    "limits": [
                        {"kind": "session", "group": "session", "percent": 23.5, "resets_at": "2026-12-27T18:00:00.123456+00:00", "token": "sk-private"},
                        {"kind": "weekly_scoped", "group": "weekly", "percent": 99, "resets_at": null},
                        {"kind": "weekly_all", "group": "weekly", "percent": 41, "resets_at": null}
                    ],
                    "extra_usage": {"is_enabled": true, "used_credits": 500}
                }
            }
        });
        assert_eq!(
            serde_json::to_value(claude(&message).unwrap().snapshot(Agent::ClaudeCode)).unwrap(),
            json!({"agent": "claude-code", "source": "cli", "limits": [
                {"name": "5h", "usedPercent": 23.5, "resetsAt": 1_798_394_400_000u64},
                {"name": "7d", "usedPercent": 41.0}
            ]})
        );
        for none in [json!({}), json!({"usage_report": {"rate_limits": null}}), json!({"usage_report": {"rate_limits": {"limits": []}}})] {
            assert_eq!(claude(&none), None, "{none}");
        }
    }

    #[test]
    fn codex_limits_merge_and_keep_only_numbers() {
        let read = json!({
            "accountId": "acc_private",
            "rateLimits": {"limitId": "codex_other", "primary": {"usedPercent": 1, "windowDurationMins": 300}},
            "rateLimitsByLimitId": {"codex": {
                "limitId": "codex", "planType": "pro", "credits": {"balance": "12"},
                "primary": {"usedPercent": 25, "windowDurationMins": 300, "resetsAt": 1_798_394_400},
                "secondary": {"usedPercent": 130, "windowDurationMins": 10080, "resetsAt": 1_798_394_400_000u64}
            }}
        });
        let mut limits = codex(&read).unwrap();
        limits.merge(codex(&json!({"rateLimits": {"primary": {"usedPercent": 26, "windowDurationMins": 300}}})).unwrap());
        assert_eq!(
            serde_json::to_value(limits.snapshot(Agent::Codex)).unwrap(),
            json!({"agent": "codex", "source": "app_server", "limits": [
                {"name": "5h", "usedPercent": 26.0},
                {"name": "7d", "usedPercent": 100.0, "resetsAt": 1_798_394_400_000u64}
            ]})
        );
        // The limit of one Model, an unknown window, and no window: nothing to show.
        for none in [
            json!({"rateLimits": {"limitId": "codex_other", "primary": {"usedPercent": 1, "windowDurationMins": 300}}}),
            json!({"rateLimits": {"primary": {"usedPercent": 1, "windowDurationMins": 60}, "secondary": null}}),
            json!({"rateLimits": null}),
        ] {
            assert_eq!(codex(&none), None, "{none}");
        }
    }

    #[test]
    fn reset_times() {
        assert_eq!(iso_ms("1970-01-01T00:00:01Z"), Some(1000));
        assert_eq!(iso_ms("2024-02-29T00:00:00Z"), Some(1_709_164_800_000));
        assert_eq!(iso_ms("2026-12-28T01:00:00+07:00"), Some(1_798_394_400_000));
        assert_eq!(iso_ms("2026-12-27T13:00:00-05:00"), Some(1_798_394_400_000));
        for bad in ["", "tomorrow", "2026-12-27", "2026-13-27T18:00:00Z", "2026-12-27T18:00:00", "9999-12-27T18:00:00Z"] {
            assert_eq!(iso_ms(bad), None, "{bad}");
        }
        assert_eq!(epoch_ms(u64::MAX), None);
    }

    #[test]
    fn a_routine_or_an_api_key_sends_nothing() {
        let sends = |mode: &str, auth: &str| {
            let start = json!({
                "runId": "run_1", "agent": "claude-code", "projectDir": "/tmp", "prompt": "Hi", "mode": mode, "auth": auth,
                "budget": {"maxSeconds": 60}, "branch": "duckbot/run_1"
            });
            sends_limits(&SessionStart::parse(start).unwrap())
        };
        assert!(sends("interactive", "local_login"));
        assert!(!sends("interactive", "api_key"));
        assert!(!sends("scheduled", "local_login"));
        assert!(!sends("scheduled", "api_key"));
    }
}
