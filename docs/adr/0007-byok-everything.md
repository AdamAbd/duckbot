# ADR 0007: BYOK for All Third-Party Services Except Email

- **Status:** Accepted
- **Date:** 2026-12-06
- **Changed by:** [ADR 0016](./0016-email-for-bots-byok.md) on 2026-12-25. Email for Bots is not an exception after M47

Every third-party service in Duck Bot — Model vendors, Composio, Instabox, and Infisical — uses a BYOK Key or account owned by the User. Duck Bot does not pay third-party usage fees on behalf of Users.

This differs from `twibbot/app`, which used an operator-owned Composio key with monthly caps. Duck Bot accepts higher onboarding friction to keep variable operator cost near zero and to make quota ownership clear for each User.

Email in Phase 2 is the only exception. Receiving email requires an operator-owned domain. Default inbound email uses Cloudflare Email Routing. Default outbound email uses Cloudflare Email Service with strict daily caps. Users who want a custom domain can configure BYOK Resend.

## Consequences

- Onboarding requires a Model BYOK Key. A User can then select a Coding Agent for direct chat under [ADR 0012](./0012-interactive-agent-brain.md).
- The User owns the OAuth client when a direct MCP server needs one ([ADR 0015](./0015-direct-mcp-first.md)).
- Managed Model credits wait until Phase 3+ when Duck Bot introduces a billing model.
