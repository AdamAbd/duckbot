# ADR 0013: BYO Cloudflare Self-Hosting and Stateless Push Relay

- **Status:** Accepted
- **Date:** 2026-12-17
- **Revised:** 2026-12-22. The revision corrects facts about the current code. No implementation exists.

Users can host Duck Bot in their own Cloudflare account. They keep the official Duck Bot mobile and Desktop apps.

## Decision

### 1. Self-hosting in a User-owned Cloudflare account

A User installs Duck Bot in their own Cloudflare account with `cf deploy`. A one-click flow is a second path.
The [Phase 3 plan](../roadmap/phase-3.md) defines milestones M9 to M12 and keeps the web installer choice open.

- Keep `cloudflare.config.ts` free of account-specific resource IDs. The first `cf deploy` creates D1, KV, R2 and the Durable Objects.
- Keep `BETTER_AUTH_SECRET`, `VAULT_MASTER_KEY` and the Web Push keys as Worker secrets. The `cf` setup pages do not request Secrets Store IDs.
- Make the `VECTORIZE` binding optional. Without it, Memory uses the SQLite index in `BotAgent`.
- Make the Firebase Cloud Messaging (FCM) bindings optional. A self-hosted Worker cannot use the operator Google project.
- Replace the fixed server addresses in `apps/mobile` and `apps/desktop`. The User selects a server at runtime or scans a QR code.

### 2. Stateless Push Relay for the official apps

Duck Bot operates one small Cloudflare Worker, `push.duckbot.app`, as the Push Relay for the official Android and iOS apps.

- Only the Push Relay holds access to FCM (`duck-bot-a2a70`) and the Apple `.p8` signing key.
- A self-hosted Worker sends only these fields: `kind`, `bot`, `approvalId`, `deskItemId` and `url`.
- The `bot` field must contain the Bot ID. The current code sends the Bot slug, which can show the Bot name.
- Chat text, Memory and Secret values never enter the Push Relay.
- The official app gets a signed relay registration token when it connects to a self-hosted server. The token is valid for one device token.
- The self-hosted server presents that token on each push request.
- The Push Relay limits the request rate of each device and each installation. It stores no User data and no message content.
- The Push Relay code is open source. An operator can inspect it or run a relay for custom app builds.

### 3. Push without the operator relay

A User can disable the Push Relay for an installation and use one of these paths:

- **Web Push:** Each self-hosted Worker holds its own Voluntary Application Server Identification (VAPID) key pair. This path needs no relay.
- **Android UnifiedPush:** The Android app supports UnifiedPush distributors, such as `ntfy` or NextPush, as an optional replacement for FCM.
- **Messaging Surface alerts:** The User can route `Needs you` alerts through a User-owned Telegram bot token in M27.
- **Custom mobile builds:** The User compiles `apps/mobile` with their own `google-services.json`, Apple Team ID and direct push configuration.

## Context

Duck Bot runs on one operator Cloudflare account in Phase 1 and Phase 2.
The code on `main` at commit `9a850a7` has these limits:

- The mobile and Desktop apps contain one fixed production address. A build variable can replace it.
- The Desktop also accepts `DUCKBOT_API_URL` at launch. Its content security policy still permits only the fixed remote address.
- Android push uses FCM. The production server sends only to one Firebase project, `duck-bot-a2a70`.
- The production Worker signs in to FCM through Google Workload Identity Federation. Google trusts one Cloudflare Worker ID only.
- The production configuration always declares the FCM and Vectorize bindings.
- Web Push uses VAPID keys from Worker secrets.

Two constraints prevent direct push from a self-hosted server to the official mobile app:

1. FCM and the Apple Push Notification service (APNs) bind each device token to the app publisher keys.
2. Shared publisher keys create a security risk. One leaked key permits spam to all official app Users.

## Consequences

- Bot state, Memory and Vault Secrets stay in the Cloudflare account of the User.
- Model vendors, Composio, Instabox and Infisical still receive data for the functions that the User enables.
- The Push Relay receives the ID fields and the device token of each push request.
- The User needs no Firebase or Apple Developer account for push in the official apps.
- The official app cannot receive mobile push from a self-hosted server until M25 supplies the Push Relay.
- The operator relay cost stays near zero. The Push Relay handles only short `Needs you` alerts.
- A release without Cloudflare stays outside Phase 3. M12 only tests a second provider in preview.
- A release on a second provider needs a future runtime adapter ADR.
