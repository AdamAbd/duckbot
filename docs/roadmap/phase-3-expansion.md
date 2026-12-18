# Phase 3 proposal — Model Effort, Surfaces, and Workspaces

[Development Plan board 11](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2326-276573) · Research date 18 December 2026

**Goal:** Users can self-host Duck Bot in their own Cloudflare account with Stateless Push Relay, control Model Effort accurately with native vendor adapters and a 4-layer Model catalog, reach Bots from iOS and messaging apps, collaborate in multi-user Workspaces, and fall back to an isolated Cloud Browser when no App or MCP exists.

## Phase 3 Track Map

Phase 3 spans four synchronized Figma `Development Plan` boards (`08`–`11`):

| Track | Figma Board | Milestones | Document |
|---|---|---|---|
| Cloud and Hosting | `08 · Phase 3 · Deploy on your cloud` | M9–M12 (BYO Cloudflare, Railway/VPS, OpenOrange/Promigence trials) | [phase-3.md](./phase-3.md) and [ADR 0013](../adr/0013-self-hosting-and-push-relay.md) |
| Remote Control | `09 · Phase 3 · View and control` | M13–M18 (Instabox screen/terminal, Desktop control, Wake Relay, Remote Login) | [phase-3-computers.md](./phase-3-computers.md) |
| UI Modernization | `10 · Phase 3 · Liquid Glass` | M19–M24 (Base UI trial, Liquid Glass rollout across Surfaces) | [phase-3-ui.md](./phase-3-ui.md) |
| Effort, Push, Surfaces, and Workspaces | `11 · Phase 3 · Model Effort, Surfaces, and Workspaces` | M25–M29 (Native Effort adapters, 4-layer Model catalog, Push Relay, iOS, Messaging, Workspaces, Cloud Browser) | This document and [ADR 0013](../adr/0013-self-hosting-and-push-relay.md) |

---

## BYOK Model Effort, Native Adapters, and Model Catalog

Duck Bot keeps its Cloudflare `Agent` Durable Object host and `@tanstack/ai` `chat()` loop ([ADR 0002](../adr/0002-agents-sdk-host-tanstack-ai-loop.md)). Duck Bot does **not** copy local coding-agent harnesses (`pi` or `fx`).

| Area | Work |
|---|---|
| Native Vendor Adapters | Use native `@tanstack/ai-openai`, `@tanstack/ai-anthropic`, `@tanstack/ai-gemini`, and `@tanstack/ai-openrouter` adapters in `packages/harness`. Keep `openaiCompatibleText` with explicit reasoning levels for custom OpenAI-compatible vendors, Workers AI, and Vercel AI Gateway. Stop routing Anthropic, Gemini, and OpenAI through the deprecated Cloudflare AI Gateway `/compat` endpoint |
| Model Capability Metadata | Borrow per-Model capability metadata (`supportsReasoning` and supported Effort levels) in `packages/domain`. Map Effort to real vendor fields (`reasoning.effort`, `output_config.effort` or `thinking.budget_tokens`, `thinkingConfig.thinkingLevel`, and gateway `reasoning`) |
| Safe Effort Controls | Hide or disable Effort in Settings `Models` and Bot Panel `Brain` when the selected Model does not support reasoning. Clamp out-of-range Effort levels and omit `temperature` on Anthropic adaptive-thinking Models |
| 4-Layer Model Catalog | Keep the Model list and capabilities current without app redeploys: (1) Live discovery via vendor `/models` and Desktop Coding Agent protocols (Codex App Server, Antigravity ACP); (2) Remote JSON registry (`models.dev/api.json` for BYOK metadata plus a GitHub-published Duck Bot JSON manifest for Coding Agents and overrides, cached in Cloudflare KV with `ETag` and optional `MODEL_CATALOG_URL` for self-hosting); (3) Bundled build-time snapshot in `packages/domain` for offline fallback; (4) Manual custom Model ID input in Settings for Day-0 support |

**Exit criteria:** Every supported BYOK vendor sends its native Effort field when reasoning is available, unsupported Models hide or clamp Effort cleanly, the 4-layer catalog updates without redeploys while working offline, and `vp check` and `vp test` pass with zero regressions.

---

## M9 and M25 — BYO Cloudflare Self-Hosting and Push Relay

Follows [ADR 0013](../adr/0013-self-hosting-and-push-relay.md) (Board `08` and Board `11`).

| Area | Work |
|---|---|
| BYO Cloudflare Deploy | Make `apps/web/cloudflare.config.ts` portable across Cloudflare accounts. Support `DUCKBOT_WORKER_NAME`, auto-provision D1, KV, R2, and Durable Objects through `cf deploy`, and keep `VECTORIZE` optional with DO SQLite fallback. Document a one-click Deploy to Cloudflare and `cf` CLI runbook |
| Runtime Server Selection | Replace build-time `EXPO_PUBLIC_API_URL` lock-in in `apps/mobile` and `apps/desktop` with a runtime server switcher and QR Pairing flow (`duckbot://pair?origin=...&code=...`). Support multiple saved servers per device |
| Stateless Push Relay | Deploy a dedicated open-source Cloudflare Worker (`push.duckbot.app`) that holds Google WIF (FCM) and Apple APNs `.p8` credentials. Accept only fixed-field ID-only `PushData` payloads (`kind`, `bot`, `approvalId`, `deskItemId`, `url`). Enforce signed device relay tokens and per-device rate limits |
| Zero-Relay / BYO Push | Keep per-instance Web Push (VAPID) self-contained. Add opt-in Android **UnifiedPush** (`ntfy` / NextPush) distributor support in `apps/mobile` and Settings `Account` -> `Notifications`. Keep direct FCM/APNs mode for custom mobile builds |
| Self-Host Health & Upgrades | Add `/api/health` diagnostics (D1 migrations, Vectorize status, Push mode, Email status) and safe schema migration checks |

