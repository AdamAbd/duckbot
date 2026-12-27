# ADR 0009: Usage Shows Vendor Limits Only Through Official Interfaces

- **Status:** Accepted
- **Date:** 2026-12-08
- **Updated:** 2026-12-27 (official interface of each vendor, see [Interfaces](#interfaces))
- **Updated:** 2026-12-23 (percent left, `Limits` and `Bots` tabs, Refresh, and a warning for each limit). The updated screen is planned for M23. The current code shows the percent used, without tabs or Refresh, and has one 80% warning

The **Usage** Settings tab and Sidebar **Usage Ring** display quota information in two strictly separate parts:

1. **`Bots` tab:** Duck Bot data showing per-vendor BYOK Model usage and Runs per Bot. Routines and Heartbeats appear only in this section.
2. **`Limits` tab:** Vendor 5-hour and weekly limits of each Coding Agent, from interactive Desktop sessions.

Duck Bot enforces four mandatory rules on the Coding Agent usage section:

1. **Official interfaces only:** Read vendor limits only through official interfaces. Read them only during a direct chat that uses the login of the CLI. See [Interfaces](#interfaces). Never read OS Keychain or `~/.claude/.credentials.json`, and never call vendor API endpoints directly with User tokens.
2. **No scheduled Runs in vendor limits:** Heartbeats use a BYOK Model ([ADR 0001](./0001-bot-durable-object-schedules-computer-executes.md), [ADR 0007](./0007-byok-everything.md)), and scheduled Coding Agent Runs follow [ADR 0005](./0005-scheduled-coding-agents-cloud-scheduler.md). Neither appears under Coding Agent vendor limits.
3. **Timestamp every snapshot:** Always display when the vendor data was captured (for example, `checked 10:12`).
4. **Numbers only to cloud:** The Desktop Bridge sends only numeric usage percentages and reset times to the cloud, never login tokens or account identifiers.

## Interfaces

Checked on 27 December 2026.

| Coding Agent | Official interface | Use in Duck Bot |
|---|---|---|
| Claude Code | The [`/usage` command](https://code.claude.com/docs/en/agent-sdk/typescript#sdkusagereport) in the same CLI session. Its answer has `usage_report.rate_limits` | The rows `session` (5-hour) and `weekly_all` (weekly) |
| Codex | [App Server](https://learn.chatgpt.com/docs/app-server): `account/rateLimits/read` and `account/rateLimits/updated` | The windows of 5 hours and 7 days of the `codex` limit |
| Antigravity | None found | Hidden |

- The Claude Code [statusline](https://code.claude.com/docs/en/statusline) has the same numbers, but it belongs to the terminal interface. Duck Bot runs Claude Code without a terminal. To read sessions that the User starts in a terminal, Duck Bot must change the Claude Code settings of the User. Duck Bot does not do that.
- `/usage` is a local command of the official CLI. It starts no Model turn. The CLI gets the numbers with its own login, and Duck Bot never sees that login.
- Anthropic marks `usage_report` as experimental. If its shape changes, or the version is too old, Duck Bot sends nothing and the last check stays.

## Consequences

- Usage UI shows percentages and Run counts only, with no money amounts, to preserve the calm UI baseline.
- An optional numeric threshold warning (for example, 20% left), set for each limit, posts a `usage-warning` card to Desk with capture time (`checked hh:mm`), never money.
- Usage shows the percent left, not the percent used.
- `Refresh` loads the newest snapshot that Duck Bot has. It never calls a vendor.
- Without a new check from a direct chat, the UI shows the last timestamped snapshot or an unavailable state. It never polls vendor endpoints.
- Matches [ADR 0005](./0005-scheduled-coding-agents-cloud-scheduler.md): the UI clearly separates active authentication modes and quota sources.
