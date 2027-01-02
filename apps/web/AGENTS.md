# apps/web — Agent Instructions

The web Surface and the only Cloudflare Worker. Follow the root [AGENTS.md](../../AGENTS.md) first.

## What Lives Here

- `cloudflare.config.ts`: Worker, bindings, Durable Object exports, modes. Use the `cf` CLI. Never add Wrangler config files.
- `src/server.ts`: Worker entry. It exports the Durable Object classes from `@duckbot/harness` and routes the chat WebSocket.
- `src/server/`: auth (Better Auth), session, D1 access, DO stubs, HTTP helpers, WebSocket upgrade and tickets.
- `src/routes/api/`: HTTP routes. Each route implements one entry of `API` in `@duckbot/data`.
- `src/routes/`: pages. `index.tsx` and `$.tsx` mount the shared route registry (`RegistryOutlet` from `@duckbot/features`); add new screens to `packages/features/src/routes.tsx`, not here.
- `src/providers.tsx`: Query, API client (cookie), browser Platform, `TanstackNavigation`, `FeaturesRoot`. `src/styles.css`: `@duckbot/ui/styles.css` plus a Tailwind `@source` for the features package.

## Rules

- Resolve the User from the session (`withUser`). Only `Keep account` reads it with `findSession`, because `withUser` refuses a stopped account. Build every DO name with `botAgentName()` or `userHubName()` from session IDs and a D1 lookup scoped to that User. Never use URL params as DO names.
- Add a route to `packages/data/src/contract.ts` first, then implement it here.
- Log only through `logEvent()` from `@duckbot/harness`. Never log request bodies, chat text, or Secret values.
- Dev and E2E send every Model call to `emulate` (`MODEL_BASE_URL`). `native-adapters.e2e.ts` also uses strict local copies of the vendors behind `AI_GATEWAY_URL`, because `emulate` does not check their rules. `custom-provider.e2e.ts` runs with an empty `MODEL_BASE_URL` and has its own local providers. Never call a paid Model API in tests. The exceptions are `web#gateway:live` and `web#decision:live`, which only the owner runs.

## Commands

