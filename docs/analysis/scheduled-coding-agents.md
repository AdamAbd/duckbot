# Evaluation: Scheduled Coding Agents from Desktop Tauri

**Question:** In `twibbot/app`, all background Routines require a BYOK API key to comply with vendor Terms of Service. Is it safe for Duck Bot to run scheduled Coding Agent Routines (Claude Code, Codex, and `agy`) from the Desktop Tauri app using the subscription login of the User?

This evaluation examines three areas: **vendor Terms of Service (ToS)**, **execution security and Permissions**, and **reliability** when a laptop sleeps or goes offline.

**Short verdict:** *Schedule in the cloud, enforce per-vendor authentication policy, and isolate every Run.*

- **ToS:** Keep **interactive sessions** (User subscription login in unmodified official binaries is permitted for all three vendors) separate from **scheduled or background Runs**. At launch, **Claude Code** and **Codex** default to **BYOK API keys** for scheduled Runs (eligible Business and Enterprise Codex workspaces can also use Codex personal access tokens). **Google Antigravity (`agy`)** is conditionally allowed for scheduled Desktop Runs using the User's own account through official interfaces (`agy -p` or ACP).
- **Security:** Every Run requires strict isolation (git worktree, native CLI sandbox, local directory allowlist, Vault proxy, and kill switch).
- **Reliability:** Laptop sleep and offline state are the weakest link. The scheduler must stay in the cloud (`BotAgent` DO), while Desktop and Computer act strictly as executors.

This decision is recorded in [ADR 0005](../adr/0005-scheduled-coding-agents-cloud-scheduler.md).

> All vendor sources were verified live in a browser on December 6, 2026. Vendor Terms of Service change rapidly. Review them before every major release and store vendor policy as data in Cloudflare KV.

---

## 1. Vendor Terms of Service

### Claude Code: Unresolved for Third-Party Cloud Schedulers — Default to BYOK API Key

