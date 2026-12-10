# Evaluation: Scheduled Coding Agents from Desktop Tauri

**Question:** In `twibbot/app`, all background Routines require a BYOK API key to comply with vendor Terms of Service. Can Duck Bot safely run scheduled Coding Agent Routines (Claude Code, Codex, and Antigravity `agy`) from the Desktop Tauri app using the User's subscription login?

This evaluation examines three areas: **vendor Terms of Service (ToS)**, **execution security and Permissions**, and **reliability** when a laptop sleeps or goes offline.

**Short verdict:** *Schedule in the cloud, enforce per-vendor authentication policy, and isolate every Run.*

- **ToS:** Keep **interactive sessions** (User subscription login in unmodified official binaries) separate from **scheduled or background Runs**. At launch, **Claude Code** and **Codex** default to **BYOK API keys** for scheduled Runs. Eligible Business and Enterprise Codex accounts can also use Codex personal access tokens. **Google Antigravity (`agy`)** is conditionally allowed for scheduled Desktop Runs through official interfaces (`agy -p` or ACP).
- **Security:** Every Run requires strict isolation: git worktree, native sandbox, local directory allowlist, Vault proxy, and kill switch.
- **Reliability:** Laptop sleep and offline state are the weakest link. The scheduler stays in the cloud (`BotAgent` DO), while Desktop and Computer act strictly as executors.

This decision is recorded in [ADR 0005](../adr/0005-scheduled-coding-agents-cloud-scheduler.md) and [ADR 0010](../adr/0010-coding-agent-is-tool-never-brain.md).

> All vendor sources were verified live on December 6, 2026. Vendor Terms of Service change rapidly. Review them before every major release and store vendor policy in Cloudflare KV.

---

## 1. Vendor Terms of Service

### Claude Code: Unresolved for Third-Party Cloud Schedulers — Default to BYOK API Key

