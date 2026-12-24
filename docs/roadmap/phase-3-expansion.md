# Phase 3 proposal: Model Effort, Surfaces, and Workspaces

[Development Plan board 11](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2326-276573) · First research 18 December 2026 · Code and vendor check 22 December 2026

**Status:** Proposal. The owner did not approve these milestones.

**Goal:** Effort works on each Model that supports it. The User reaches each Bot from iOS and Telegram. Two humans can share work in one Workspace.

## Phase 3 Track Map

This table is the only copy of the map. Complete the Entry Gate before a Phase 3 release.

| Track | Figma board | Items | Document |
|---|---|---|---|
| Entry Gate | `13 · Phase 3 · Entry Gate` | EG-01 to EG-12 | [Audit](../analysis/phase-1-2-audit.md) |
| Cloud and Hosting | `08 · Phase 3 · Deploy on your cloud` | M9 to M12 | [phase-3.md](./phase-3.md) and [ADR 0013](../adr/0013-self-hosting-and-push-relay.md) |
| Remote Control | `09 · Phase 3 · View and control` | M13 to M18 | [phase-3-computers.md](./phase-3-computers.md) |
| User Interface | `10 · Phase 3 · Solid Layers` | M19 to M24 | [phase-3-ui.md](./phase-3-ui.md) |
| Effort and Expansion | `11 · Phase 3 · Model Effort, Surfaces, and Workspaces` | M25 to M29 and Effort work | This document |
| Observability | `12 · Phase 3 · Observability, Crashes, and Feature Flags` | M30 to M33 | [phase-3-observability.md](./phase-3-observability.md) |
| Apps | `14 · Phase 3 · Direct Apps and App Accounts` | M34 and M35 | [phase-3-apps.md](./phase-3-apps.md) and [ADR 0015](../adr/0015-direct-mcp-first.md) |
| Models | None yet | M36, M37, and M44 | [phase-3-models.md](./phase-3-models.md) |
| Command line, folders, and Coding Agents | None yet | M38 to M40 | [phase-3-cli.md](./phase-3-cli.md) |
| Account, devices, and User data | None yet | M41 and M42 | [phase-3-account.md](./phase-3-account.md) |
| Notifications | None yet | M43 | [phase-3-notifications.md](./phase-3-notifications.md) |

The owner rejected Liquid Glass on 22 December 2026. Solid Layers replaces it.

## Milestone summary

| Item | Result for the User | Depends on |
|---|---|---|
| Effort work | The selected Effort changes the vendor request. | None. It completes EG-11 |
| M25 | A self-hosted server sends alerts to the official Android app. | The installation work of M10, EG-06 |
| M26 | The User answers an Approval on an iPhone. | M25 |
| M27 | The User chats with a Bot and answers Approvals in Telegram. | EG-01, EG-02, EG-06 |
| M28 | Two humans share Bots, Groups, and Channels. | EG-01, EG-02, EG-05, EG-07, and a new ADR |
| M29 | A Bot completes a task that has no App and no MCP tool. | EG-01, EG-02, EG-06 |

## Open decisions

The owner must select one option for each decision.

| ID | Open decision | Options | Needed before |
|---|---|---|---|
| OD-11.1 | Which milestone holds the Effort work? | A: Entry Gate, through EG-11. B: M25. C: a new milestone number | Effort work starts |
| OD-11.2 | Does Duck Bot support WhatsApp? | A: permitted countries only. B: remove it from Phase 3 | WhatsApp work starts |
| OD-11.3 | Does Duck Bot support iMessage? | A: a business account with human staff. B: remove it from Phase 3 | iMessage work starts |
| OD-11.4 | Which BYOK Key pays for a shared Bot? | A: the Key of the Bot owner. B: the Key of the human who sends the message | M28 design |
| OD-11.5 | How does M28 keep existing Durable Object names? | A: keep the names and add a Workspace map. B: copy state to new objects | M28 design |
| OD-11.6 | When do voice briefings, Apple Watch, and CarPlay start? | A: in M26. B: after the first App Store release | M26 scope |
| OD-11.7 | Does Duck Bot sell managed Model credits? | A: no. B: yes, after a billing ADR changes ADR 0007 | Credit work starts |

---

## Effort work

This work has no milestone number. OD-11.1 selects its place in the plan.

