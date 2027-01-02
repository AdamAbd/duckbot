# Phase 3 proposal: Model Effort, Surfaces, and Shared Bots

[Development Plan board 11](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2326-276573) · First research 18 December 2026 · Code and vendor check 22 December 2026

**Status:** Proposal. The owner approved the screens for M25 to M29 on 24 December 2026. They are in the Figma library and flowchart. The work has not started.

**Goal:** Effort works on each Model that supports it. The User reaches each Bot from iOS and Telegram. The User can share a Bot as a copy.

## Phase 3 Track Map

This table is the only copy of the map. Complete the Entry Gate before a Phase 3 release.

| Track | Figma board | Items | Document |
|---|---|---|---|
| Entry Gate | `13 · Phase 3 · Entry Gate` | EG-01 to EG-12 | [Audit](../analysis/phase-1-2-audit.md) |
| Cloud and Hosting | `08 · Phase 3 · Deploy on your cloud` | M9 to M12 | [phase-3.md](./phase-3.md) and [ADR 0013](../adr/0013-self-hosting-and-push-relay.md) |
| Remote Control | `09 · Phase 3 · View and control` | M13 to M18 | [phase-3-computers.md](./phase-3-computers.md) |
| User Interface | `10 · Phase 3 · Solid Layers` | M19 to M24 | [phase-3-ui.md](./phase-3-ui.md) |
| Effort and Expansion | `11 · Phase 3 · Model Effort, Surfaces, and Shared Bots` | M25 to M29 and Effort work | This document |
| Observability | `12 · Phase 3 · Observability, Crashes, and Feature Flags` | M30 to M33 | [phase-3-observability.md](./phase-3-observability.md) |
| Apps | `14 · Phase 3 · Direct Apps and App Accounts` | M34 and M35 | [phase-3-apps.md](./phase-3-apps.md) and [ADR 0015](../adr/0015-direct-mcp-first.md) |
| Models | None yet | M36, M37, and M44 | [phase-3-models.md](./phase-3-models.md) |
| Command line, folders, and Coding Agents | None yet | M38 to M40 | [phase-3-cli.md](./phase-3-cli.md) |
| Account, devices, and User data | None yet | M41 and M42 | [phase-3-account.md](./phase-3-account.md) |
| Notifications | None yet | M43 | [phase-3-notifications.md](./phase-3-notifications.md) |
| Skills | None yet | M45 | [phase-3-skills.md](./phase-3-skills.md) |
| Ready-made Bots | None yet | M46 | [phase-3-ready-made-bots.md](./phase-3-ready-made-bots.md) |
| Email for Bots | None yet | M47 | [phase-3-email.md](./phase-3-email.md) and [ADR 0016](../adr/0016-email-for-bots-byok.md) |
| Admin | None yet | M48 | [phase-3-admin.md](./phase-3-admin.md) and [ADR 0017](../adr/0017-admin-owner-only.md) |

The owner rejected Liquid Glass on 22 December 2026. Solid Layers replaces it.

## Milestone summary

| Item | Result for the User | Depends on |
|---|---|---|
| Effort work | The selected Effort changes the vendor request. | None. It completes EG-11 |
| M25 | A self-hosted server sends alerts to the official Android app. | The installation work of M10, EG-06 |
| M26 | The User answers an Approval on an iPhone. | M25 |
| M27 | The User chats with a Bot and answers Approvals in Telegram. | EG-01, EG-02, EG-06 |
| M28 | The User shares a Bot. Another person adds a copy. | EG-01, EG-02 |
| M29 | A Bot completes a task that has no App and no MCP tool. | EG-01, EG-02, EG-06 |

## Closed decisions

| ID | Question | Decision |
|---|---|---|
| OD-11.1 | Which milestone holds the Effort work? | None. The Effort work is its own group of tickets, before M36 and M37 (28 December 2026). This is a default that the owner can change |

## Open decisions

The owner must select one option for each decision.