Sources: [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance), [Claude Help Center (October 31, 2026)](https://support.claude.com/en/articles/15036540), [Cloud routines](https://code.claude.com/docs/en/routines), and [Desktop scheduled tasks](https://code.claude.com/docs/en/desktop-scheduled-tasks).

- Prohibited: *"Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users... may not collect, store, or intermediate Claude.ai credentials or session tokens."*
- Commercial products integrating Claude Code require Commercial Terms (unless otherwise agreed), must keep the published binary and built-in auth intact, and must bill end users directly. Third-party apps building on Claude capabilities — including **Claude Agent SDK** — are directed to use API-key authentication.
- Permitted: The legal page preserves an end user's ability to sign in to *"the unmodified Claude Code binary with their own Claude subscription."*
- Metering context: The October 31, 2026 help article states that signed-in Agent SDK and `claude -p` usage *"still draw from your subscription limits,"* and advertised limits assume *"ordinary, individual usage."* Anthropic also offers its own cloud routines and Desktop scheduled tasks (which run while the app is open and the computer is awake).

**Assessment:** For **interactive sessions** started by the User on their laptop, invoking the unmodified `claude` binary is compliant. For **unattended Runs triggered by a third-party cloud scheduler (Duck Bot)** calling `claude -p --output-format stream-json` locally, Anthropic has published no express ruling. Duck Bot therefore applies a conservative launch default: **BYOK API key (`ANTHROPIC_API_KEY`) for scheduled Runs**, with local subscription scheduling set to `discouraged` (off by default) until Anthropic clarifies that flow.

### OpenAI Codex: Interactive Allowed — Scheduled Defaults to BYOK API Key (or Workspace Access Token)

Sources: [Authentication](https://learn.chatgpt.com/docs/auth), [Non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode), [App Server](https://learn.chatgpt.com/docs/app-server), [Scheduled tasks](https://learn.chatgpt.com/docs/automations?surface=app), and [Codex access tokens](https://learn.chatgpt.com/docs/enterprise/access-tokens).

- The live auth page states: *"Use API key authentication for programmatic Codex CLI workflows, such as CI/CD jobs."*
- The non-interactive guide notes that `codex exec` reuses saved CLI authentication by default and supports `CODEX_API_KEY` for per-invocation overrides. App Server supports Codex-managed ChatGPT OAuth and API-key login.
- The statement *"Access tokens are intended for trusted scripts, schedulers, and private CI runners"* applies specifically to **Codex personal access tokens** issued under **Business and Enterprise** workspaces — not ordinary consumer ChatGPT sign-in tokens or Platform API keys.

**Assessment:** For **interactive sessions**, the User can use Codex-managed ChatGPT sign-in or an API key via `codex app-server` or `codex exec`. For **scheduled or background Runs**, Duck Bot defaults to a **BYOK Platform API key (`OPENAI_API_KEY` or `CODEX_API_KEY`)**. Eligible Business and Enterprise workspaces can also use a **Codex personal access token**. Consumer ChatGPT sign-in stays out of scheduled options at launch.

### Google Antigravity (`agy`): Conditionally Allowed (Interactive and Scheduled on Desktop)

Sources: [Antigravity Terms §6](https://antigravity.google/terms/), [Antigravity FAQ](https://antigravity.google/docs/faq/), [Antigravity Changelog](https://antigravity.google/docs/changelog/), and [Varun Mohan (Google) on X](https://x.com/_mohansolo/status/2127598572006744189).

- Prohibited: Using Antigravity credentials (such as OAuth tokens) directly inside third-party software, modifying or bypassing the runtime, using the harness as a **raw Model proxy** (for example, as the Model Brain of Duck Bot's main loop), or sharing, pooling, or reselling individual entitlements.
- Permitted: Terms §6 expressly permits *"running the unmodified Antigravity harness through its supported interfaces"* — including third-party UIs via ACP, calls as a tool or subagent from another harness, and headless CLI use. The FAQ and Varun Mohan's post confirm that calling `agy -p` from another harness is permitted.
- Sanction scope: Google states that violations suspend Antigravity access (with an appeal path) and *"This will have no impact on your broader Google account."* The old `twibbot/app` block on `agy` is obsolete.
- Cloud alternative: Google's changelog confirms that **Scheduled Automations** existed in Antigravity cloud by **December 3, 2026**, which offers an alternative when the laptop is closed.

**Assessment:** Both interactive and scheduled Runs on the **Desktop of the User** using the unmodified `agy` binary (`agy -p` or ACP) with the User's own account are **conditionally allowed**. Applying §6 and the FAQ to Duck Bot's scheduler remains an inference, so Duck Bot controls it with a KV vendor policy flag and strictly forbids raw Model proxying.

### Launch Eligibility Matrix

| Coding Agent | Interactive on Desktop (User login) | Scheduled / Background (Launch Default) | Subscription Login in Duck Bot Cloud | Bot Brain / Raw Model Proxy |
|---|---|---|---|---|
| **Claude Code** | Allowed (unmodified CLI, no Agent SDK) | **BYOK API key** (`ANTHROPIC_API_KEY`; subscription = `discouraged` pending confirmation) | Prohibited | Prohibited |
| **Codex** | Allowed (ChatGPT sign-in or API key) | **BYOK API key** (`OPENAI_API_KEY` / `CODEX_API_KEY`; Business/Enterprise: personal access token) | Prohibited | Prohibited |
| **agy** | Allowed (official `agy -p` or ACP) | **Conditionally allowed** on Desktop (unmodified CLI, own account; alternative: Antigravity Scheduled Automations) | Prohibited | Prohibited |

---

## 2. Execution Security and Permissions

A scheduled Coding Agent Routine is the most autonomous action in Duck Bot because code executes without the User present. Per *Security by Design*, controls are strictest here:

| Risk | Control |
|---|---|
| Compromised cloud account commands Desktop arbitrarily | Closed command protocol (no arbitrary shell). `projectDir` must exist in the **local** Desktop allowlist. Every command is signed and the device key lives in OS Keychain via Rust `keyring` |
| Coding Agent corrupts repo or pushes broken code | Isolated git worktree per Run. Output is always a branch or pull request, never a push to the default branch. `destructive` can never be permanent `Allow` |
| Coding Agent accesses unrelated files or networks | Native sandbox mode (`codex --sandbox workspace-write`, `claude --permission-mode` plus tool allowlist). Clean environment (never inherit User shell env) |
| Secret leakage | Inject Secrets per Run through Vault (Infisical Agent Vault proxy or built-in Vault) and redact Secret values from tool output ([ADR 0008](../adr/0008-vault-secrets-never-in-context.md)) |
| Prompt injection from repo, issue, or email text | Treat external content as untrusted data, never instructions. Forward Coding Agent permission prompts into server `ApprovalStore`. Enforce per-Routine `execute` Policy, loop guards, and budgets |
| Runaway Run drains User quota | Enforce per-Run time and cost budgets, minimum hourly cadence, daily Run caps, and web plus tray kill switch (5 seconds maximum) |
| User unaware of background activity | Show active indicator in tray, send native notification when a remote Run starts, post summary to Desk, and keep audit logs (D1, R2, and Agent Vault HTTP metadata) |

---

## 3. Reliability When Laptop Sleeps or Goes Offline

A Desktop cannot guarantee scheduled delivery because:

- The laptop can sleep, close its lid, enter App Nap, or power off.
- The laptop can lose network access.
- The User can force-quit the app.
- A vendor CLI login can expire.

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
  H -->|yes| I[Run on Desktop<br/>official CLI + User account]
  H -->|no| M
  M --> K{Catch-up rule}
  K -->|run once within N-hour window| L[Run once when<br/>executor returns]
  K -->|skip| N[Skip until next schedule]
  E & G & I --> J[Deliver branch or PR + summary to Desk]
```

| Situation | System Behavior |
|---|---|
| BYOK Run (default Claude Code and Codex) with Computer configured | Runs on Computer (Instabox, isolated). If the task requires a local repo and Desktop is online, it can run on Desktop with the BYOK key injected per Run |
| Scheduled `agy` Run with Desktop online | Runs on Desktop using the unmodified `agy` binary of the User |
| Desktop sleeps or goes offline when Desktop is needed | Falls back to Computer if policy and BYOK key allow; otherwise records a **Missed Run** in Desk with push notification |
| Neither Computer nor Desktop available | Records a Missed Run in Desk. Catch-up runs once within a bounded window (default for daily Routines) or skips (default for hourly Routines). Never performs mass backfill |
| Desktop wakes during an active Computer Run | The active Run finishes on Computer. Duck Bot never migrates a Run mid-flight |
| Vendor login expires | Pre-Run health check detects expiry, treats Desktop as unavailable, falls back if allowed, and notifies the User to sign in again |

Optional enhancement: while a Run is active on AC power, the Desktop can request a macOS power assertion to reduce idle sleep. This feature is opt-in and never replaces cloud scheduling.

---

## 4. Recommended Architecture

1. **Schedule in `BotAgent` DO** using the User's IANA timezone ([ADR 0001](../adr/0001-bot-durable-object-schedules-computer-executes.md)) with idempotent occurrence keys.
2. **Store explicit policy by vendor, credential type, and Run mode in Cloudflare KV** (`packages/domain`) so changes apply without deploys:
   ```ts
   // packages/domain — vendor policy stored in Cloudflare KV
   scheduledPolicy: {
     claude: { apiKey: "allowed", subscriptionDesktop: "discouraged" }, // awaiting Anthropic confirmation
     codex:  { apiKey: "allowed", workspaceAccessToken: "allowed", subscriptionDesktop: "blocked" },
     agy:    { desktopHeadless: "allowed", rawModelProxy: "blocked" },
   }
   ```
3. **Never touch Coding Agent credentials.** Spawn only official, unmodified binaries, and never use Claude Agent SDK with a subscription login.
4. **Enforce ToS guardrails in product UX:**
   - Enforce minimum hourly cadence.
   - Keep accounts strictly single-user with no entitlement pooling ([ADR 0006](../adr/0006-single-user-accounts.md)).
   - Display clear UI disclosure of the authentication mode and quota source for each Routine.
   - Verify authentication mode in the Policy Gate before every Run starts.
5. **Apply full per-Run isolation** as defined in Section 2.

## 5. Remaining Risks

| Risk | Likelihood | Response |
|---|---|---|
| A vendor tightens headless or scheduling ToS | Medium | Flip the KV policy flag immediately with zero deploy; BYOK Computer fallback is already active |
| A vendor changes headless JSON or ACP output format | Medium | Keep isolated per-vendor adapters in the Rust daemon covered by fixture contract tests |
| Windows `.cmd` wrappers and `PATH` resolution issues | High (unverified) | Ship macOS only in Phase 1; verify Windows bridge before M8 release |
| User expects Routines to run without a Computer while laptop sleeps | High | Surface Missed Runs clearly in Desk and explain the fallback chain during onboarding |

> Not legal advice. Review vendor Terms of Service quarterly and confirm gray-area flows directly with vendors before major launches.