**Result for the User:** The selected Effort changes the vendor request. The controls show only the levels that the Model supports.

**Depends on:** No milestone. This work completes EG-11.

### Current state

Commit `62bc666` closed EG-11 after this check. [harness.md](../architecture/harness.md) describes the new Effort behavior. Check this list and the scope against the code again before work starts.

- Only direct OpenAI Models of the GPT-6 type receive Effort (`packages/harness/src/turn/model-router.ts:59`).
- Other vendors and all AI Gateway calls receive no Effort field.
- E2E tests set `MODEL_BASE_URL`. The Bot then omits Effort, so the tests cannot find this defect (`packages/harness/src/bot/bot-agent.ts:1475`).
- `EffortSelect` shows `Low`, `Medium`, `High`, and `Max` for each BYOK Model.
- The harness installs `@tanstack/ai-openai` only.
- Cloudflare [deprecates `/compat`](https://developers.cloudflare.com/ai-gateway/usage/chat-completion/) for calls to one Model. Existing integrations continue to work.

### Scope

| Area | Work |
|---|---|
| Vendor adapters | Add the native TanStack AI adapters for Anthropic, Gemini, and OpenRouter. Keep `openaiCompatibleText` with explicit levels for other vendors |
| Gateway path | Replace `/compat` calls to one Model. Test the native vendor path of AI Gateway first |
| Model capabilities | Store the supported levels of each Model in `packages/domain`. Hide Effort when the Model does not support it |
| Level map | Map each Duck Bot level to a supported vendor level. Show the User when `Max` and `High` give the same result |
| Model catalog | Use the four layers below. A Model update must not need a new app build |
| Tests | Remove the E2E exception for `MODEL_BASE_URL`. Check the request body in the local emulator |

| Vendor | Request field |
|---|---|
| [OpenAI](https://github.com/tanstack/ai/blob/main/packages/ai/skills/ai-core/adapter-configuration/SKILL.md) | `reasoning.effort` |
| [Anthropic](https://platform.claude.com/docs/en/build-with-claude/effort) | `output_config.effort`. Some older Models use a token budget |
| [Gemini](https://github.com/tanstack/ai/blob/main/docs/adapters/gemini.md) | `thinkingLevel` on Gemini 3. `thinkingBudget` on Gemini 2.5 |
| [OpenRouter](https://github.com/tanstack/ai/blob/main/docs/adapters/openrouter.md) | `reasoning.effort` |
| [Other compatible vendors](https://github.com/tanstack/ai/blob/main/docs/adapters/openai-compatible-advanced.md) | `reasoning_effort` with explicit levels |

The Model catalog reads these layers in sequence:

1. The live Model list of the vendor.
2. A remote JSON file in KV. Sources are `models.dev/api.json` and a Duck Bot file on GitHub.
3. A snapshot in `packages/domain` for offline use.
4. A Model ID that the User types in Settings.

A self-hosted server can set `MODEL_CATALOG_URL`.
Keep the `Agent` host and `chat()` ([ADR 0002](../adr/0002-agents-sdk-host-tanstack-ai-loop.md)). Do not copy the `pi` or `fx` harness.

### Exit criteria

- Emulated requests for all five vendor rows contain the correct Effort field at each supported level.
- A Model without Effort support shows no Effort control. Its request contains no Effort field.
- Vendor emulators reject zero requests because of an Effort value.
- A new entry in the remote file appears without a deploy. With the network off, the snapshot supplies the list.
- One regression test for EG-11 passes in E2E with `MODEL_BASE_URL` set.

---

## M25: Push Relay and server selection

**Result for the User:** A self-hosted server sends `Needs you` alerts to the official Android app. The User creates no Firebase project.

**Depends on:** M10 for the installation and the QR code. OD-8.1 in [phase-3.md](./phase-3.md) decides if M10 and M25 ship together. EG-06 keeps each Approval open until a decision. [ADR 0013](../adr/0013-self-hosting-and-push-relay.md) gives the design.

### Current state

- FCM push works only with one Google project, `duck-bot-a2a70`.
- The mobile app reads its server address at build time from `EXPO_PUBLIC_API_URL`.
- An Android push expires after 300 seconds. An Approval stays open for 24 hours. An offline phone can miss the alert.
- The server stores iOS tokens. It has no APNs (Apple Push Notification service) sender.
- The push data contains the Bot slug. The User selects this text, so it is not an ID.

### Scope

| Area | Work |
|---|---|
| Server selection | Let the User scan the QR code and save more than one server in the mobile and Desktop apps |
| Push Relay | Deploy the open-source Worker `push.duckbot.app`. Only this Worker holds the FCM and APNs credentials |
| Payload | Accept only `kind`, `bot`, `approvalId`, `deskItemId`, and `url`. Replace the Bot slug with the Bot ID |
| Expiry | Set the push lifetime to the remaining lifetime of the Approval |
| Limits | Require a signed token for each device. Limit requests for each device and each server |
| Paths without a relay | Keep Web Push. Add UnifiedPush as an Android option |

### Exit criteria

- One Android build connects to two servers. The User changes the server without a new build.
- A User on a new Cloudflare account answers an Approval from a push. The User has no Firebase project.
- A phone that is offline for 10 minutes receives the alert when it reconnects.
- The relay rejects an unsigned request, an expired token, an extra field, and a request above the limit.
- A second server with the relay off sends an alert through Web Push or UnifiedPush.
- Tests find zero chat text, Memory, and Secret values in relay requests and logs.

---

## M26: iOS app

**Result for the User:** The User chats with a Bot and answers Approvals on an iPhone.

**Depends on:** M25 for the relay and server selection.

### Current state

`apps/mobile` has the bundle ID `app.duckbot.mobile` and the `Approve` and `Deny` actions.
The actions do not ask for device authentication. No tested iOS build exists.

### Scope

| Area | Work |
|---|---|
| iOS build | Sign the Expo app. Test the Composer, Generative UI, SecureStore, and `duckbot://` sign-in on a real iPhone |
| APNs | Add an APNs sender with a `.p8` key to the relay. [Apple requires HTTP/2](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns) |
| First test | Send one push from a Worker before other work. The Cloudflare documents do not confirm HTTP/2 for `fetch()` to APNs |
| Actions | Require device authentication for `Approve`. Accept a decision only from `ApprovalStore` |
| App Store | Complete the privacy labels. Explain BYOK Keys and self-hosted servers to the reviewer |

OD-11.6 controls voice briefings, Apple Watch, and CarPlay. They do not block the release.

### Exit criteria

- One Worker sends an APNs push to a real iPhone in the first test.
- Apple approves the app for TestFlight and the App Store.
- An iPhone receives pushes from one hosted server and one self-hosted server.
- A locked iPhone cannot approve without device authentication.
- An old or repeated action changes no Approval. The app shows the server state.

---

## M27: Messaging Surfaces

**Result for the User:** The User chats with a Bot and answers Approvals in Telegram.

**Depends on:** EG-01, EG-02, and EG-06. A wrong Approval has more effect on a Surface outside Duck Bot.

### Current state

- `SurfaceKind` is a fixed list: `delegation`, `group`, `channel`, and `email`. No adapter interface exists.
- Email rejects a repeated message ID. The Composio Trigger webhook does not check for a repeated event ID.
- Outbound messages have no retry queue.

### Scope

| Area | Work |
|---|---|
| Adapter interface | Define receive, send, Approval, and identity functions for each messaging Surface. Move email to this interface |
| Delivery | Save each inbound event ID before work starts. Retry failed outbound messages with a limit |
| Telegram | Let the User add a Telegram bot token to Vault. Check the [webhook secret header](https://core.telegram.org/bots/api#setwebhook) on each request |
| Identity | Link one Telegram account to one User with a single-use code. Ignore other senders |
| Policy | Use the same Policy Gate, `ApprovalStore`, and redaction as web |
| Secrets | Send a Desk link for `request_secret`. Never ask for a Secret in a messaging app |
| Privacy | Tell the User that Telegram processes the messages. Get consent before activation. Never index contacts |

Telegram repeats an update when the webhook does not return a 2XX status.
It supplies `update_id` to find repeated updates. Send [about one message each second](https://core.telegram.org/bots/faq) to one chat.

### WhatsApp and iMessage

These Surfaces are not in the M27 exit criteria.

- **WhatsApp:** Meta limits AI Providers to [listed countries](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/ai-providers). The list of 15 December 2026 includes the European Economic Area, the United Kingdom, Brazil, and Türkiye. OD-11.2 applies.
- **iMessage:** Apple Messages for Business [requires human agents](https://register.apple.com/resources/messages/messaging-documentation/faq). The research found no official interface for a personal Bot. OD-11.3 applies.

### Exit criteria

- The User completes one chat turn, one approval, and one denial in Telegram.
- The same `update_id` arrives three times. The Bot starts one Run.
- A request with a wrong secret header and a message from an unlinked account start zero Runs.
- After one failed send, the User receives the reply once.
- The Policy and redaction tests for web pass without change on Telegram.
- The fifth Surface needs a new adapter only. It needs no change to `BotAgent`.

---

## M28: Workspaces

**Result for the User:** Two humans work with shared Bots in one Group and one Channel. Private Bots stay private.

**Depends on:** EG-01, EG-02, EG-05, and EG-07. A new ADR must change [ADR 0006](../adr/0006-single-user-accounts.md) before the first migration.

### Fixed rules

- One human owns each Coding Agent login. A Workspace must never share or pool it.
- Only the login owner can start a Run with that login. An Approval from another human does not change this rule.
- [ADR 0012](../adr/0012-interactive-agent-brain.md) limits a Coding Agent Brain to direct chat. A Group or Channel reply uses a BYOK Model.
- One human owns each BYOK Key. OD-11.4 selects the Key that a shared Bot uses.

### Current state

- D1 rows, Durable Object names, and Vault encryption use the User ID.
- A Group or Channel post from a human contains `kind: "user"` without an ID. Two humans look the same.
- `owner`, `admin`, and `member` are the [default roles](https://www.better-auth.com/docs/plugins/organization) of the Better Auth organization plugin. `viewer` needs a custom role.

### Scope

| Area | Work |
|---|---|
| Identity | Save the User ID on each post, Approval decision, and Run. Assign old posts to the account owner |
| Roles | Add `owner`, `member`, and `viewer`. A `viewer` can read but cannot answer Approvals |
| Data | Create one personal Workspace for each account. Add `workspaceId` to shared Bots, Groups, Channels, and Tasks |
| Vault | Keep each Secret with its human owner. Do not encrypt again during the first migration |
| Policy | Let the `owner` set a maximum Policy. A `member` cannot select a less strict Policy |
| Removal | End sessions, sockets, and leases when a human leaves a Workspace |

### Exit criteria

- A test copy of production data migrates with equal row counts and Secret counts. A rollback restores the copy.
- Two humans post in one Group. Each post shows the correct author.
- Each request from a different Workspace returns 403 and changes no data.
- A `viewer` answers zero Approvals through each API and Surface.
- For Claude Code, Codex, and Antigravity, a second human starts zero Runs with the first human's login.
- A removed human loses access to open sockets within 5 seconds.

---

## M29: Cloud Browser

**Result for the User:** A Bot completes a website task that has no App and no MCP tool. The User can take control to sign in.

**Depends on:** EG-01, EG-02, and EG-06. M13 rules for control grants apply when they exist.

### Scope

| Area | Work |
|---|---|
| Last option | Offer [Cloudflare Browser Run](https://developers.cloudflare.com/browser-run/) only when no App or MCP tool covers the task |
| Policy | Check Action Class `execute` before each session. Check `send`, `spend`, and `destructive` before each related step |
| Live Takeover | Use [`getLiveView` in `tab` mode and `handoff`](https://developers.cloudflare.com/browser-run/features/human-in-the-loop/). Set a limit, because `handoff` has no default limit |
| Privacy | Stop screenshots and page capture during Live Takeover. Keep [Session Recording](https://developers.cloudflare.com/browser-run/features/session-recording/) off. Its documents describe no pause |
| Skills | Save an approved flow as a Skill with a fixed version in R2. Check Policy again in each later Run |

A website can block Browser Run, because Cloudflare identifies its requests as bot traffic.
Managed Model credits are not in this milestone. OD-11.7 applies. BYOK stays available to each User.

### Exit criteria

- A Bot completes one task on a test website that has no App and no MCP tool.
- The User signs in through Live Takeover. The task continues after `Done`.
- The takeover ends after 30 minutes or less. The Bot then reports a clear failure.
- A test password appears zero times in chat, Memory, logs, screenshots, and R2.
- A saved Skill completes the same task three times. A `Deny` Policy stops it before the browser starts.
