# ADR 0007: BYOK for All Third-Party Services Except Email

Every third-party service in Duck Bot — Model providers, Composio, Instabox, and Infisical — uses a BYOK Key or account owned by the User. Duck Bot does not pay third-party usage fees on behalf of Users.

This differs from `twibbot/app`, which used an operator-owned Composio key with monthly caps. Duck Bot accepts higher onboarding friction to keep variable operator cost near zero and to make quota ownership clear for each User.

Email in Phase 2 is the only exception. Receiving email requires an operator-owned domain. Default inbound email uses Cloudflare Email Routing and default outbound email uses Cloudflare Email Service with strict daily caps. Users who want a custom domain can configure BYOK Resend.

## Consequences

- Without a Model BYOK Key, a Bot cannot run. Duck Bot provides no free fallback Model. Onboarding must guide the User step by step to add keys.
- Managed Model credits wait until Phase 3+ when Duck Bot introduces a billing model.
