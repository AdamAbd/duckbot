# ADR 0005: Scheduled Coding Agents — Cloud Scheduler and Per-Vendor Auth Policy

- **Status:** Historical. [ADR 0012](./0012-interactive-agent-brain.md) replaces the authentication and scheduling rules below.
- **Date:** 2026-12-06

The `BotAgent` Durable Object schedules every Coding Agent Routine in the cloud using the IANA timezone of the User. The Desktop and Computer act only as executors. Duck Bot never collects, stores, or intermediates Coding Agent login tokens. Duck Bot always runs official, unmodified vendor binaries.

Duck Bot separates authentication eligibility between **interactive sessions** (started directly by the User) and **scheduled or background Runs**. The platform stores vendor eligibility as data in Cloudflare KV (`packages/domain`). Operators can update rules without a client deploy when vendor Terms of Service change.

- **Interactive Desktop sessions:** The User can sign in with their own subscription inside the unmodified binary (`claude`, `codex`, or `agy`).
- **Scheduled or background Runs (launch defaults):**
  - **Claude Code:** Default to a **BYOK API key** (`ANTHROPIC_API_KEY` from Vault). Local subscription scheduling stays `discouraged` (off by default) until Anthropic confirms third-party cloud triggers of local `claude -p`. Never use Claude Agent SDK with a subscription login.
  - **OpenAI Codex:** Default to a **BYOK Platform API key** (`OPENAI_API_KEY` or `CODEX_API_KEY`). Eligible Business and Enterprise accounts can use a **Codex personal access token**. Consumer ChatGPT sign-in stays interactive-only at launch.
  - **Google Antigravity (`agy`):** Conditionally allowed on Desktop through unmodified `agy -p` or ACP using the User's own account. Antigravity Terms §6 and FAQ permit harness integration. Raw Model proxying or entitlement sharing is strictly prohibited. Antigravity Scheduled Automations in Google's cloud is an alternative when the laptop is closed.

Execution fallback order per Routine:

- For **BYOK API key** Runs (default for Claude Code and Codex): run on **Computer** (Instabox, isolated). If the work requires a local repository and Desktop is online, run on **Desktop** with the BYOK key injected per Run.
- For **permitted local-login** Runs (`agy`): run on **Desktop** if online. If Desktop is offline, fall back to Computer when a BYOK key exists. Otherwise, record a **Missed Run** and apply the **Catch-up** setting (`run once` within a bounded window, or `skip`, with no mass backfill).

## Considered Options

- **Allow Desktop subscription login for all vendors by default:** Duck Bot rejects this option. OpenAI limits Codex personal access tokens to Business and Enterprise accounts and recommends API keys for programmatic workflows. Anthropic has not confirmed third-party cloud scheduling of local `claude -p`.
- **Use Tauri as the local scheduler:** Duck Bot rejects this option because laptop sleep or offline state causes missed schedules with no record.
- **Run subscription logins in Duck Bot cloud:** Duck Bot rejects this option because it violates Anthropic, OpenAI, and Antigravity Terms of Service.

## Consequences

- Each Coding Agent Run uses an isolated git worktree, native sandbox mode, a local directory allowlist, and clean environment variables. Each Run enforces a timeout and a 5-second kill switch (web and tray). Output is always a branch or pull request, never a push to the default branch.
- Minimum cadence is hourly. Accounts never pool logins ([ADR 0006](./0006-single-user-accounts.md)). The UI shows the active authentication mode and quota source ([ADR 0009](./0009-usage-official-interfaces-only.md)).
- Full analysis and verified sources as of December 6, 2026: [docs/analysis/scheduled-coding-agents.md](../analysis/scheduled-coding-agents.md).