| Task | Command |
| --- | --- |
| Dev server (port 3000, applies local D1 migrations) | `vp run web#dev` |
| Local Model emulator (port 4014) | `vp run web#emulate` |
| Headless E2E: API slice, M2, and the F1 browser flows (`agent-browser`; set `F1_SHOTS=<dir>` for screenshots) | `vp run web#e2e` |
| Light and dark pictures of every feature group ([steps](../../docs/testing.md#pictures-of-every-feature-group)) | `vp run web#screens` |
| Five task times and the frame times, not in CI ([steps](../../docs/testing.md#task-times-and-frame-times)) | `vp run web#measure` |
| Live AI Gateway test with paid vendors, only for the owner ([steps](../../docs/testing.md#live-ai-gateway-test)) | `vp run web#gateway:live` |
| Paid comparison of the Decision Model with the Background Model, only for the owner ([steps](../../docs/testing.md#decision-model-comparison)) | `vp run web#decision:live` |
| Local D1 migrations | `vp run web#db:migrate` |
| Update the App catalog file with your own `COMPOSIO_API_KEY` ([steps](../../docs/architecture/harness.md)) | `vp run web#apps:update` |
| Update the tool list of each App after `apps:update`. It needs no key | `vp run web#apps:tools` |
| Build check without upload | `vp run web#deploy:check` |

## Deploy

Run these steps only when you are told to deploy. `cf` must be logged in.

1. Set secrets: `cf workers secrets update` for `BETTER_AUTH_SECRET` (32+ random characters) and `VAULT_MASTER_KEY` (base64 of 32 random bytes).
2. Set `DUCKBOT_PUBLIC_URL` to the public origin. Set `DUCKBOT_CUSTOM_DOMAIN` to attach a custom domain on deploy. Set `DUCKBOT_AUTH_PROVIDERS=google,github` only for providers with secrets.
3. Select the installation and its optional bindings as described below. Keep these settings for each command.
4. Run `vp run web#deploy`. The first deploy provisions D1, KV and R2.
5. Check the installation name and D1 ID in `cf d1 list`. Set the matching variable below.
6. Run `vp run web#db:migrate:remote`. Keep the D1 ID for each later deployment.

### Installation settings

An upgrade of the original server must leave `DUCKBOT_INSTALLATION` unset.
It keeps `duckbot-web`, D1 `duckbot`, `DUCKBOT_D1_ID`, the existing KV and R2 bindings and the `duckbot-memory` index.

For another server, set `DUCKBOT_INSTALLATION` before setup, build, migrations and each update.
Use 3 to 32 lowercase letters, digits or hyphens. Start with a letter and end with a letter or digit.
The name `duckbot` selects the original server. Never reuse an installation name or a D1 ID.

For example, `north-1` selects Worker `north-1-web`, D1 `north-1` and R2 `north-1-web-r2`.
The Worker owns its KV namespace and all five Durable Object classes.
Set `DUCKBOT_D1_ID_NORTH_1` for this installation. Use uppercase letters and replace each hyphen with an underscore.
Use separate Secrets and a separate public origin for each server.

New installations use the SQLite Memory index in each BotAgent.
To enable Vectorize, first create `<name>-memory` with 384 dimensions and cosine distance.
Then set `DUCKBOT_VECTORIZE=on`. The original server defaults to `on`. Set `off` to omit the binding.
A change of index does not copy existing embeddings.

AI Gateway (optional, #265):

1. Set `AI_GATEWAY_URL=https://gateway.ai.cloudflare.com/v1/<account ID>/<gateway>` for this deploy and each later deploy.
2. New gateways need authentication. In the settings of the gateway, select `Create token for this gateway`. The token needs only the permission `Individual AI Gateway Run`.
3. Set the secret `AI_GATEWAY_TOKEN` with `cf workers secrets update`. Enter only the token, without `Bearer`.
4. Set `DUCKBOT_AI_GATEWAY_AUTH=on` for this deploy and each later deploy. The Worker then declares the secret. Without it, the Worker does not get the token.
5. If a Bot shows `The server could not reach the model`, find `models.gateway_refused` in Workers Logs. The token is missing, wrong, or for a different gateway.

M7 notes:

- D1 migration `0003_mcp_oauth` adds the OAuth tables of the MCP Control Plane. The `BotAgent` migrations `0005_task_thread`, `0006_run_task`, `0008_approval_desk`, `0009_lovely_stryfe` (reactions), and `0010_classy_scarecrow` (problem of a Turn) run by themselves in each Durable Object. The `BotAgent` migration `0011_reclassify_app_tools` does the same. It removes each saved `read` of an App tool.
- `DUCKBOT_PUBLIC_URL` also sets the MCP Control Plane resource (`<origin>/mcp`) and token issuer (`<origin>/api/auth`). Access tokens are bound to these values. Do not change the origin after agents connect: they must connect again.
- No new binding and no new secret. The token signing keys are in D1 (`jwks`), encrypted with `BETTER_AUTH_SECRET`.

M8 notes (Email Surface and Theme):

- D1 migration `0004_email_theme` adds `email_settings`, `email_threads`, `email_messages`, and `user.theme` (default `system`). Apply it with `vp run web#db:migrate:remote` before the deploy that uses it.
- New text bindings: `EMAIL_DOMAIN`, `EMAIL_PROVIDER` (`cloudflare`, `resend`, or `fake`), `EMAIL_REQUIRE_AUTH` (`on` in production). Development uses `duckbot.test` and the fake outbox (`/api/dev/email`). No new Worker secret.
- With `DUCKBOT_EMAIL_DOMAIN` set, a production build adds the `email` trigger (`*@<domain>`) and, when the provider is `cloudflare`, the `EMAIL` send binding (`bindings.sendEmail()`). Without it, Email stays off and Settings hides the Email section.
- E2E: `vp run web#e2e -- e2e/p2c.e2e.ts` (ports 3160, 4160, 4161). Inbound mail goes to `POST /cdn-cgi/local/email?from=…&to=…` with a raw RFC 5322 body. Screenshots go to `~/.cache/duckbot/proof/p2c/`.

M34 notes (MCP servers, #195, #199, #205, #224, #229, and #283):

- The `UserHub` migration `0007_mcp_tool_prefix` adds the tool prefix of each custom MCP server. It runs by itself in each Durable Object. The next start then gives a prefix to each server that has none. No User action is necessary.
- The `UserHub` migration `0008_mcp_sign_in` adds the OAuth sign-in. It also runs by itself.
- The `UserHub` migration `0009_mcp_refresh` adds the state of a refresh and of a vendor limit. It only adds, and it runs by itself. Confirmed tools stay confirmed.
- The `UserHub` migration `0010_mcp_catalog` adds the catalog ID of a server. It only adds, and it runs by itself. Servers from before stay custom servers.
- The `UserHub` migration `0013_mcp_own_client` adds the client ID that the User entered. It only adds, and it runs by itself.
- The `UserHub` migration `0014_app_accounts` copies each Composio connection to an App Account. It runs by itself. A connection without a known Composio account then asks for a new sign-in. The table `apps` stays for a rollback, and the current code does not read it.
- The `UserHub` migration `0015_app_account_switch` adds the Bot switch of an App Account (#230). It only adds, and it runs by itself. Each account from before stays on. After a User adds a second account, do not go back to an earlier version: that version can use a different account.
- #233 has no migration. An App Approval that waits at the deploy has no account, so it does not run: the User asks the Bot again. Deploy the Worker before the Desktop and mobile versions. An installed app has no account card. Its `Approve` shows an error, and the User answers on the web. E2E: `vp run web#e2e e2e/app-accounts.e2e.ts` (ports 3189, 4189, 4289).
- #283 has no migration. A connection of Exa, Context7, or Hugging Face without a key then shows `Needs a key` and makes no call. It keeps its Bot switches.
- `APP_MCP_BASE_URL` replaces the addresses of the catalog Apps in tests (`<base>/<app>/mcp`). It is empty in production.
- `DUCKBOT_PUBLIC_URL` sets the callback (`<origin>/api/mcp/callback`) and the client ID (`<origin>/api/mcp/client-metadata`). Use a public HTTPS origin, because vendors read the client document. If the origin changes, each User must sign in to these servers again.
- No new secret. E2E: `vp run web#e2e e2e/mcp-sign-in.e2e.ts` (ports 3183, 4183, 4283).

M36 notes (custom providers, #203):

- The `UserHub` migration `0012_custom_providers` adds the table of the custom Model providers. It only adds, and it runs by itself. The provider `openai-compatible` from before stays in its own table.

M23 notes (Delete Bot):

- D1 migration `0006_same_moonstone` adds `bots.deleting_at`. Each Bot lookup reads it, so apply it with `vp run web#db:migrate:remote` before the deploy that uses it.

M42 notes (Download your data):

- The `UserHub` migration `0018_data_download` adds three tables. It only adds, and it runs by itself. No new binding and no new secret.
- Deploy the Worker before the Desktop and mobile apps, because they open `?settings=account&data=download` on the web.
- E2E: `vp run web#e2e e2e/data-download.e2e.ts` (ports 3188, 4188, 4288).

M42 notes (Delete account, #231):

- D1 migration `0014_account_deletion` adds `user.deletion_started_at` and `user.deletion_at`. Each session check reads them, so apply it with `vp run web#db:migrate:remote` before the deploy that uses it. It only adds.
- The `UserHub` migration `0020_account_deletion` adds one table. It only adds, and it runs by itself.
- Apply D1 migration `0015_pending_hub_removal` before the Worker update. `ACCOUNT_DELETION` defaults to `on`. The hourly schedule retries incomplete removals.
- `Keep account` (#236) needs no migration and no new binding. It works also with the switch off.
- A rollback to a version from before #231 ignores the stop: a stopped account works again, and nothing is deleted. The next deploy with #231 and #236 stops it again. `Keep account` is then refused if the final date passed, and no manual repair exists. Thus deploy again before the first `user.deletion_at` in D1.
- E2E: `vp run web#e2e e2e/delete-account.e2e.ts` (ports 3194, 4194, 4294, and 4394 for the email).

M20 notes (conversation list):

- D1 migration `0007_narrow_riptide` adds the conversation summary to `bots`, `groups`, and `channels`, and the table `open_approvals`. Each Bot lookup reads the new columns, so apply it with `vp run web#db:migrate:remote` before the deploy that uses it. It only adds, so the earlier version continues to work.
- The first list request of each User after the deploy wakes each conversation of this User one time. Old messages then count as read.

M21 notes (Bot Tint):

- D1 migration `0008_foamy_mulholland_black` adds `bots.tint` and gives each Bot that exists a tint. Each Bot lookup reads it, so apply it with `vp run web#db:migrate:remote` before the deploy that uses it. A Bot that the earlier version makes between the migration and the deploy has no saved tint. It shows the first tint.

M21 notes (Message Actions in Groups and Channels):

- The `GroupDO` migration `0002_unique_tusk` and the `ChannelDO` migration `0002_soft_marvel_apes` add the reactions and the quote of each message. They run by themselves in each Durable Object. Old messages have no `Show steps`.

Email notes (one Run in each Bot, #191):

- D1 migration `0010_email_each_bot` adds `email_messages.run_id` and lets one email have a row for each Bot. The new version reads this column, so apply it with `vp run web#db:migrate:remote` before the deploy that uses it. The earlier version continues to work after the migration.
- Rows that exist before the deploy have no Run ID. A new delivery of these emails starts no work.

Skill source notes (#193):

- D1 migration `0011_skill_ref` adds `skills.ref`. The new version reads this column, so apply it with `vp run web#db:migrate:remote` before the deploy that uses it. It only adds, so the earlier version continues to work.
- Deploy the Worker before a Desktop or mobile version that calls `/api/skill-checks`. Installed apps continue to use `/api/skill-updates`. They cannot confirm a different source: the server refuses it with a message.
- A Skill from before the deploy has no saved branch. It uses the default branch. The User must start open Skill reviews again.

Device notes (`Where you're logged in`, #226):

- D1 migration `0012_session_device` adds the app, the device name, and the app session to `session`. Each sign-in and each request reads these columns, so apply it with `vp run web#db:migrate:remote` before the deploy that uses it. It only adds, so the earlier version continues to work.
- The `UserHub` migration `0011_push_session` adds the session to each push record. It only adds, and it runs by itself.
- Deploy the Worker before the Desktop and mobile versions that send a device name. Installed apps continue to work without a name.
- The limits and the sessions read the IP address only from `CF-Connecting-IP`.
- E2E: `vp run web#e2e e2e/devices.e2e.ts` (ports 3186, 4186, 4286).

Notification device notes (Settings > Notifications > `Devices`, #232):

- The `UserHub` migration `0016_device_switch` adds the switch and `blocked` to each push record. It only adds, and it runs by itself. Each saved device stays on.
- Deploy the Worker before the Desktop and mobile versions that use it. This Desktop version shows no alert until the server knows its switch, except `Run started`.
- Installed apps continue to work with their own switch. A Desktop is in the list only after its update.

Quiet hours notes (Settings > Notifications > `Quiet hours` and `Send a test`, #237):

- There is no migration and no new Secret. Quiet hours are off for each account until the User turns them on.
- Deploy the Worker before the Desktop and mobile versions that use it. An installed Desktop app also shows no alert for an item from quiet hours. It cannot show a test, so the Toast says that it is not open.

Computer color notes (Settings > Models > Coding agents, #197):

- D1 migration `0013_computer_color` adds `color` to `desktops` and `computers`. Each list of computers reads it, so apply it with `vp run web#db:migrate:remote` before the deploy that uses it. It only adds, so the earlier version continues to work. D1 records it, so a second start does nothing.
- A computer without a color gets one at the next list of computers. No User action is necessary. This includes a computer that the earlier version adds between the migration and the deploy.
- Apply D1 migration `0017_desktop_custom_name` before the Worker update. It adds `desktops.custom_name` with a default of false.
- The relay updates a Desktop name until the User saves a name in Settings. An earlier Worker can replace that name.
- Run `vp run web#e2e e2e/computer-name.e2e.ts` on ports 3675, 4675, 4676, and 4677.
- E2E: `vp run web#e2e e2e/coding-agents.e2e.ts` (ports 3231, 4233, 4331).

Email go-live (owner steps; do them in the Cloudflare dashboard or with `cf`, not from an agent):

1. Pick a domain (or subdomain) on a Cloudflare zone, for example `bots.example.com`. Set `DUCKBOT_EMAIL_DOMAIN=bots.example.com` for the deploy.
2. Turn on Email Routing for that zone. Cloudflare adds the MX and SPF records. Do not change other DNS records.
3. Add one catch-all rule: action "Send to a Worker", Worker `duckbot`. The Worker accepts only `<bot>.<handle>@<domain>` and rejects all other mail.
4. Outbound with Cloudflare (default `DUCKBOT_EMAIL_PROVIDER=cloudflare`): onboard the same domain for sending in Email Service, then deploy so the `EMAIL` binding exists. On the Free plan, Cloudflare sends only to verified destination addresses: verify the account email under Email Routing > Destination addresses.
5. Outbound with Resend (BYOK, optional): set `DUCKBOT_EMAIL_PROVIDER=resend`, verify the domain in Resend, and save the key in Duck Bot Vault as `RESEND_API_KEY` bound to host `api.resend.com`. The key never goes to the Model.
6. Test: send one email from the account email to `chief-of-staff.<handle>@<domain>` (the address is in Settings > Account > Email). Check that the inbound message carries an `Authentication-Results` header (Email Routing adds it); with `EMAIL_REQUIRE_AUTH=on`, mail is rejected unless DMARC passes, or DKIM or SPF passes for the domain of the `From` address.

Account email notes (`Forgot password?`, #218):

- No D1 migration and no secret. `DUCKBOT_ACCOUNT_EMAIL_FROM` is one address, for example `no-reply@mail.example.com`. A production build then adds the binding `ACCOUNT_EMAIL`, which can send only from this address. Without it, `Forgot password?` does not show.
- This sender is for email about the account. Never use it in `packages/harness`: Bots must not reach it.
- Tests: `ACCOUNT_EMAIL_FROM` and `ACCOUNT_EMAIL_FAKE_URL` send each email to a local server. E2E: `vp run web#e2e e2e/reset-password.e2e.ts` (ports 3184, 4184, 4284, 4384).

Account picture notes (#222):

- No D1 migration, no secret, and no new binding. Deploy the Worker before the Desktop and mobile versions that use the picture.
- E2E: `vp run web#e2e e2e/account-picture.e2e.ts` (ports 3187, 4187, 4287).

Account email go-live (owner steps, not from an agent):

1. Use a domain on Cloudflare DNS. A subdomain, for example `mail.example.com`, keeps the inbox of the main domain as it is.
2. Use the Workers Paid plan. On the Free plan, Cloudflare sends only to addresses that you verified, so other Users get no link.
3. In the Cloudflare dashboard, open Compute > Email Service > Email Sending and select `Onboard Domain`. Cloudflare adds the DNS records. Wait until the domain is verified.
4. Set `DUCKBOT_ACCOUNT_EMAIL_FROM=no-reply@mail.example.com` for this deploy and each later deploy. `DUCKBOT_PUBLIC_URL` must be the address that Users open: the link uses it.
5. Deploy: `vp run web#deploy:check`, then `vp run web#deploy`.
6. Open `/sign-in`, select `Forgot password?`, and send one link to an inbox outside your account. Open it, save a new password, and open the link again. It must show `This link has expired`.
7. If no email arrives, find `auth.reset_email_failed` in Workers Logs. Its `code` is the error code of Cloudflare.

## Android push

Only the original Worker can use Google Workload Identity Federation for FCM.
To keep Android push on an upgrade, set both variables before the build and deployment.
Set `DUCKBOT_FCM_PROJECT_ID` to the project ID from the setup script.
Set `DUCKBOT_FCM_PROVIDER` to `//iam.googleapis.com/<resource>/providers/<provider>` with the resource and provider from that script.
To disable Android push, remove both variables and set `DUCKBOT_FCM=off`.
An upgrade with `DUCKBOT_D1_ID` must select one of these configurations.
Web Push works independently. Other installations never get the operator identity.
Use the dedicated `duckbot-production` pool in `duck-bot-a2a70`. Do not add other providers to this pool.
The service account must have `cloudmessaging.messages.create` on the Firebase project.

1. Check the issuer and Worker ID in [the setup script](scripts/setup-fcm-wif.sh) against the production Cloudflare account.
2. Run the script once in Google Cloud Shell. It creates the provider and grants access to one Worker.
3. If the provider exists, check its issuer, mapping, condition and audience before you grant access.
4. Run `vp run web#deploy:check`. Check the audience of `FCM_OIDC`.
5. After an authorized deployment, compare the issuer and subject in the deployment output with the script.
6. Test a new Approval on a registered Android device. Check the server response.
7. Remove the Worker principal from the service account to revoke access. Issued tokens can remain valid for one hour.

Never store a private key or a development token in production.

## Coding Agent switches

Apply D1 migration `0018_agent_switches` before the Worker update.
Each Desktop and Computer has its own `disabled_agents` column.
Existing Coding Agents stay on.
An earlier Worker ignores these switches.

The value `1` means off. The value `2` means removed. A missing value keeps the installed Coding Agent on.
The same column saves a revision for each Coding Agent. An earlier Worker cannot enforce removal.
Run `vp run web#e2e e2e/installed-agents.e2e.ts` to check Add and Remove.

## Bot Copies

Apply D1 migration `0020_bot_copies` before the Worker update.
The unique index on `bots.user_id` and `bots.copy_of` permits one Bot Copy per User and link.
A closed link does not remove an existing Bot Copy.
The Worker must check the version before it adds or updates a Bot Copy.
Each Bot Copy keeps its last accepted source in Durable Object storage.
An update keeps the local name and picture. It adds changed Routines as paused Routines and keeps local Routines.
The User must review each new or changed Skill and allow each new App.
Run `vp run web#e2e e2e/copy-bot.e2e.ts` to check two accounts.

## Skill Catalog

Apply D1 migration `0022_skill_catalog` before the Worker update.
The Catalog starts empty. Only the owner can save and publish Skills in Admin.
The owner can enter the install count and safety checks for each version.
The server permits missing results and rejects publication after a failed check.
Run `vp run web#e2e e2e/admin.e2e.ts` to check access and publication with the local GitHub service.

## Resend

Apply D1 migration `0030_email_domain` before the Worker update.
Keep the UserHub callback `checkEmailDomain`. The UserHub stores the encrypted key.
Only the verified domain has a unique index entry. The migration keeps each list of allowed senders.
Local tests use the fake Resend service with `EMAIL_PROVIDER=fake`.
