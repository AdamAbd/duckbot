# ADR 0009: Usage Shows Vendor Limits Only Through Official Interfaces

- **Status:** Accepted
- **Date:** 2026-12-08
- **Updated:** 2026-12-23 (percent left, `Limits` and `Bots` tabs, Refresh, and a warning for each limit). The updated screen is planned for M23. The current code shows the percent used, without tabs or Refresh, and has one 80% warning

The **Usage** Settings tab and Rail **Usage Ring** display quota information in two strictly separate parts:

1. **`Bots` tab:** Duck Bot data showing per-vendor BYOK Model usage and Runs per Bot. Routines and Heartbeats appear only in this section.
2. **`Limits` tab:** Vendor 5-hour and weekly limits of each Coding Agent, from interactive Desktop sessions.

Duck Bot enforces four mandatory rules on the Coding Agent usage section:

1. **Official interfaces only:** Read vendor limits only through official interfaces. For Claude Code, use statusline JSON (`rate_limits.five_hour`, `rate_limits.seven_day`) during an active interactive session. Never read OS Keychain or `~/.claude/.credentials.json`, and never call vendor API endpoints directly with User tokens.
2. **No scheduled Runs in vendor limits:** Heartbeats use a BYOK Model ([ADR 0001](./0001-bot-durable-object-schedules-computer-executes.md), [ADR 0007](./0007-byok-everything.md)), and scheduled Coding Agent Runs follow [ADR 0005](./0005-scheduled-coding-agents-cloud-scheduler.md). Neither appears under Coding Agent vendor limits.
3. **Timestamp every snapshot:** Always display when the vendor data was captured (for example, `checked 10:12`).
4. **Numbers only to cloud:** The Desktop Bridge sends only numeric usage percentages and reset times to the cloud, never login tokens or account identifiers.

## Consequences

- Usage UI shows percentages and Run counts only, with no money amounts, to preserve the calm UI baseline.
- An optional numeric threshold warning (for example, 20% left), set for each limit, posts a `usage-warning` card to Desk with capture time (`checked hh:mm`), never money.
- Usage shows the percent left, not the percent used.
- `Refresh` loads the newest snapshot that Duck Bot has. It never calls a vendor.
- Without fresh interactive statusline data, the UI shows the last timestamped snapshot or an unavailable state. It never polls vendor endpoints.
- Matches [ADR 0005](./0005-scheduled-coding-agents-cloud-scheduler.md): the UI clearly separates active authentication modes and quota sources.
