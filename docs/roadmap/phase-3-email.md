# Phase 3 proposal: Email for Bots

[Email flowchart in Figma](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-936956) · Code and vendor check 25 December 2026

**Status:** The owner approved the layout on 25 December 2026. It is in the Figma library section [`Email`](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2449-92283) and in lanes 17.01 to 17.03 and 17.05. Lanes 17.04 and 17.06 show an incoming email. Case 17.01 shows the problems. The milestone is still a proposal. No Development Plan board exists yet. M47-2 adds Resend for outgoing email.

**Goal:** The User connects one email service, and all Bots can send and receive email.

[ADR 0016](../adr/0016-email-for-bots-byok.md) has the decision and the vendor limits. [harness.md](../architecture/harness.md) has the rules of the page. This document has the work.

## M47-2

Open Settings → Email. Use a subdomain such as `mail.example.com`.
Use a Resend key with Full access. UserHub encrypts the key in the built-in Vault.
Duck Bot reads an existing domain or creates a domain for sending.
Add each record at your DNS provider. Copy the value with the button on its row.
UserHub checks the records after 30 seconds. The interval increases for up to 12 checks.
You can close Settings. Select `Check again` for a manual check.

Each address uses the unique Bot slug. A rename keeps the slug.
A Bot Copy uses its own slug and the domain of its User.
A deleted Bot has no address. The Approval shows the sender.
Disconnect removes the local key and stops sending. It keeps the domain in Resend.
A User keeps the operator address until the first verification of the own domain, and until M47-8 without a connection.
`Stop` before the first verification removes the setup and keeps the operator address.
## M47-3

Apply D1 migration `0031_email_webhook` before the Worker update.
Set `PUBLIC_URL` to the public HTTPS origin of the Worker.
Open Settings → Email to enable receiving on an existing connection.
Duck Bot uses the saved key and creates one webhook for `email.received`.
UserHub encrypts the signing Secret. Disconnect removes this webhook and keeps the domain.

Use a separate subdomain if the domain has an inbox. Keep the MX records of that inbox.
Add the MX record under `Receive` at your DNS provider.
`Sends email` means the sending records are ready.
If Resend refuses the webhook, sending continues. The [Free plan](https://resend.com/pricing) has one webhook.
`Sends and receives` means the receiving record and webhook are also ready.

The webhook address identifies the connection. Duck Bot verifies the signature before it reads the event.
Duck Bot reads the email with the key of the User.
Only the [Resend authentication result](https://resend.com/docs/api-reference/emails/retrieve-received-email) can prove the sender.
Resend supplies no domain for the SPF or DKIM result. Duck Bot requires a DMARC pass.
A sender without a DMARC record cannot start a Run through Resend.
Duck Bot ignores automatic replies. Each Bot accepts the same Message-ID only once.
The operator address stays active until M47-8.

## Behavior before M47-2

| Area | Today |
|---|---|
| Domain | One operator domain in `EMAIL_DOMAIN`. If it is empty, email is off. |
| Address | `<bot>.<handle>@<domain>`. The User cannot change it. |
| Service | Cloudflare from the operator, or Resend with the key of the User. The operator selects it. |
| Senders | The account email and up to 20 more addresses. The server checks SPF, DKIM, and DMARC. |
| Settings | A section in `Account` with the addresses and the allowed senders. |

## Decisions

The owner made these decisions on 25 December 2026.

- `Email` is a tab in the `Bots` group of Settings. It replaces the row `Email for Bots` in `Account`.
- One service sends and receives.
- Duck Bot gives no addresses. A Bot has no email until the User connects a service.
- Cloudflare Email is first and has the tag `Recommended`. Resend is second.
- OD-19.1: The release of M47 turns off all addresses on the operator domain. Duck Bot is not public yet, so it shows no notice and sends no email about this change.

No open decision is left in this document.

---

## M47: Email with the account of the User

**Result for the User:** The User connects Cloudflare or Resend. Each Bot then has an address on the domain of the User.

**Depends on:** The new Settings layout from [M23](./phase-3-ui.md).

### Check first

Do these checks with a test account before the other work. If one fails, change the design of `Setting up`.

- [ ] One Cloudflare API token can add the email records, install an Email Worker, and add a routing rule for each Bot on a subdomain.
- [ ] The Email Worker can send a full message to Duck Bot with a signature.
- [ ] Duck Bot can remove only its own records, rules, and Worker.

If Duck Bot cannot set up Cloudflare on its own, show the same steps as a list with a link for each step.

### Scope

| Area | Work |
|---|---|
| Connect Cloudflare | Account ID and API token, then a domain, then four steps: send records, Email Worker, receive records, and Bot addresses |
| Connect Resend | A key with `Full access`, then the records. The User adds them at the DNS provider. Duck Bot checks them again |
| Domain | Offer a subdomain first. Before a change, read the MX records. If another inbox uses the domain, do not replace it |
| Set-up | Run it on the server. The User can close the page. `Try again` starts at the step that failed. `Stop` removes what Duck Bot added |
| Addresses | `<bot>@<domain>`. The User can change the part before `@`. Copy it with one click |
| Switches | `Receive email` and `Send email` for each Bot |
| Senders | Move the current list to this tab. An unknown sender never starts work |
| Test | Send one email to the account email and wait for the reply |
| Limits | Show `left today` only for the free plan of Resend, because the vendor reports that number. For Cloudflare, show a notice after the vendor rejects an email |
| Waiting email | Keep a reply that the vendor rejected because of a limit. Send it after the reset and only once |
| Old addresses | In the release, stop the addresses on the operator domain. Remove the code and the settings for them. Do not show a notice |
| Disconnect | Stop the addresses and remove the records of Duck Bot. Old email stays in the chats |

### Rules

| Subject | Rule |
|---|---|
| Send | `send_email` always asks for Approval. A switch does not change this |
| Received text | Treat it as untrusted text. It cannot change the Policy |
| Checks | Refuse a webhook or a Worker request without a valid signature. Keep the SPF, DKIM, and DMARC checks |
| Keys | Save the token and the key in Vault. Never show them again |
| Attachments | Read a Resend attachment immediately. Its link works for one hour |

**Not in scope:** Two services at the same time, newsletters, a full mailbox, and the import of old email.

### Acceptance

- [ ] A new account shows no Bot address and sends no email.
- [ ] After the release, an email to an old address starts zero Runs and comes back to the sender.
- [ ] With Cloudflare and with Resend, a Bot receives an email from an allowed sender and answers after an Approval.
- [ ] An unknown sender, a false signature, and a failed DMARC check each start zero Runs.
- [ ] A domain with Google Workspace keeps its MX records.
- [ ] A Resend key with `Sending access` shows the reason and is not saved.
- [ ] A Cloudflare token without DNS access shows the reason and changes nothing.
- [ ] After a failed step, `Try again` adds no record two times.
- [ ] `Disconnect` leaves each record that Duck Bot did not add.
- [ ] After a limit, each waiting reply goes out one time.
- [ ] No log contains the text of an email, a token, or a key.

## Evidence limits

- We read the vendor documents. We did not create a domain, a token, or a Worker.
- The Cloudflare set-up in the screens is a design. No test shows yet that one token can do all steps.
- Cloudflare does not publish the daily limit for a new account.