Sources: [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance), [Claude Help Center (October 31, 2026)](https://support.claude.com/en/articles/15036540), [Cloud routines](https://code.claude.com/docs/en/routines), and [Desktop scheduled tasks](https://code.claude.com/docs/en/desktop-scheduled-tasks).

- **Prohibited:** Anthropic forbids third-party apps from offering Claude.ai login or routing requests through Free, Pro, Max, or Ultra plan logins on behalf of users. Third-party apps must never collect, store, or intermediate Claude.ai session tokens.
- **Commercial and SDK rules:** Commercial integrations require Commercial Terms, must keep the published binary intact, and must bill end users directly. Third-party apps using **Claude Agent SDK** must use API-key authentication.
- **Permitted:** End users can sign in to the unmodified Claude Code binary with their own Claude subscription.
- **Metering context:** The October 31, 2026 help article states that signed-in `claude -p` usage draws from subscription limits, which assume ordinary individual usage. Anthropic also offers its own cloud routines and Desktop schedules.

**Assessment:** Invoking the unmodified `claude` binary for **interactive sessions** started by the User is compliant. Anthropic has published no ruling for **unattended Runs triggered by a third-party cloud scheduler** calling `claude -p --output-format stream-json`. Duck Bot therefore defaults to a **BYOK API key (`ANTHROPIC_API_KEY`) for scheduled Runs**. Local subscription scheduling stays `discouraged` (off by default) until Anthropic clarifies that flow.

### OpenAI Codex: Interactive Allowed — Scheduled Defaults to BYOK API Key (or Workspace Access Token)

Sources: [Authentication](https://learn.chatgpt.com/docs/auth), [Non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode), [App Server](https://learn.chatgpt.com/docs/app-server), [Scheduled tasks](https://learn.chatgpt.com/docs/automations?surface=app), and [Codex access tokens](https://learn.chatgpt.com/docs/enterprise/access-tokens).

- The live auth page directs programmatic Codex workflows (such as CI/CD) to use API key authentication.
- `codex exec` reuses saved binary authentication by default and supports `CODEX_API_KEY` for per-Run overrides. App Server supports Codex-managed ChatGPT OAuth and API-key login.
- **Codex personal access tokens** for trusted scripts and schedulers apply specifically to **Business and Enterprise** accounts, not consumer ChatGPT sign-in tokens.

**Assessment:** For **interactive sessions**, the User can use Codex-managed ChatGPT sign-in or an API key via `codex app-server` or `codex exec`. For **scheduled or background Runs**, Duck Bot defaults to a **BYOK Platform API key (`OPENAI_API_KEY` or `CODEX_API_KEY`)**. Eligible Business and Enterprise accounts can also use a **Codex personal access token**. Consumer ChatGPT sign-in stays out of scheduled options at launch.

### Google Antigravity (`agy`): Conditionally Allowed (Interactive and Scheduled on Desktop)

Sources: [Antigravity Terms §6](https://antigravity.google/terms/), [Antigravity FAQ](https://antigravity.google/docs/faq/), [Antigravity Changelog](https://antigravity.google/docs/changelog/), and [Varun Mohan (Google) on X](https://x.com/_mohansolo/status/2127598572006744189).

- **Prohibited:** Using Antigravity OAuth tokens directly inside third-party software, modifying the runtime, or sharing and pooling entitlements. Using the harness as a **raw Model proxy** (such as a Bot Brain) is strictly prohibited ([ADR 0010](../adr/0010-coding-agent-is-tool-never-brain.md)).
- **Permitted:** Terms §6 permits running the unmodified Antigravity harness through supported interfaces. This includes third-party UIs via ACP, tool calls from another harness, and headless `agy -p`.
- **Sanction scope:** Violations suspend Antigravity access (with an appeal path) without affecting the broader Google account. The old `twibbot/app` block on `agy` is obsolete.
- **Cloud alternative:** Google's changelog confirms that **Scheduled Automations** existed in Antigravity cloud by December 3, 2026.

**Assessment:** Both interactive and scheduled Runs on **Desktop** using the unmodified `agy` binary (`agy -p` or ACP) with the User's own account are **conditionally allowed**. Because applying §6 to Duck Bot's scheduler remains an inference, Duck Bot controls it with a KV vendor policy flag and forbids raw Model proxying.

### Launch Eligibility Matrix

| Coding Agent | Interactive on Desktop (User login) | Scheduled / Background (Launch Default) | Subscription Login in Duck Bot Cloud | Bot Brain / Raw Model Proxy |
|---|---|---|---|---|
| **Claude Code** | Allowed (unmodified binary, no Agent SDK) | **BYOK API key** (`ANTHROPIC_API_KEY`; subscription = `discouraged` pending confirmation) | Prohibited | Prohibited |
| **Codex** | Allowed (ChatGPT sign-in or API key) | **BYOK API key** (`OPENAI_API_KEY` / `CODEX_API_KEY`; Business/Enterprise: personal access token) | Prohibited | Prohibited |
| **Antigravity (`agy`)** | Allowed (official `agy -p` or ACP) | **Conditionally allowed** on Desktop (unmodified binary, own account; alternative: Antigravity Scheduled Automations) | Prohibited | Prohibited |

---

## 2. Execution Security and Permissions

A scheduled Coding Agent Routine is the most autonomous action in Duck Bot because code runs without the User present. Per *Security by Design*, controls are strictest here:

| Risk | Control |
|---|---|
| Compromised cloud account commands Desktop arbitrarily | Closed command protocol (no arbitrary shell). `projectDir` must exist in the **local** Desktop allowlist (read-only default). The daemon authenticates its outbound WebSocket by signing a server challenge with a device key stored in the OS Keychain via Rust `keyring` |
| Coding Agent corrupts repo or pushes broken code | Isolated git worktree per Run. Output is always a branch or pull request, never a push to the default branch. `destructive` can never be permanent `Allow`. Use repo-scoped fine-grained GitHub tokens via short-TTL Infisical Agent Vault sessions |
| Coding Agent accesses unrelated files or networks | Native sandbox mode (`codex --sandbox workspace-write`, `claude --permission-mode` plus tool allowlist). Clean environment (never inherit User shell env) |
| Secret leakage | Inject Secrets per Run through Vault (Infisical Agent Vault proxy or built-in Vault) and redact Secret values from tool output ([ADR 0008](../adr/0008-vault-secrets-never-in-context.md)) |
| Prompt injection from repo, issue, or email text | Treat external content as untrusted data, never instructions. Forward Coding Agent permission prompts into server `ApprovalStore`. Enforce per-Routine `execute` Policy, loop guards, and budgets |
| Runaway Run drains User quota | Enforce per-Run time and Run budgets, minimum hourly cadence, daily Run caps, and web plus tray kill switch (5 seconds maximum) |
| User unaware of background activity | Show active indicator in tray and send an always-on native notification (`Run started on a Desktop`) when a remote Run starts. Post a summary to Desk and keep audit logs (D1, R2, and Agent Vault HTTP metadata) |

---

## 3. Reliability When Laptop Sleeps or Goes Offline

A Desktop cannot guarantee scheduled delivery because:

- The laptop can sleep, close its lid, enter App Nap, or power off.
- The laptop can lose network access.
- The User can force-quit the app.
- A vendor binary login can expire.

Therefore, **schedule in `BotAgent` DO in the cloud, and use Desktop and Computer strictly as executors.**

```mermaid
flowchart TD
  A[BotAgent DO: Routine due<br/>in User local timezone] --> B[Policy Gate: check KV vendor flag,<br/>auth mode, and daily budget]
  B -->|blocked or budget exceeded| X[Skip and notify Desk]
  B -->|allowed| C{Run auth mode?}
  C -->|BYOK API key<br/>default Claude & Codex| D{Needs local repo<br/>and Desktop online?}
  D -->|yes| E[Run on Desktop<br/>with Vault BYOK API key]
  D -->|no| F{Computer available?}
  F -->|yes| G[Run on Computer Instabox<br/>with Vault BYOK API key]
  F -->|no| M[Missed Run → Desk]
  C -->|Permitted local login<br/>for example agy| H{Desktop online<br/>and login valid?}
  H -->|yes| I[Run on Desktop<br/>official binary + User account]
  H -->|no| F2{Computer + BYOK key<br/>fallback allowed?}
  F2 -->|yes| G
  F2 -->|no| M
  M --> K{Catch-up setting}
  K -->|run once within N-hour window| L[Run once when<br/>executor returns]
  K -->|skip| N[Skip until next schedule]
  E & G & I --> J[Deliver branch or PR + summary to Desk]
```

| Situation | System Behavior |
|---|---|
| BYOK Run (default Claude Code and Codex) with Computer configured | Runs on Computer (Instabox, isolated). If work requires a local repo and Desktop is online, it can run on Desktop with the BYOK key injected per Run |
| Scheduled `agy` Run with Desktop online | Runs on Desktop using the unmodified `agy` binary of the User |
| Desktop sleeps or goes offline when Desktop is needed | Falls back to Computer if policy and BYOK key allow; otherwise records a **Missed Run** in Desk with push notification |
| Neither Computer nor Desktop available | Records a Missed Run in Desk. Catch-up runs once within a bounded window (default for daily Routines) or skips (default for hourly Routines). Never performs mass backfill |
| Desktop wakes during an active Computer Run | The active Run finishes on Computer. Duck Bot never migrates a Run mid-flight |
| Vendor login expires | Pre-Run health check detects expiry, treats Desktop as unavailable, falls back if allowed, and notifies the User to sign in again |

Optional enhancement: while a Run is active on AC power, the Desktop can request a macOS power assertion to reduce idle sleep. This feature is opt-in and never replaces cloud scheduling.

---

## 4. Recommended Architecture

1. **Schedule in `BotAgent` DO** using the User's IANA timezone ([ADR 0001](../adr/0001-bot-durable-object-schedules-computer-executes.md)) with idempotent occurrence keys.
2. **Store explicit policy by vendor, auth mode, and Run mode in Cloudflare KV** (`packages/domain`) so changes apply without deploys:
   ```ts
   // packages/domain — vendor policy stored in Cloudflare KV
   scheduledPolicy: {
     claude: { apiKey: "allowed", subscriptionDesktop: "discouraged" }, // awaiting Anthropic confirmation
     codex:  { apiKey: "allowed", workspaceAccessToken: "allowed", subscriptionDesktop: "blocked" },
     agy:    { desktopHeadless: "allowed", rawModelProxy: "blocked" },
   }
   ```
3. **Never touch Coding Agent login tokens.** Spawn only official, unmodified binaries, and never use Claude Agent SDK with a subscription login.
4. **Enforce ToS guardrails in product UX:**
   - Enforce minimum hourly cadence.
   - Keep accounts strictly single-user with no entitlement pooling ([ADR 0006](../adr/0006-single-user-accounts.md)).
   - Display clear UI disclosure of the authentication mode and quota source ([ADR 0009](../adr/0009-usage-official-interfaces-only.md)).
   - Verify authentication mode in the Policy Gate before every Run starts.
5. **Apply full per-Run isolation** as defined in Section 2.

## 5. Remaining Risks

| Risk | Likelihood | Response |
|---|---|---|
| A vendor tightens headless or scheduling ToS | Medium | Flip the KV policy flag immediately with zero deploy; BYOK Computer fallback is already active |
| A vendor changes headless JSON or ACP output format | Medium | Keep isolated per-vendor adapters in the Rust daemon covered by fixture contract tests |
| Windows `.cmd` wrappers and `PATH` resolution issues | High (unverified) | Ship macOS only in Phase 1; verify Windows Bridge before M8 release |
| User expects Coding Agent Routines to run without a Computer while laptop sleeps | High | Surface Missed Runs clearly in Desk and explain the fallback chain during onboarding |

> Not legal advice. Review vendor Terms of Service quarterly and confirm gray-area flows directly with vendors before major launches.