**Exit criteria:** A User deploys Duck Bot to a fresh Cloudflare account, pairs the official Android app by QR code, and resolves a `Needs you` Approval through the Stateless Push Relay without creating a Firebase project. A second User runs with Push Relay disabled and receives alerts through Web Push or UnifiedPush.

---

## M26 — iOS and Ambient Surfaces

| Area | Work |
|---|---|
| iOS App (`apps/mobile`) | Build and sign the Expo iOS app (`app.duckbot.mobile`) using the shared `packages/features` and `packages/ui` native components. Verify Tiptap Expo DOM Composer, OpenUI Generative UI, SecureStore auth, and `duckbot://` OAuth callbacks on physical iOS devices |
| APNs Push & Inline Actions | Add APNs HTTP/2 delivery to the Stateless Push Relay Worker (`push.duckbot.app`) using an Apple `.p8` key. Map `APPROVAL_CATEGORY` (`Approve` and `Deny` buttons with `isAuthenticationRequired` and `isDestructive`) through `expo-notifications`. Keep server `ApprovalStore` as the single source of truth |
| App Store Readiness | Complete App Store privacy labels (zero third-party ad tracking, BYOK account disclosure, self-hosted server URL support) and TestFlight release pipeline |
| Ambient Surfaces | Add BYOK voice briefings (speech-to-text and text-to-speech with User-owned keys) and glanceable Apple Watch or CarPlay `Needs you` Approval cards |

**Exit criteria:** The official iOS app passes TestFlight and App Store review, receives APNs `Needs you` pushes from both hosted and self-hosted Workers, and resolves Approvals inline.

---

## M27 — Messaging Surfaces

| Area | Work |
|---|---|
| Telegram (First) | Connect User-owned BYOK Telegram bot tokens (`grammY` `webhookCallback` with `cloudflare-mod` and `secretToken` verification). Route inbound messages and inline Approval buttons directly to `BotAgent` DO. Store bot tokens in Vault |
| WhatsApp and iMessage | Add WhatsApp and iMessage adapters with explicit E2E and relay privacy disclosures before activation. Never index third-party contacts or external chats without explicit User consent |
| Surface Parity & Policy | Enforce the same Policy Gate, ApprovalStore checks, and Vault Secret redaction on every messaging Surface. Never print Secret values or `request_secret` inputs inside messaging threads; link back to Desk for Secret entry |

**Exit criteria:** A User chats with a Bot and resolves Approvals from Telegram using a BYOK bot token while Policy and Secret redaction hold identically to web and mobile.

---

## M28 — Multi-User and Workspaces

Extends [ADR 0006](../adr/0006-single-user-accounts.md) when Duck Bot moves beyond single-User accounts.

| Area | Work |
|---|---|
| Auth & Tenancy | Enable the Better Auth `organization` plugin (`organization`, `member`, `invitation`, `session.activeOrganizationId`). Define custom roles with `createAccessControl`: `owner`, `member`, and `viewer` |
| Data Ownership Migration | Migrate existing single-User accounts into a personal default Workspace with zero data loss. Scope shared Bots, Groups, Channels, Tasks, and Desk filters to `workspaceId` while keeping personal Bots private |
| Policy Ceilings | Add Workspace-level Policy ceilings set by `owner`. A `member` cannot loosen a Bot Policy beyond the Workspace ceiling. A `viewer` gets read-only access and cannot resolve Approvals |
| Zero Entitlement Pooling | Enforce strict per-human ownership for Coding Agent logins and personal BYOK Keys. A Workspace never shares or pools one human's Claude Code, Codex, or Antigravity subscription across multiple humans |

**Exit criteria:** Two humans collaborate with shared Bots in one Workspace Group and Channel under role-based Policy ceilings, with automated tests proving zero cross-human Coding Agent entitlement sharing.

---

## M29 — Cloud Browser Automation and Managed Credits

| Area | Work |
|---|---|
| Cloud Browser (Last Resort) | Add optional Cloudflare Browser Run (`bindings.browser()`) only when no Composio App or MCP tool covers a workflow. Enforce Action Class `execute` Policy checks before every browser session |
| Live Takeover | Use `Cloudflare.getLiveView` (`mode: "tab"`) and `Cloudflare.handoff` so the User can sign in or solve manual steps interactively. Pause screenshot capture and DOM logging during Live Takeover so zero Secret values enter chat, Memory, or logs |
| Teach-by-Demo Skills | Record approved browser workflows into commit-pinned Skills stored in R2 so repeat Runs execute deterministically with Policy checks |
| Managed Credits (Optional) | Introduce optional managed Model credits only after Duck Bot defines a paid billing model. Keep BYOK permanent and first-class for every User and self-hosted instance |

**Exit criteria:** A Bot completes a browser-only task through Cloud Browser with Live Takeover and zero leaked Secrets, and saves the flow as a reusable commit-pinned Skill.
