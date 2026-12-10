# ADR 0007: BYOK for All Third-Party Services Except Email

- **Status:** Accepted
- **Date:** 2026-12-06

Every third-party service in Duck Bot — Model vendors, Composio, Instabox, and Infisical — uses a BYOK Key or account owned by the User. Duck Bot does not pay third-party usage fees on behalf of Users.

This differs from `twibbot/app`, which used an operator-owned Composio key with monthly caps. Duck Bot accepts higher onboarding friction to keep variable operator cost near zero and to make quota ownership clear for each User.

Email in Phase 2 is the only exception. Receiving email requires an operator-owned domain. Default inbound email uses Cloudflare Email Routing. Default outbound email uses Cloudflare Email Service with strict daily caps. Users who want a custom domain can configure BYOK Resend.

## Consequences

- Without a Model BYOK Key, a Bot cannot run. Duck Bot provides no free fallback Model, and a Coding Agent is never a Bot Brain ([ADR 0010](./0010-coding-agent-is-tool-never-brain.md)). First-run onboarding must guide the User in chat to save a Model BYOK Key.
- Managed Model credits wait until Phase 3+ when Duck Bot introduces a billing model.
