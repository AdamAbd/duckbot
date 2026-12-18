# ADR 0013: BYO Cloudflare Self-Hosting and Stateless Push Relay

- **Status:** Accepted
- **Date:** 2026-12-17

Users can self-host Duck Bot in their own Cloudflare account while using the official Duck Bot mobile and Desktop apps.

## Context

In Phase 1 and Phase 2, Duck Bot runs on one operator Cloudflare account. The mobile app (`apps/mobile`) bakes `EXPO_PUBLIC_API_URL` at build time and registers raw FCM tokens tied to one Firebase project (`duck-bot-a2a70`). The production Worker authenticates to FCM through Google Workload Identity Federation (`FCM_OIDC`) bound to one Cloudflare Worker ID.

Two constraints block self-hosted servers from sending mobile push notifications directly to the official mobile app:

1. Google FCM and Apple APNs bind every device token to the app publisher credentials. A self-hosted server cannot send directly to official app tokens without holding the publisher credentials.
2. Sharing publisher FCM or APNs credentials with self-hosted servers creates a security risk. One leaked credential allows spam to all official app Users.

## Decision

### 1. BYO Cloudflare Account Self-Hosting

Phase 3 targets self-hosting in a User-owned Cloudflare account through `cf deploy` and a one-click Deploy to Cloudflare flow.

- Keep `cloudflare.config.ts` free of account-specific resource IDs so `cf deploy` provisions D1, KV, R2, and Durable Objects automatically on the first build.
- Keep secrets (`BETTER_AUTH_SECRET`, `VAULT_MASTER_KEY`, and VAPID keys) as Worker secrets instead of Secrets Store prompts, because `cf` setup pages do not prompt for account-specific Secrets Store IDs.
- Make `VECTORIZE` optional on first deploy so a self-hosted instance falls back to the `BotAgent` DO SQLite index until the User creates a Vectorize index.
- Replace hardcoded build-time server URLs in `apps/mobile` and `apps/desktop` with runtime server URL selection and QR Pairing.

### 2. Stateless Push Relay Worker (Default for Official Apps)

Duck Bot operates one small, stateless Cloudflare Worker (`push.duckbot.app`) as a Push Relay for official Android and iOS apps.

- Only the Push Relay Worker holds Google WIF access to FCM (`duck-bot-a2a70`) and the Apple APNs `.p8` signing key.
- A self-hosted Duck Bot Worker sends only fixed-field, ID-only payloads (`kind`, `bot`, `approvalId`, `deskItemId`, `url`) to the Push Relay. Chat text, Memory, and Secret values never enter the Push Relay.
- When the official mobile app pairs with a self-hosted server, the app obtains a signed relay registration token scoped to that device token. The self-hosted server presents that token on each push request.
- The Push Relay enforces per-device and per-instance rate limits and stores zero User data or message content.
- The Push Relay Worker code is open source so operators can inspect it or run their own relay for custom app builds.

### 3. Optional Zero-Relay and BYO Push Paths

Users who do not want any operator Push Relay can disable it per instance and use one of these paths:

- **Web Push (VAPID):** Every self-hosted Worker generates and holds its own VAPID key pair. No relay is needed.
- **Android UnifiedPush:** The Android app supports UnifiedPush distributors (such as `ntfy` or NextPush) as an opt-in replacement for FCM.
- **Messaging Surface alerts:** Users can route `Needs you` alerts through a User-owned Telegram bot token in M11.
- **Custom mobile builds:** Users can compile `apps/mobile` with their own `google-services.json`, Apple Team ID, and direct FCM or APNs configuration.

## Consequences

- Self-hosted Users keep 100% of their Bot state, Memory, Vault Secrets, and traffic inside their own Cloudflare account.
- Push delivery to the official iOS and Android apps works out of the box with zero Firebase or Apple Developer setup for the User.
- Operator relay cost stays near zero because the Push Relay is stateless and handles only short `Needs you` wakeups.
- Provider-agnostic self-hosting (Docker or VPS without Cloudflare) remains out of scope for Phase 3 and requires a future runtime adapter ADR.
