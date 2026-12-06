# ADR 0005: Scheduled Coding Agents — Cloud Scheduler and Per-Vendor Auth Policy

The `BotAgent` Durable Object schedules every Coding Agent Routine in the cloud using the IANA timezone of the User. The Desktop and Computer act only as executors. Duck Bot never collects, stores, or intermediates Coding Agent login credentials. Duck Bot always runs official, unmodified vendor binaries.

Duck Bot separates authentication eligibility between **interactive sessions** (started directly by the User) and **scheduled or background Runs**. The platform stores vendor eligibility as data in Cloudflare KV (`packages/domain`) so operators can change rules without a client deploy when vendor Terms of Service change.

- **Interactive Desktop sessions:** Duck Bot allows the User to sign in with their own subscription inside the unmodified binary (`claude`, `codex`, or `agy`).
- **Scheduled or background Runs (launch defaults):**
  - **Claude Code:** Default to a **BYOK API key** (`ANTHROPIC_API_KEY` from Vault). Local subscription scheduling stays `discouraged` (off by default) until Anthropic confirms that third-party cloud triggers of local `claude -p` comply with its unmodified-binary rule. Never use Claude Agent SDK with a subscription login.
  - **OpenAI Codex:** Default to a **BYOK Platform API key** (`OPENAI_API_KEY` or `CODEX_API_KEY`). Eligible Business and Enterprise workspaces can use a **Codex personal access token**. Consumer ChatGPT sign-in stays interactive-only at launch.
  - **Google Antigravity (`agy`):** Allowed on the Desktop with conditions through the unmodified `agy -p` or ACP interface using the account of the User. Antigravity Terms §6 and FAQ permit harness integration. Using `agy` as a raw Model proxy or sharing entitlements is strictly prohibited. When the laptop is closed, Antigravity Scheduled Automations in Google's cloud is an alternative.

Execution fallback order per Routine:

- For **BYOK API key** Runs (default for Claude Code and Codex): run on **Computer** (Instabox, isolated) or on **Desktop** if the task requires a local repository and the Desktop is online (with the BYOK key injected per Run).
- For **permitted local-login** Runs (`agy`): run on **Desktop** if online. If the Desktop is offline, fall back to Computer (when a BYOK key exists) or record a **Missed Run** and apply the **Catch-up** rule (`run once` within a bounded window, or `skip`, with no mass backfill).

## Considered Options

- **Allow Desktop subscription login for all vendors by default:** Rejected. OpenAI limits Codex personal access tokens to Business and Enterprise workspaces and recommends API keys for programmatic CLI workflows. Anthropic has not confirmed third-party cloud scheduling of local `claude -p`.
- **Use Tauri as the local scheduler:** Rejected. Laptop sleep or offline state causes missed schedules with no record.
- **Run subscription logins in Duck Bot cloud:** Rejected. This violates Anthropic, OpenAI, and Antigravity Terms of Service.

## Consequences

- Each Coding Agent Run executes in an isolated git worktree with native CLI sandbox mode, a local directory allowlist, clean environment variables, a timeout, a cost budget, and a kill switch (web and tray within 5 seconds). Output is always a branch or pull request, never a direct push to the default branch.
- Minimum cadence is hourly. Accounts never pool logins ([ADR 0006](./0006-single-user-accounts.md)). The UI shows the active authentication mode and quota source.
- Full analysis and verified sources as of December 6, 2026: [docs/analysis/scheduled-coding-agents.md](../analysis/scheduled-coding-agents.md).
