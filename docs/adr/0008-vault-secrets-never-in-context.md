# ADR 0008: Vault — Secrets Never Enter Model Context; Built-In and Infisical Backends

A Bot sees only Secret names and references. Secret values never enter chat history, prompts, or logs. The harness always redacts Secret values from tool output before returning results to the Bot.

Vault sits behind one adapter interface with two backends:

1. **Built-in Vault (default for BYOK Keys):** Duck Bot encrypts User Secrets inside `UserHub` Durable Object SQLite. Only the master encryption key lives in **Cloudflare Secrets Store** (open beta, 100 production secrets per account).
2. **User-owned Infisical (BYOK):** Verified in a live Instabox and `workerd` spike on December 6, 2026 using a two-path architecture:
   - **Worker to Infisical REST v4 (Universal Auth):** Resolves Secrets per action (19–25 ms in `workerd`; key rotation takes effect in about 10 seconds).
   - **Computer or Desktop to Infisical Agent Vault proxy (hosted Infisical product, not the unmaintained standalone OSS repo):** The Bot or Coding Agent holds only a short-lived, revocable session token tagged with `botId` and `runId` (revocation takes effect in about 2.1 seconds). The proxy injects credentials into HTTP headers and blocks disallowed hosts, methods, or paths (`403 policy_blocked`).

Duck Bot selects Infisical over 1Password because Infisical is open source, supports self-hosting and BYOK, and provides machine APIs plus the Agent Vault proxy. Composio continues to manage App OAuth tokens. On Instabox, **Org Secrets** (proxy placeholder injection) can serve as a complementary machine-level layer.

## Consequences

- **Keep Agent Vault HTTP and MCP session logs enabled:** HTTP logs record metadata only (`method`, `host`, `path`, `status`, `outcome`) and never store request or response bodies or headers. Infisical encrypts logs at the proxy and keeps them for 30 days. This provides a second audit layer alongside Duck Bot Run logs (D1 and R2). External log export supports AWS S3 on Enterprise plans only (R2 is not supported).
- **Never route Database or SSH services through Agent Vault:** Those service types record full SQL statements and SSH commands.
- **Enforce output redaction inside Duck Bot:** Agent Vault does not redact credentials echoed back in HTTP responses. Duck Bot must redact tool outputs in the harness and restrict proxy path prefixes tightly.
- **Shorten TTLs and plan for quotas:** Shorten the default 30-day Machine Identity access token TTL. In Infisical pricing, the 5-identity free cap belongs to Secrets Management Free, while Agent Vault Pro (preview) includes 5,000 credential-brokered requests per month free and charges approximately US$1 per 10,000 additional requests. Keep the Vault adapter interface clean so a fallback gateway remains possible.
- **HTTPS MITM requirement:** The Agent Vault proxy performs HTTPS MITM. The Computer or Desktop must trust its CA certificate, and clients with strict certificate pinning can fail through the proxy.