| ID | Open decision | Options | Needed before |
|---|---|---|---|
| OD-11.2 | Does Duck Bot support WhatsApp? | A: permitted countries only. B: remove it from Phase 3 | WhatsApp work starts |
| OD-11.3 | Does Duck Bot support iMessage? | A: a business account with human staff. B: remove it from Phase 3 | iMessage work starts |
| OD-11.6 | When do voice briefings, Apple Watch, and CarPlay start? | A: in M26. B: after the first App Store release | M26 scope |
| OD-11.7 | Does Duck Bot sell managed Model credits? | A: no. B: yes, after a billing ADR changes ADR 0007 | Credit work starts |

---

## Effort work

This work has no milestone number. It is a group of tickets before M36 and M37 (OD-11.1).

**Result for the User:** The selected Effort changes the vendor request. The controls show only the levels that the Model supports.

**Depends on:** No milestone. This work completes EG-11.

### Current state

Commit `62bc666` closed EG-11 after this check. [harness.md](../architecture/harness.md) describes the new Effort behavior. The list below shows the state on 22 December 2026.

- Only direct OpenAI Models of the GPT-6 type receive Effort (`packages/harness/src/turn/model-router.ts:59`).
- Other vendors and all AI Gateway calls receive no Effort field.
- E2E tests set `MODEL_BASE_URL`. The Bot then omits Effort, so the tests cannot find this defect (`packages/harness/src/bot/bot-agent.ts:1475`).
- `EffortSelect` shows `Low`, `Medium`, `High`, and `Max` for each BYOK Model.
- The harness installs `@tanstack/ai-openai` only.
- Cloudflare [deprecates `/compat`](https://developers.cloudflare.com/ai-gateway/usage/chat-completion/) for calls to one Model. Existing integrations continue to work.

**Effort-1 (28 December 2026):** `packages/domain/src/model-catalog.ts` stores the Effort levels of each Model. It is the offline snapshot of layer 3. The file gives the vendor sources and the date of the check.

- The Model catalog replaces the name patterns. A Model that is not in the Model catalog has no Effort. An entry also covers dated snapshots, previews, and later point versions of its Model.
- The picker shows only the levels of the Model. When `Max` and `High` send the same value, the picker shows `Same as High`.
- An unsupported level changes to the nearest supported level. If two levels are equally near, Duck Bot selects the lower one.
- `Max` sends the vendor value `max` where the vendor supports it. `Extra` sends `xhigh` ([M36](./phase-3-models.md#extra-effort-and-fast-speed)).
- Effort-3 adds the native adapters for Gemini and OpenRouter.

**Effort-2 (28 December 2026):** [#200](https://github.com/AdamAbd/duckbot/issues/200) adds the other catalog layers. [harness.md](../architecture/harness.md) describes them. OD-11.1 puts this work before M36 and M37.

- The remote file is `catalog/model-catalog.v1.json` on `main`. It contains only additions and corrections to the snapshot. Do not move it: released servers read this address.
- The owner copies new Models from `models.dev` and the vendor pages into the file. The server does not read `models.dev` directly, because that file has no Duck Bot levels.
- Set `suggested: true` only for a Model that each User must see in the picker. Keep an entry in the file while old servers are in use.
- `type` is optional: `chat`, `image`, `speech`, `transcription`, `decision`, `realtime`, or `other`. Set it when the vendor and the Model ID do not show the type. A server reads an unknown type as `other` and hides the Model.
- An old server cannot read a new value in `effort`. Such a change needs a new version and a new file. An old server ignores a new field, so `extra` and `fast` are separate fields. Example: `"extra": "xhigh", "fast": true`.

**Effort-3 (29 December 2026):** [#201](https://github.com/AdamAbd/duckbot/issues/201) adds the native adapters for Gemini and OpenRouter. It is the third ticket of this group, which comes before M36 and M37 (OD-11.1). [harness.md](../architecture/harness.md) describes the behavior.

- The packages are `@tanstack/ai-gemini` 1.7.0 and `@tanstack/ai-openrouter` 1.4.0. The later versions need `@tanstack/ai` 1.16, and Duck Bot has 1.15. For this reason, the version of `@tanstack/ai-openrouter` is exact.
- The fields come from the pages of [Google](https://aistudio.google.com/docs/thinking) and [OpenRouter](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens), read on 29 December 2026. The token budgets of Gemini 2.5 are the values in the [table of Google](https://aistudio.google.com/docs/openai).
- Gemini and OpenRouter do not use `/compat` now.
- `packages/harness/src/testing/strict-vendors.ts` is a strict local copy of the vendor APIs. It refuses a wrong Effort value and a missing thought signature.
- `apps/web/e2e/native-adapters.e2e.ts` reads the request body with `MODEL_BASE_URL` set (EG-11), and it also uses a local AI Gateway address.

**Effort-4 (29 December 2026):** [#206](https://github.com/AdamAbd/duckbot/issues/206) moves each call to one Model from `/compat` to the path of its vendor. It is the last ticket of this group, which comes before M36 and M37 (OD-11.1).

The paths come from the [provider pages of AI Gateway](https://developers.cloudflare.com/ai-gateway/usage/providers/), read on 29 December 2026:

| Vendor | Path in AI Gateway | Calls that go directly to the vendor |
|---|---|---|
| [OpenAI](https://developers.cloudflare.com/ai-gateway/usage/providers/openai/) | `/openai`: chat, Responses, pictures, speech, and transcription | None |
| [Anthropic](https://developers.cloudflare.com/ai-gateway/usage/providers/anthropic/) | `/anthropic/v1/messages` | None |
| [Google](https://developers.cloudflare.com/ai-gateway/usage/providers/google-ai-studio/) | `/google-ai-studio`: chat | Pictures. The page has no `/interactions` |
| [OpenRouter](https://developers.cloudflare.com/ai-gateway/usage/providers/openrouter/) | `/openrouter/chat/completions` | Pictures and decisions. The page has only chat |
| [ElevenLabs](https://developers.cloudflare.com/ai-gateway/usage/providers/elevenlabs/) | `/elevenlabs/v1/text-to-speech` | None |
| [Workers AI](https://developers.cloudflare.com/ai-gateway/usage/providers/workersai/) | Not used | Chat, Image, Speech, and Transcription. The BYOK Key and the account ID belong to the User |
| Vercel AI Gateway | None | Chat and Image use version 1. Speech and Transcription use version 4. |
| OpenAI-compatible | Only as a [custom provider](https://developers.cloudflare.com/ai-gateway/configuration/custom-providers/) that the owner of the gateway makes for each address | Chat |

- An OpenAI-compatible provider without an address now gives an error. Before, its key went to OpenAI through the gateway.
- `gateway-paths.test.ts` has one row for each vendor and each kind of call. A new vendor without a row fails the test.
- [New gateways need authentication](https://developers.cloudflare.com/ai-gateway/configuration/authentication/). The operator sets the Secret `AI_GATEWAY_TOKEN`, and each request to the gateway has it in `cf-aig-authorization` (#265).
- Cloudflare does not document the 401 of the gateway. A 401 or 403 from the gateway without the error format of a vendor is a problem of the server. The User then reads that the key is not the problem, and the BYOK Key stays usable. The live test must confirm this rule.
- The page of OpenRouter has its path with and without `v1`. The live test must confirm the form without `v1`.
- The owner can do the [live test](../testing.md#live-ai-gateway-test). It is not done yet.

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
2. A remote JSON file in KV. Its source is a Duck Bot file on GitHub. The owner takes the data from `models.dev/api.json` and the vendor pages.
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

**Depends on:** M10 for the installation and the QR code. M25 adds Android push after M10 supplies Web Push only ([OD-8.1](./phase-3.md#closed-decisions)). EG-06 keeps an Approval open when a new message arrives. An Approval without an answer expires after 24 hours. [ADR 0013](../adr/0013-self-hosting-and-push-relay.md) gives the design.

### Current state

- FCM push works only with one Google project, `duck-bot-a2a70`.
- Android uses `EXPO_PUBLIC_API_URL` as the default. The User can change the server on Welcome.
- A User can sign in and use chat and Desk on a different server. Android shows phone notifications as unavailable there.
- An Android push expires after 300 seconds. An Approval stays open for 24 hours. An offline phone can miss the alert.
- The server stores iOS tokens. It has no APNs (Apple Push Notification service) sender.
- The push data contains the Bot slug. The User selects this text, so it is not an ID.

### Design

Lanes 01.11 to 01.13 of the [Account access flowchart](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180751) show the server choice.

- The sign-in page has one quiet link, `Use your own server`. The Duck Bot server is the default.
- The User types an address or scans the QR code from the terminal. Duck Bot checks the address before it asks for a password.
- `Use this server?` shows the real address, because a false server can steal a password.
- Three errors have their own text: not a Duck Bot server, no answer, and a server that is too old.
- Alerts come from each saved server, also when a different server is open.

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

### Design

Lane 13.09 of the [Notifications flowchart](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180835) shows the alerts. Lane 01.13 shows the sign-in.

- Duck Bot asks for alerts after the first task, not at the start.
- The lock screen shows the Bot name and `Needs your Approval.` It does not show the content of the message.
- `Approve` always asks for Face ID, Touch ID, or the passcode. `Deny` needs an unlocked phone.
- If the phone is offline, the alert says `Your answer was not sent`. If another device answered first, it shows that answer.
- Settings shows how to turn alerts on again when iOS blocks them.
- iOS shows `Continue with Apple` first, because the page also offers Google and GitHub. Read the [Apple rule on login services](https://developer.apple.com/app-store/review/guidelines/#login-services) again before release.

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

- Email uses the [messaging adapter](../architecture/harness.md#messaging-surfaces). Other messaging Surfaces can use the same interface.
- Email and Composio Triggers use the same check for repeated events.
- A temporary rate refusal from Resend permits two more attempts. Desk shows the final failure.

### Design

Lanes 13.07, 13.08, and 13.10 of the [Notifications flowchart](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180835) show Telegram.

- Settings → Notifications has a group `Chat in other apps`. The User makes a bot with BotFather, saves its token in Vault, and links the account with a code that works once, for 10 minutes.
- Before the connection, Duck Bot says that Telegram can read these messages.
- One Bot answers in Telegram. The User selects it, and selects if Approvals and finished work go there.
- Simple Approvals have `Approve` and `Deny`. After a decision, the same message shows the result.
- Payments, deletions, commands, long text, and Secrets show only a link to Duck Bot.
- An old button changes nothing. It shows the first answer.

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

**M27-2 (2 January 2027):** [#548](https://github.com/AdamAbd/duckbot/issues/548) adds the Telegram account connection in Settings → Notifications (`?settings=notifications&view=telegram`).

- The privacy notice shows before the token field. Nothing starts without `Continue`.
- The server checks the token format and calls `getMe`. It seals the token and the webhook secret in `UserHub` Vault and includes both in Secret redaction.
- The server sets the webhook with `secret_token` and `allowed_updates: ["message"]`. The webhook URL uses a random ID and never contains the token.
- The link code has 192 random bits. Only its SHA-256 hash is stored. It works one time for 10 minutes in a private chat only.
- One Telegram bot and one Telegram account belong to one User (`telegram_connections`). Messages before M27-3 start no Run.
- `Disconnect` asks first, calls `deleteWebhook`, removes local state even when Telegram does not answer, and keeps all chats in Duck Bot.
- Deleting the answering Bot moves Telegram to the Chief of Staff. Account deletion disconnects Telegram and deletes `telegram_connections`.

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

## M28: Shared Bots

**Result for the User:** The User shares a Bot with a link. Another person adds a copy, and the copy belongs to that person.

**Depends on:** EG-01 and EG-02. The Settings layout needs [M23](./phase-3-ui.md).

On 24 December 2026, the owner replaced Workspaces with copies. [ADR 0006](../adr/0006-single-user-accounts.md) stays valid: one User owns each Bot, Group, and Channel. This decision closes OD-11.4 and OD-11.5.

### Design

`Your Bots` is a page in the first tab, `Bots`. If M28 comes before [M46](./phase-3-ready-made-bots.md), the tab opens `Your Bots` until the catalog exists. The page is in lanes 20.02 to 20.04 and 20.06 of the [Bots and sharing flowchart](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-937053) and in the library section `Shared Bots`.

| View | Content |
|---|---|
| List | The Bots of the User, then the copies from other people, with a search |
| Bot details | What the Bot does, the Apps that it needs, its Skills and Routines, and the name of the maker |
| Maker name, owner decision on 31 December 2026 | Show the display name of the maker on a Shared Bot and its copies. Show a generic label if the name is missing or looks like an email address. A closed link shows no name. The Share dialog tells the maker who can see the name. |
| Page of your own Bot | `Share this Bot`, `Copy link`, `Update the shared version`, and `Stop sharing` |

### Rules

| Subject | Rule |
|---|---|
| Copied | Name, picture, instructions, Skills, and Routines |
| Never copied | Chats, Memory, Vault values, App Accounts, files, and Coding Agent logins |
| Start of a copy | The Policy is `Ask for changes`. All Routines, Apps, and custom MCP servers are off. See [App permission for copies](#app-permission-for-copies) |
| Owner | The copy uses the BYOK Keys of its owner. The maker cannot see the copy, its chats, or its data |
| Check before sharing | Duck Bot looks for private text, such as an email address or a local path, and offers to remove it |
| Update | The maker publishes a new version. The User of a copy sees the changes and selects `Update` or `Not now`. An update replaces changed instructions. Chats and Memory stay. If the new version needs one more App, the Bot asks for permission again |
| Stop | The link stops at once. Existing copies continue to work and get no new version |
| Delete | When the maker deletes a shared Bot, the result for the link and the copies is the same as `Stop` |

### App permission for copies

The owner made this decision on 26 December 2026. The instructions of a copy come from another person. A copy must not read the data of the User without permission.

- The rule applies to each copy: a Shared Bot from a link and a ready-made Bot from [M46](./phase-3-ready-made-bots.md). Both use one flow.
- `Add Bot` shows the Apps that the Bot needs.
- All connected Apps and custom MCP servers are off for the new copy. An App that the User connects later is also off.
- The first chat asks for each App that the Bot needs, for example `This Bot wants to read Gmail. Allow it?`.
- If the App has more than one account, the User selects the account ([M35](./phase-3-apps.md#m35-app-accounts)).
- The server saves the permission. Bot text cannot give it.
- The permission turns on the App. It does not change the Policy or replace an Approval.
- A Bot that the User made keeps the current behavior, because its instructions come from the User.

### Scope

| Area | Work |
|---|---|
| Shared version | Save a fixed snapshot for each published version. Never read the live Bot for another person |
| Link | Use `/share/<id>` with a long random ID. A guest must sign in before Duck Bot shows the Bot. Let the maker close the link. Show the number of copies, never the people |
| Skills | Exclude uploaded Skills and Skills that a Bot makes. Copy the source and fixed version of other Skills. Show the Action Class review before first use |
| Safety | Treat the instructions of a shared Bot as untrusted text. They cannot change the Policy |
| Delivery | A link only. Official Bots are in the catalog of the tab `Bots` ([M46](./phase-3-ready-made-bots.md)). There is no open marketplace |

### Exit criteria

- A test copy contains zero chats, Memory entries, Secret values, App Accounts, and files of the maker.
- A new copy starts zero Routines and sends zero messages without an Approval.
- A closed link returns a clear page and adds zero copies. An existing copy still answers.
- An update changes no chat, Memory entry, or Policy of the copy.
- Before permission, a new copy makes zero calls to a connected App or a custom MCP server, also for read actions.
- With two accounts, the copy uses only the account that the User selected.
- An update that needs one more App keeps that App off until the User gives permission.
- The check finds a test email address, a test key, and a test path before the link exists.
- A shared Bot with an instruction to change its Policy changes nothing.

---

## M29: Cloud Browser

**Result for the User:** A Bot completes a website task that has no App and no MCP tool. The User can take control to sign in.

**Depends on:** EG-01, EG-02, and EG-06. M13 rules for control grants apply when they exist.

### Design

Lanes 16.03 and 16.04 of the [View and control flowchart](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-936918) show the private sign-in.

- The chat card says which website needs a sign-in. The buttons are `Open screen` and `Skip this`.
- During the sign-in, the Bot gets no picture and no text of the page. The status shows `Private`.
- `I'm signed in` gives control back. `I can't sign in` tells the Bot to stop this step.
- After 30 minutes, the page closes. The card offers `Open again`, and no work is lost.
- If the website blocks Bots, the card offers `Use my Desktop` and `I'll do it`.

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
