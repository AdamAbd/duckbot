# ADR 0008: Vault — Secrets Never Enter Model Context; Built-In and Infisical Backends

- **Status:** Accepted
- **Date:** 2026-12-06
- **Updated:** 2026-12-23 (OAuth tokens of direct MCP connections)

A Bot sees only Secret names and references. Secret values never enter chat messages, prompts, Memory, or logs. The harness always redacts Secret values from tool output before returning results to the Bot.

Vault sits behind one adapter interface with two backends:

1. **Built-in Vault (default for BYOK Keys):** Duck Bot encrypts User Secrets inside `UserHub` Durable Object SQLite. Only the master encryption key lives in **Cloudflare Secrets Store** (open beta, 100 production secrets per account).
2. **User-owned Infisical (BYOK):** Verified in a live Instabox and `workerd` spike on December 6, 2026 using a two-path architecture:
   - **Worker to Infisical REST v4 (Universal Auth):** Resolves Secrets per action (19–25 ms in `workerd`; key rotation takes about 10 seconds).
   - **Computer or Desktop to Infisical Agent Vault proxy:** Use the hosted Infisical product, not the unmaintained standalone OSS repo. The Bot or Coding Agent holds only a short-lived, revocable session token tagged with `botId` and `runId`. Revocation takes about 2.1 seconds. The proxy injects Secrets into HTTP headers and blocks disallowed hosts, methods, or paths (`403 policy_blocked`).

Duck Bot selects Infisical over 1Password because Infisical is open source, supports self-hosting and BYOK, and provides machine APIs plus Agent Vault. Composio continues to manage the OAuth tokens of its own connections. Duck Bot encrypts the OAuth tokens of direct MCP connections in `UserHub` ([ADR 0015](./0015-direct-mcp-first.md), planned for M34). On Instabox, **Org Secrets** (proxy placeholder injection) serve as a complementary machine-level layer.

## Consequences

- **Keep Agent Vault HTTP and MCP session logs enabled:** HTTP logs record metadata only (`method`, `host`, `path`, `status`, `outcome`). They never store request or response bodies or headers. Infisical encrypts logs at the proxy and keeps them for 30 days. External log export supports AWS S3 on Enterprise plans only (R2 is not supported). Self-hosted Infisical requires an Enterprise license to enable Agent Vault session logs.
- **Never route Database or SSH services through Agent Vault:** Those service types record full SQL statements and SSH commands.
- **Enforce output redaction inside Duck Bot:** Agent Vault does not redact Secrets echoed back in HTTP responses. Duck Bot must redact tool outputs in the harness and restrict proxy path prefixes tightly.
- **Shorten TTLs and plan for quotas:** Shorten the default 30-day Machine Identity access token TTL. Agent Vault has no Free plan. Agent Vault Pro includes the first 5,000 requests each month at no cost and charges US$1 per 10,000 additional requests. Keep the Vault adapter interface clean so a fallback gateway remains possible.
- **HTTPS MITM requirement:** Agent Vault performs HTTPS MITM. The Computer or Desktop must trust its CA certificate, and clients with strict certificate pinning can fail through the proxy.
- **First-run `request_secret` cards:** M1 builds the masked `request_secret` card for the Model BYOK Key on `A3` only. In the flowchart, the "Connect email & calendar" Suggestion Chip on `A4` appears from M2 (hidden in M1). It opens an inline masked `request_secret` card (`A5`) for the Composio BYOK Key. After the key is saved, `A6` asks the User to sign in to Google. It does not route to Settings. The value goes directly to Vault and never enters chat messages. Settings `Apps` manages Apps later.
