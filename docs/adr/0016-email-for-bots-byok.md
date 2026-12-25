# ADR 0016: Bots Use the Email Service of the User, Cloudflare First

- **Status:** Accepted
- **Date:** 2026-12-25

Duck Bot gives no email address to a Bot. A Bot has email only after the User connects an email service with their own account and domain.

Cloudflare Email is the first choice in the UI. Resend is the second choice.

This decision ends the Email exception in [ADR 0007](./0007-byok-everything.md). Email for Bots now follows the same BYOK rule as the other services.

| Option | Decision | Reason |
|---|---|---|
| **Cloudflare Email first, Resend second** | Adopt | Received email has no limit at Cloudflare. Resend works for a domain at a different DNS provider |
| **A Duck Bot domain for all Users** | Reject | All Users share one sender reputation and one daily limit. The operator pays for it |
| **Two services at the same time, one to send and one to receive** | Reject | The User must set up and repair two connections |

## Evidence (checked on 2026-12-25)

We read the vendor documents. We did not connect a real account.

| Subject | Cloudflare Email | Resend |
|---|---|---|
| Domain | The domain must use Cloudflare DNS | Any domain that the User can verify |
| Send | The free plan sends only to addresses that the User verified. The Workers Paid plan sends to any address. A new account has a daily limit | The free plan has 100 emails each day and 3,000 each month |
| Receive | No limit. A message can have 25 MiB | Counts toward the same limit |
| Access | An API token with the necessary permissions | A key with `Full access`. A `Sending access` key cannot read received email |
| Bot addresses | One routing rule for each address on a subdomain. The limit is 200 rules for each domain | All addresses of the domain arrive at one webhook |

Sources: [Cloudflare Email Service](https://developers.cloudflare.com/email-service/), [Cloudflare Email Routing](https://developers.cloudflare.com/email-routing/), and [Resend](https://resend.com/docs).

## Current State

The code does not follow this decision yet.

- `EMAIL_DOMAIN` and `EMAIL_PROVIDER` are operator settings (`packages/harness/src/surfaces/email/config.ts`).
- An address is `<bot>.<handle>@<domain>` on the operator domain (`packages/domain/src/email.ts`).
- Resend uses the key of the User, but still the operator domain.

[M47](../roadmap/phase-3-email.md) contains the work.

## Consequences

- A new account has no Bot email. The other functions do not need it.
- Save the Cloudflare token and the Resend key in Vault. [ADR 0008](./0008-vault-secrets-never-in-context.md) applies.
- Prefer a subdomain, for example `mail.acme.com`. Then the inbox of the User on the main domain does not change.
- To receive email, Cloudflare needs an Email Worker in the account of the User.
- Email from Duck Bot to the User is separate. A password reset link and a deletion notice still need a sender of the operator ([M41 and M42](../roadmap/phase-3-account.md)). Bots cannot use this sender.
