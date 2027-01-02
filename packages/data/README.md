# @duckbot/data

Typed API contract and platform-neutral client for every Surface (web, Desktop, mobile). The Worker in `apps/web` implements the contract. Screens in `@duckbot/features` use only this package for data.

## Exports

| Module | Contents |
| --- | --- |
| `contract.ts` | `API` route map (method, path, body schema, response schema), `ApiErrorBody`, request and response schemas (`MeResponse`, `AppsResponse`, `CreateSecretRequestBody`, ...), `AUTH_PATHS`, `CHAT_SOCKET_PATH`, `DESKTOP_CALLBACK_URL`, `buildPath`, `RouteName`, `RouteBody`, `RouteResponse` |
| `client.ts` | `createApiClient({ baseUrl, auth, fetch?, WebSocketImpl? })` with one method per route, `desktopSignInUrl`, `desktopExchange`, `ApiError`, `AuthStrategy` |
| `query-client.ts` | All Surfaces use `createQueryClient`. The default freshness time is five seconds. On mobile, Expo reports the connection and app state. Only the visible screen observes its queries. On return, the screen refreshes old data. The Bot socket checks for missed messages and Turns. |
| `query-keys.ts`, `sidebar-options.ts`, `chat-options.ts`, `settings-options.ts` | Shared query keys, filters, and load functions |
| `queries.tsx` | `ApiClientProvider`, `useApiClient`, TanStack Query hooks (see [Hooks](#hooks)) |
| `ws.ts` | WebSocket frames: `RunFrame`, `AbortFrame`, `SyncFrame`, `syncFrame`, `retryForwardedProps`, `editForwardedProps`, `DUCKBOT_EVENTS`, value schemas, `DuckbotEvent`, `parseDuckbotEvent`, `customFrame`, `classifyClientFrame` |
| `live.ts` | Live turn state from WS events: `LiveState`, `reduceLive`, `activeTurn`, `createLiveStore` |
| `platform.tsx` | Platform seam: `Platform`, `PlatformProvider`, `usePlatform`, `createBearerAuth`, `createBrowserPlatform` (`kind: "web"`, `tokens: null`, Web Notifications, `window.open`), `createDocumentTheme`, `NotificationAction` |
| `notification-actions.ts` | M8: `answerNotificationAction(api, action)`, `mustOpenFromNotification(api, deskItemId)`, `notificationActionMessage` (Desktop native Approve/Deny through the server `ApprovalStore`) |

## Shared queries

1. Define the key and its filters in `src/query-keys.ts`. Include each parameter that changes the answer.
2. Add one `queryOptions` function in the applicable `*-options.ts` file. Specify the key, load function, and freshness time.
3. Pass the options to `useAuthQuery` in `queries.tsx`. The hook checks the session and screen visibility.
4. For an early load, call `client.prefetchQuery(modelSlotsOptions(api))` on press, keyboard focus, or after 200 ms of hover.
5. For a live update, use the same key. Apply confirmed data with `client.setQueryData(queryKeys.modelSlots, slots)`.
6. If the answer is incomplete, call `client.invalidateQueries({ queryKey: queryKeys.modelSlots })`. Refresh dependent lists after a change.
7. Test the second open and the confirmed change. Count the requests and check the screen.

Never put Secret values, tokens, or recovery codes in query data. Keep the cache in memory.
The CI test in `scripts/dependency-rules.test.ts` rejects inline query keys in packages and apps.

| Resource | Freshness | Update |
| --- | --- | --- |
| Messages and Turns in an open chat | 5 minutes | Live events and a position check on return |
| Bots, Groups, Channels, Recent | 1 minute | User actions, live events, or background refresh |
| User and Settings | 5 minutes | Confirmed actions and checks on return |
| Model, Skill, App, and ready-made Bot catalogs | 10 minutes | User actions or refresh |
| Desk, Approvals, Request Secret Cards, Pairing | 0 seconds | Live events or polling |
| Chat onboarding | 5 seconds | A BYOK Key change also refreshes the step |
| Admin | 0 seconds | Check access and review results on each visit |
| Tasks | 10 seconds during work, otherwise 1 minute | Live events or polling |
| Other queries without a specific time | 5 seconds | The next load after expiry |

A Run count event updates the ring and marks saved Usage periods as old without a request.
Chat events also mark affected Settings answers as old. The next visit checks the server.
Freshness controls reuse. It does not stop a live check.
Computers still check presence every 15 seconds by default. Sign-in and data downloads keep their polls.

## Authentication

- **Web:** `auth: { kind: "cookie" }`. The Better Auth session cookie is sent with each request and with the WebSocket upgrade.
- **Desktop and mobile:** `auth: { kind: "bearer", getToken, onToken }` (`createBearerAuth(platform)` builds it from the platform token store). Sign-in stores the `set-auth-token` response header through `onToken`. Requests send `Authorization: Bearer <token>`.
- Better Auth requires an `Origin` header on auth calls. Browsers, the Tauri WebView (`tauri://localhost`), and `@better-auth/expo` send it. A Node client must add it (see `apps/web/e2e/slice.e2e.ts`).
- Trusted origins: `TRUSTED_ORIGINS` (comma separated) plus `tauri://localhost` and `duckbot://` in every mode, and `http://localhost:1420` in development.

### Desktop and mobile OAuth

The token never travels in the deep link (another app can register the same URL scheme).

1. Open `client.desktopSignInUrl(provider, state)` (`GET /api/auth/desktop/start?provider=google|github&state=&timezone=`) in the system browser. The server runs Better Auth social sign-in. It uses `timezone` (the IANA timezone of the device) only when this sign-in creates the User.
2. After sign-in the browser goes to `duckbot://auth/callback?code=<single use, 60 s>&state=<same>`. On failure: `?error=sign_in_failed&state=`.
3. Check `state`, then call `client.desktopExchange(code)` (`POST /api/auth/desktop/exchange`). The session token arrives in `set-auth-token` and goes to `onToken`. A code works once.

Only providers with configured client secrets work (`google`, `github`). Development and E2E also have a fake provider `fake` (`DESKTOP_FAKE_OAUTH_URL`).

## HTTP Routes

All paths are relative to the API origin. `:bot` is a Bot slug. The server resolves it only inside the session User's own Bots. Errors use `{ error: { code, message } }` with `code` in `bad_request`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `model_key_missing`, `rate_limited`, `internal`.

| Name | Method and path | Purpose |
| --- | --- | --- |
| `health` | `GET /api/health` | Liveness, release and minimum app versions, migrations, bindings, Web Push and Email. No auth. |
| `me` | `GET /api/me` | User, Bots, `hasModelKey`. `user.picture` is the ID of the account picture, or `null`. |
| `updateMe` | `PATCH /api/me` | Name, IANA timezone, or Theme (`light`, `dark`, `system`). `GET /api/me` returns `user.theme` (default `system`). |
| `accountPicture` | `GET /api/me/picture?id=` | The picture of the session User. An ID that is not the current picture gives `not_found`. |
| `setAccountPicture` | `PUT /api/me/picture` | Raw PNG, JPEG, or WebP bytes, 5 MB or less. The server removes the metadata and answers with the new ID. |
| `removeAccountPicture` | `DELETE /api/me/picture` | Removes the picture. |
| `getShare` | `GET /api/bots/:bot/share` | Read the link, version, Apps and copy count of a Shared Bot. |
| `changeShare` | `POST /api/bots/:bot/share` | Check for private text, publish a fixed version, or stop sharing. An update must include the current link ID and version. |
| `copyUpdate` | `PATCH /api/bots/:bot/share` | Preview the changes or accept the reviewed version. A later version needs a new review. |
| `readShare` | `GET /api/share/:id` | Read a fixed Shared Bot after sign-in. |
| `addCopy` | `POST /api/share/:id` | Send the reviewed version to add a Bot Copy. A stale version returns `409`. A closed link returns `404`. |
| `listBots` | `GET /api/bots` | Bots of the User (Phase 1: one Chief of Staff). |
| `getBot` | `GET /api/bots/:bot` | One Bot. |
| `listMessages` | `GET /api/bots/:bot/messages?thread=` | Persisted chat messages with `delivery` (`sent` or `waiting`). |
| `setReaction` | `PUT /api/bots/:bot/messages/:id/reaction` | `{ emoji }`, one emoji or `null`. The one Reaction of the User on a message of the direct chat. Starts no Turn. `listMessages` returns `reactions`. |
| `listTurns` | `GET /api/bots/:bot/turns?thread=` | Worked Traces: one per turn, with steps. `listRunTurns` sends `?run=` and gets one Run with its continuations, for `Show steps` in a Group or a Thread. |
| `listConversations` | `GET /api/conversations` | Sidebar summary of each Bot, Group, and Channel: `lastMessage` (`text`, `at`), `readAt`, `unread` (at most 100), and `needsApproval`. |
| `readConversation` | `POST /api/conversations/:kind/:id/read` | The User sees the messages up to `upTo`. Returns the new summary. The read position never moves back. |
| `wsTicket` | `POST /api/bots/:bot/ws-ticket` | Single-use WebSocket ticket (60 seconds) for bearer clients. |
| `submitGenUiForm` | `POST /api/genui/forms` | Checks a submitted OpenUI form (`{ formName, fields: { name: { value } } }`, Zod `GenUiFormSubmission`) and returns the values plus one message line the Surface sends as the User message. Never approves anything. |
| `stopRun` | `POST /api/bots/:bot/runs/:runId/stop` | Stop one working or waiting turn. |
| `pauseAll` | `POST /api/runs/pause-all` | Kill switch: stop every active turn and Run of every Bot. |
| `listApprovals` | `GET /api/bots/:bot/approvals?status=` | Approvals from the server ApprovalStore. |
| `resolveApproval` | `POST /api/bots/:bot/approvals/:id` | Approve, deny, or approve with `editedArgs`. Returns the confirmed server state. `Which account?` takes `account` (the ID of the selected App Account). A Routine card takes `choice` (the index of the selected time), and a second approval of it returns the first answer. Any other second answer is `409`. `400` says why the server refused an answer, for example a Trigger whose App is not connected. The Approval stays open. |
| `getBotSettings` | `GET /api/bots/:bot/settings` | Brain overrides, Policy, Heartbeat, Run budget, toggles. |
| `allowAppAccount` | `POST /api/bots/:bot/settings` | Give the Bot permission to use one App Account. The Policy stays the same. |
| `updateBotSettings` | `PATCH /api/bots/:bot/settings` | Heartbeat, Run budget, App, Skill, and MCP toggles. `appAccountChoices` changes only the App Accounts in it. |
| `updatePolicy` | `PATCH /api/bots/:bot/policy` | Preset or Action Class levels. `spend` and `destructive` can never be Allow (`409`). |
| `setBotBrain` | `PUT /api/bots/:bot/brain` | Per-Bot Main, Background, Backup Model and Effort. |
| `suggestions` | `GET /api/bots/:bot/suggestions?trigger=@\|/&q=` | Composer suggestions: `@` Apps, `/` Skills. |
| `listDesk` | `GET /api/desk?bot=&type=` | Desk: `Needs you` and `Done while you were away`. A Desktop app adds `desktop=1`, and the answer can have `tests` to show. |
| `getUsage` | `GET /api/usage?days=` | Usage (ADR 0009). Part 1: Runs per local day and Bot (`bots.runs`), and BYOK tokens per vendor (`bots.rows`). Part 2: Coding Agent limits (`unavailable` until M3). |
| `getOnboarding` | `GET /api/onboarding` | Onboarding step (A2 to A6, or done), chips, open card. |
| `applyOnboarding` | `POST /api/onboarding` | `choose-model`, `connect-email-calendar`, `google-sign-in`, `skip`. |
| `listSecrets` | `GET /api/vault/secrets` | Secret metadata only. Never values. |
| `saveSecret` | `POST /api/vault/secrets` | Write a Secret (or answer a card with `requestId`). The value is write-only. The Workers AI card also sends `accountId`. |
| `deleteSecret` | `DELETE /api/vault/secrets/:id` | Delete a Secret, also in Infisical. If Infisical fails, the Secret stays. `keepValue=1` removes only the row. |
| `createSecretRequest` | `POST /api/vault/requests` | Open a host-plus-header bound `request_secret` card. |
| `getSecretRequest` | `GET /api/vault/requests/:id` | Masked `request_secret` card. |
| `cancelSecretRequest` | `POST /api/vault/requests/:id/cancel` | `Not now`: cancel a card and tell the Bot. The answer is the card. If another Surface answered first, its status is that answer. |
| `getVaultStatus` | `GET /api/vault/status` | Default backend and the Infisical connection. |
| `connectInfisical` | `PUT /api/vault/infisical` | Connect Infisical (Universal Auth). The client secret is write-only. |
| `disconnectInfisical` | `DELETE /api/vault/infisical` | Delete the sign-in data without a call to Infisical. Its Secrets stay as `available: false`. |
| `setVaultDefault` | `PUT /api/vault/default` | `built-in` or `infisical` for new Secrets. |
| `getModelSlots` | `GET /api/settings/models` | Main, Background, and Backup Model Slots. |
| `setModelSlots` | `PUT /api/settings/models` | Replace Model Slots. Each vendor needs a saved Model BYOK Key. |
| `getModelCatalog` | `GET /api/settings/models/catalog` | The Model catalog that the server uses now. |
| `getModelFavorites` | `GET /api/settings/models/favorites` | The Models with a star, for the account. |
| `setModelFavorite` | `PUT /api/settings/models/favorites` | Add or remove one favorite. The answer has all favorites. |
| `listVendors` | `GET /api/settings/vendors` | Model vendors, key hints, and the slots that use them. |
| `addVendor` | `POST /api/settings/vendors` | Add a vendor. Its key goes through a `request_secret` card. |
| `updateVendor` | `PATCH /api/settings/vendors/:vendor` | Change models or base URL. |
| `addCustomProvider` | `POST /api/settings/custom-providers` | Test an OpenAI-compatible server, then save it with its key. `failed` has the field with the error. |
| `changeCustomProvider` | `PATCH /api/settings/custom-providers/:id` | Change the name, address, or key, after the same test. |
| `cancelCustomProvider` | `POST /api/settings/custom-providers/cancel` | Stop a test. |
| `removeVendor` | `DELETE /api/settings/vendors/:vendor` | Remove a vendor and its key (`409` while a slot uses it). |
| `listApps` | `GET /api/apps` | Composio BYOK: `configured`, catalog, connections. |
| `getApp` | `GET /api/apps/:toolkit` | What one App can do, by Action Class. It needs no Composio Key. |
| `refreshApps` | `POST /api/apps/refresh` | Sync connections (call after the sign-in tab closes). The first App moves Bots out of read-only. `notAdded`: Apps with a sign-in that ended after the limit of five accounts. |
| `connectApp` | `POST /api/apps/:toolkit/connect` | Sign-in link (10 minutes). Open it in the system browser. Body: none for the first account, `{ add: true }` for one more, or `{ account }` for a new sign-in. `409` at five accounts. |
| `renameAppAccount` | `PATCH /api/apps/:toolkit/accounts/:account` | Name of one account. `null`: the vendor identity is the name again. |
| `getAppAccountPauses` | `GET /api/apps/:toolkit/accounts/:account/pauses` | The Routines and Triggers that pause when this account goes. |
| `disconnectAppAccount` | `POST /api/apps/:toolkit/accounts/:account/disconnect` | Disconnect one account. Body: the `pauses` that the User saw. `409`: something else needs the account now. Show the new list. |
| `disconnectApp` | `DELETE /api/apps/:toolkit` | Disconnect all Composio accounts of one App. Each MCP account needs `disconnectAppAccount`. |
| `getAppsWebhook` | `GET /api/apps/webhook` | Trigger webhook URL. The signing secret goes in Vault as `COMPOSIO_WEBHOOK_SECRET`. |
| `composioWebhook` | `POST /api/webhooks/composio/:hookId` | Server to server (Standard Webhooks signature). Not for Surfaces. |
| `listMcpServers` | `GET /api/mcp` | Custom HTTPS MCP servers and tools. |
| `addMcpServer` | `POST /api/mcp` | Add a server and discover tools. Tools stay off until their class is confirmed. For an App of the catalog, `add: true` connects one more account, and `server` gives a new key to one account. `409` at five accounts. |
| `confirmMcpTools` | `PUT /api/mcp/:id/tools` | Confirm or clear the Action Class of each tool. |
| `refreshMcpServer` | `POST /api/mcp/:id/refresh` | Discover tools again. |
| `removeMcpServer` | `DELETE /api/mcp/:id` | Remove a server. |
| `listSkills` | `GET /api/skills` | Installed Skills with a fixed commit or upload version. |
| `listRepositorySkills` | `POST /api/skill-checks` | List the Skill folders at one GitHub commit. |
| `checkSkills` | `GET /api/skill-checks` | `updates`: newer versions of installed Skills. `missing`: Skills whose source is not on GitHub. GitHub gets at most one check for each Skill in 6 hours. |
| none | `GET /api/skill-updates` | Only `updates`, for installed apps from before `/api/skill-checks`. |
| `readSkillFile` | `GET /api/skills/:slug/file?path=` | One file of an installed Skill as plain text. |
| `reviewSkill` | `POST /api/skills/review` | Review a repository or private upload for one hour. For an upload, send `source: "upload"` with Base64 `zip` or `files` with paths and Base64 data. |
| `installSkill` | `POST /api/skills` | Install exactly the reviewed files at the pinned SHA. A review works once. `409` when the installed Skill changed after the review. `400` when the source is different (`replacesSource` of the review) and the body has no `confirmSourceChange`. |
| `reviewSkillUpdate` | `POST /api/skills/:slug/review-update` | Review the newest commit of the same branch or tag before an update. Uploads require a new upload. `404` when the source is not on GitHub. |
| `removeSkill` | `DELETE /api/skills/:slug` | Remove a Skill and its files. |
| `desktopAuthProviders` | `GET /api/auth/desktop/providers` | List the sign-in providers that Desktop can use without a session. |
| `desktopExchange` | `POST /api/auth/desktop/exchange` | Exchange a single-use OAuth code for a session (`set-auth-token`). |
| `getDeskItem` | `GET /api/desk/:id` | One Desk item (deep link from a notification). |
| `dismissDeskItem` | `POST /api/desk/:id/dismiss` | `Got it`: hide a `Done while you were away` item or a usage warning. |
| `memorySummary` | `GET /api/bots/:bot/memory` | Counts for the Memory tab, Dreaming setting, last Dreaming time. |
| `getProfile` / `setProfileEntry` | `GET` / `PUT /api/bots/:bot/memory/profile` | Profile facts. `value: null` removes one. |
| `listProposals` | `GET /api/bots/:bot/memory/proposals` | Profile Proposals from Dreaming (`?status=`). |
| `resolveProposal` | `POST /api/bots/:bot/memory/proposals/:id` | Approve or deny. Deny blocks the same proposal for 30 days. |
| `listLongTerm` | `POST /api/bots/:bot/memory/search` | Send optional search text in the JSON field `q`. |
| `addLongTerm` | `POST /api/bots/:bot/memory/long-term` | Add a long-term Memory entry. |
| `updateLongTerm` / `deleteLongTerm` | `PATCH` / `DELETE /api/bots/:bot/memory/long-term/:id` | Edit or forget one memory. |
| `memoryChangelog` | `GET /api/bots/:bot/memory/changelog` | Every Memory change, newest first (`?run=&limit=`). |
| `undoMemoryChange` | `POST /api/bots/:bot/memory/changelog/:id/undo` | One-click undo (newest open change of a memory first; else 409). |
| `activityLog` | `POST /api/bots/:bot/memory/activity` | Send optional `day` and `q` fields in the JSON body. |
| `exportMemory` | `GET /api/bots/:bot/memory/export` | `{ filename, mimeType, content }` (`?format=markdown|json`). |
| `dreamNow` | `POST /api/bots/:bot/memory/dream` | Development and E2E only (403 in production). |
| `listRoutines` | `GET /api/routines` | Routines, Triggers, and the agenda of all Bots (`?bot=&from=&to=`). Read-only: changes go through chat. |
| `getRoutine` | `GET /api/bots/:bot/routines/:id` | One Routine with recent Runs and Missed Runs. |
| `runRoutineNow` | `POST /api/bots/:bot/routines/:id/run` | Start a Routine now (counts against the daily Run budget). |
| `resolveMissedRun` | `POST /api/bots/:bot/missed-runs/:id` | Missed Run card: `{ action: "run" | "skip" }`. |
| `listRuns` | `GET /api/bots/:bot/runs` | Run records (`?routine=&limit=`). |
| `listTasks` | `GET /api/tasks` | Tasks of all Bots (`?bot=&status=&label=`). M7: the Kanban board reads this list. |
| `getNotificationSettings` / `updateNotificationSettings` | `GET` / `PUT /api/settings/notifications` | Settings > Notifications, with the quiet hours. `quietNow`: the server is in the range now. |
| `sendTestNotification` | `POST /api/notifications/send-test` | One notification to each device that is on. `sent`, `closed` (Desktops that are not open), and `failed`. `409` with `Nothing`, `429` after 5 tests in 10 minutes. |
| `vapidKey` | `GET /api/notifications/vapid-key` | Web Push public key (`null` when push is off). |
| `listDevices` | `GET /api/devices` | `Where you're logged in`: this device first, then the last used one. No token. |
| `logOutDevice` / `logOutOtherDevices` | `DELETE /api/devices/:id`, `DELETE /api/devices` | End one other session, or all others. `403` (`confirm_sign_in`) if the sign-in is more than one day old. |
| `nameDevice` | `PUT /api/devices/current` | The Desktop and Android apps send their name at the start (`Platform.thisDevice?`). |
| `savePushSubscription` / `removePushSubscription` | `POST` / `DELETE /api/notifications/subscriptions` | This browser's Web Push subscription. |
| `registerDevice` / `removeDevice` | `POST` / `DELETE /api/notifications/devices` | Mobile FCM token. The answer has the switch of the phone (`enabled`). |
| `listNotificationDevices` | `GET /api/notifications/devices` | Settings > Notifications > `Devices`: this one first. No push address and no token. |
| `reportNotificationDevice` | `PUT /api/notifications/devices/current` | This device reports its state: the switch of a Desktop, or that it blocks notifications. The server keeps its own state, unless `changed` is set. |
| `switchNotificationDevice` | `PUT /api/notifications/devices/:id` | Turn one device on or off. `404` when it left the list, `409` when it blocks notifications. |

Keep search text out of URLs. Earlier clients use GET for `/memory/long-term` and `/memory/activity`.
The [compatibility period](../../docs/architecture/cloudflare.md#memory-search-privacy) ends on 1 July 2027.

M3 (Desktops, Computer, Coding Agents). Wire protocol of the Desktop daemon: `docs/architecture/bridge-protocol.md`.

| Client method | Route | Purpose |
|---|---|---|
| `getComputers` | `GET /api/computers` | Desktops (presence, detected Coding Agents, read-only folders) and the Computer (`?refresh=1` asks Instabox now). |
| `screen` | `PUT /api/computers` | Use `issue`, `connect`, `frame`, or `disconnect` for the synthetic View only test. Keep grants and session keys in request bodies. Never save pictures or keys in the client cache. |
| `computerAction` | `POST /api/computers` | Use `create`, `wake`, `pause`, or `detect` in `action`. Use `{ action: "attach", machine: "<name-or-id>" }` to link an existing Computer. For a Coding Agent switch, send `{ action: "agent", id, agent, enabled }`. Use the Desktop or Computer ID. Use `{ action: "add-agent", id, agent }` for an installed Coding Agent in `availableAgents`. Use `remove-agent` with the same fields to remove it from Duck Bot. To unlink a Computer, send `{ action: "remove", account, computerId }`. Its Runs stop. Its files stay at Instabox. For `add-folder`, `folder`, or `remove-folder`, send `account`, `computerId`, `folderRevision`, and `folder`. Changes and removals also need `folderId`. For a change, send the old path in `previous`. Refresh Computers after a conflict. |
| `editComputer` | `PATCH /api/computers` | Save the name and color of a Desktop or Computer. Use `kind`, `id`, `name`, and `color`. |
| `listDesktops` / `getDesktop` | `GET /api/desktops`, `GET /api/desktops/:desktopId` | Paired Desktops. |
| `autoPairDesktop` | `POST /api/desktops` | Automatic Pairing from a signed-in Desktop (bearer). `201`, or `200` for a key that is already paired. |
| `startDesktopPairing` / `pollDesktopPairing` | `POST /api/desktops/pairing`, `GET /api/desktops/pairing/:pairingId` | Daemon side, no auth: show a code, poll for `pending` / `paired` / `expired`. |
| `confirmDesktopPairing` | `POST /api/desktops/pairing/confirm` | Web confirms the code. Errors `invalid_code` (400), `expired_code` (410), `rate_limited` (429, 5 wrong codes in 10 minutes). |
| `detectDesktopAgents` | `POST /api/desktops/:desktopId/detect` | Install and sign-in state of Claude Code, Codex, `agy`. Login tokens are never read. |
| `revokeDesktop` | `DELETE /api/desktops/:desktopId` | Unpair. The relay closes the socket (4403) and refuses reconnects. Each Bot stops its Runs on this Desktop and closes their pending Approvals. |
| `listCodingRuns` / `startCodingRun` | `GET` / `POST /api/bots/:bot/coding-runs` | Coding Agent Runs. Every Run records agent, auth source, Desktop or Computer, worktree, branch. |
| `getCodingRun` | `GET /api/bots/:bot/coding-runs/:id` | One Run with stored (redacted) output. |
| `stopCodingRun` | `POST /api/bots/:bot/coding-runs/:id/stop` | Stop one Run (within 5 seconds). `POST /api/runs/pause-all` stops every Run. |
| `sendCodingInput` | `POST /api/bots/:bot/coding-runs/:id/input` | Follow-up message to an interactive Desktop Run. |

M5 (Multi-Bot) and M6 (Group and Channel). Group and Channel ids come from the session: the server finds the Group or Channel in D1 for the signed-in User before it calls the Durable Object (`GroupDO` / `ChannelDO`, name `${userId}:${id}`).

| Client method | Route | Purpose |
|---|---|---|
| `createBot` | `POST /api/bots` | New specialist Bot (`name`, `description`, `instructions`, `character`). It starts read-only. `201`. The number of Bots has no limit. |
| `updateBot` | `PATCH /api/bots/:bot` | Name, description, instructions, character. |
| `deleteBot` | `DELETE /api/bots/:bot` | Delete the Bot and all its private data. `200 deleted`, or `202 deleting` when a step failed: send it again, or wait. `?id=` is the id of the Bot that the User saw (`404` if a different Bot has this address). The Chief of Staff cannot be deleted (`409`). |
| `exportBot` | `GET /api/bots/:bot/export` | `{ filename, mimeType, content }`: one Markdown file with the chats and the Memory, without Secret values. |
| `pauseBot` | `POST /api/bots/:bot/pause` | `{ paused }`. A paused Bot starts no turn, Routine, Heartbeat, or Handoff. |
| `listDelegations` | `GET /api/bots/:bot/delegations` | Handoffs that this Bot started (`delegate_task`, `message_bot`), newest first. |
| `delegationAction` | `POST /api/bots/:bot/delegations/:id` | Handoff `{ action: "pause" }` or `{ action: "reassign", bot }`. |
| `shareLongTerm` | `PATCH /api/bots/:bot/memory/long-term/:id` | `{ shared: true }` copies one Long-term Memory to every Bot. Profile is always shared. |
| `listGroups` / `createGroup` | `GET` / `POST /api/groups` | Groups. A Group has two or more Bots, a lead, a Responder Mode, and a Round Limit. |
| `getGroup` / `updateGroup` / `deleteGroup` | `GET` / `PATCH` / `DELETE /api/groups/:group` | Rename, members, lead, Responder Mode (`lead`, `auto`, `all`, `mention`), Round Limit (1 to 20), archive. An archive stops the work for this Group, also the work that a Bot handed to another Bot. Each new message then returns `409`. A deletion [stops the work first](../../docs/architecture/cloudflare.md#group-and-channel-deletion). |
| `groupState` | `GET /api/groups/:group/state` | Messages, round count, `roundLimitReached`, working Bots, and the Bots that reply next. After a deletion that failed at its last step, the Group is empty and archived. |
| `uploadGroupFile` / `groupFile` / `removeGroupFile` | `POST` / `GET` / `DELETE /api/groups/:group/attachments` | Files of a Group. Use `uploadChatFile`, `chatFile`, and `removeChatFile` with `group:<id>` in place of the Bot. |
| `postGroupMessage` | `POST /api/groups/:group/messages` | A User message with text, up to four `attachments`, or both, and an optional `quote`. A file that is not in this Group returns `400`. It is saved before the answer. `409` when the Group is archived. See [idempotency key](#idempotency-key). |
| `setGroupReaction` | `PUT /api/groups/:group/messages/:id/reaction` | `{ emoji }`: the one reaction of the User on a message. `null` removes it. It wakes no Bot. `400` when it is not one emoji, `404` when the message is not in this Group, `409` when the Group is archived. |
| `continueGroup` / `summarizeGroup` | `POST /api/groups/:group/continue`, `POST /api/groups/:group/summary` | Round Limit card: `Continue` (3 more rounds) and `Request summary` (the lead answers). |
| `groupWsTicket` | `POST /api/groups/:group/ws-ticket` | Ticket for bearer clients. |
| `listChannels` / `createChannel` | `GET` / `POST /api/channels` | Channels (`#slug`). The Chief of Staff posts the welcome Thread. |
| `getChannel` / `updateChannel` / `deleteChannel` | `GET` / `PATCH` / `DELETE /api/channels/:channel` | Rename, description, members, archive. A new name keeps the address (`slug`) of the Channel. An archive stops the work and new posts, as in a Group. A deletion stops the work first. |
| `channelState` | `GET /api/channels/:channel/state` | Opening messages with Reply Summary and labels, working Bots. After a deletion that failed at its last step, the Channel is empty and archived. |
| `uploadChannelFile` / `channelFile` / `removeChannelFile` | `POST` / `GET` / `DELETE /api/channels/:channel/attachments` | Files of a Channel and its Threads. Use the same methods with `channel:<slug>`. |
| `postThread` / `getThread` | `POST /api/channels/:channel/threads`, `GET /api/channels/:channel/threads/:thread` | New Thread (Markdown, `key=value` labels, up to four `attachments` of this Channel). One Thread with its replies. `postThread` accepts an [idempotency key](#idempotency-key). |
| `postReply` | `POST /api/channels/:channel/threads/:thread/replies` | A User reply, also with `attachments` and a `quote` from the same Thread. It is saved before the answer. Accepts an [idempotency key](#idempotency-key). |
| `setChannelReaction` | `PUT /api/channels/:channel/messages/:id/reaction` | As `setGroupReaction`, for an opening message or a reply. |
| `setThreadLabels` | `PUT /api/channels/:channel/threads/:thread/labels` | Labels. A change fires the `label-change` Channel Trigger. |
| `continueThread` | `POST /api/channels/:channel/threads/:thread/continue` | Round Limit notice in a Thread. |
| `setChannelSubscriptions` | `PUT /api/channels/:channel/members/:member/subscriptions` | Channel Triggers a Bot wakes on: `new-thread`, `label-change`, `task-ready`. |
| `channelWsTicket` | `POST /api/channels/:channel/ws-ticket` | Ticket for bearer clients. |
| `listReports` / `getReport` / `revokeReport` | `GET /api/reports`, `GET /api/reports/:id`, `DELETE /api/reports/:id` | Static read-only Reports on R2. Revoke turns the link off and deletes the page. |

#### Idempotency key

`postGroupMessage`, `postThread`, `postReply`, and `linkTaskThread` accept an optional `idempotencyKey` (8 to 64 letters, digits, `_`, or `-`). The client makes one key for each message and sends it again with each retry. The Durable Object stores the key with the message.

- A second request with the same key, the same text, the same files, and the same quote succeeds. It saves no message and wakes no Bot.
- The same key with another text, other files, another quote, or another Thread returns `409`.

M7 (Kanban and MCP Control Plane). Tasks stay in the Durable Object of their Bot. The server finds a Task by its id across the Bots of the User. The Bot that owns the Task applies the Lease rules, so one claim wins and the others get `409`.

| Client method | Route | Purpose |
|---|---|---|
| `createTask` | `POST /api/tasks` | `{ bot, title, notes?, status?, detail?, labels?, dependsOn?, link? }`. `201`. Origin is the User. |
| `getTask` / `updateTask` | `GET` / `PATCH /api/tasks/:task` | Task detail. `PATCH` changes title, notes, detail, link, labels, and dependencies (`dependsOn` can name Tasks of other Bots). |
| `moveTask` | `POST /api/tasks/:task/move` | Kanban drag `{ status }`. The User can always move a Task. `todo` and `done` end the Lease. A wrong move (for example `done` to `in_progress`) is `409`. |
| `releaseTask` | `POST /api/tasks/:task/release` | End the Lease. The Task goes back to `todo`, also from `blocked`. |
| `linkTaskThread` / `unlinkTaskThread` | `PUT` / `DELETE /api/tasks/:task/thread` | `{ channel, threadId?, idempotencyKey? }`. Without `threadId`, the server starts a Thread with a Task card. If the Task has a Thread, the server returns the Task and starts no Thread. Linking wakes no Bot. |
| `listAgents` / `revokeAgent` | `GET /api/control-plane/agents`, `DELETE /api/control-plane/agents/:clientId` | Coding Agents with access. Remove deletes the consent and tokens; `/mcp` refuses the agent at once. |
| `consentInfo` / `decideConsent` | `GET` / `POST /api/control-plane/consent` | Consent screen (`/oauth/consent`): agent name, one line per scope, and the `never` line. `POST { accept, oauthQuery, scope? }` returns `{ url }` (the agent's redirect with a code or `error=access_denied`). `scope` narrows the grant. |

Lease rules (`packages/domain/src/task.ts`):

- A Bot or an agent that claims a Task holds a Lease for 1 to 240 minutes (default 30). The holder can claim again to renew. Another holder gets `409` ("Task is leased by …").
- A Bot or an agent cannot claim a Task while its dependencies are not `done` (`409`). A dependency that was deleted with its Bot blocks nothing.
- When a Lease expires, the Task goes back to `todo`. The owning Bot sets an alarm at the expiry time.
- When a Task goes back to `todo`, or its last dependency becomes `done`, the linked Channel Thread gets a `Task ready` post and fires the `task-ready` Channel Trigger.

MCP Control Plane (`POST /mcp`, MCP Streamable HTTP; stateless 2025 clients also work):

- OAuth 2.1 with Better Auth `@better-auth/mcp`: Dynamic Client Registration, authorization code with PKCE, a consent screen, and JWT access tokens bound to the resource `<origin>/mcp` (1 hour). Discovery: `/.well-known/oauth-protected-resource/mcp` and `/.well-known/oauth-authorization-server/api/auth`. A request without a token gets `401` with `WWW-Authenticate: Bearer resource_metadata=…`.
- Scopes and tools: `tasks:read` (`list_tasks`, `get_task`), `tasks:write` (`claim_task`, `update_task`, `release_task`), `channels:post` (`list_channels`, `post_to_channel`), `bots:message` (`list_bots`, `message_bot`), and `offline_access`. An agent sees and can call only the tools of its granted scopes.
- Never: no tool resolves Approvals, reads Secrets, changes Policy, or deletes Bots or Memory. `assertControlPlaneTool` refuses such a tool name.
- An agent post in a Channel is a User post that starts with `From <agent>:`. `message_bot` starts a Bot run in the background; the answer appears in Duck Bot, not in the tool result.
- Logs keep the tool name and the outcome only.

`GET /api/r/:token` serves a report page without auth (strict CSP, `noindex`). A revoked or unknown token is `404`. Only a SHA-256 hash of the token is stored.

`GET /api/bots/:bot/suggestions?trigger=@` lists the other Bots first (`kind: "bot"`, with `character`), then Apps.

`GET /api/desktops/:desktopId/relay` is the daemon WebSocket (device key handshake, no cookies). `PUT /api/dev/vendor-policy/:agent` `{ blocked }` exists in development and E2E only (404 in production); production changes the KV key `vendor-policy:<agent>` with `cf`. A missing key uses the launch defaults. An invalid value or a failed KV read blocks that Coding Agent.

M8 Email Surface:

- `getEmailSettings` (`GET /api/email`) returns `EmailSettingsView`: `configured`, `domain`, `handle`, one `addresses[]` row per Bot (`<bot>.<handle>@<domain>`), `allowedSenders` (the account email first, always allowed), `accountEmail`, `dailyLimitReached`, `provider`. The first call creates the handle from the account email.
- `updateEmailSettings` (`PATCH /api/email`) takes `{ handle?, allowedSenders? }`. A taken handle is `409`.
- Inbound mail goes to the Worker `email()` handler (one Email Routing catch-all rule). Mail from a sender that is not allowed, or that fails authentication, is rejected. Mail passes when DMARC passes, or when SPF or DKIM passes for the domain of the `From` address. An allowed email starts an `email` Surface Run in a new Bot thread (or the same thread for a reply, by `In-Reply-To`/`References`). The Run reports on Desk.
- The Bot answers with the `send_email` tool (Action Class `send`, always the send-preview card: `Send`, `Edit` (sends `editedArgs`), `Deny`). From an Email Run thread, an email to the same sender is a reply on that email thread. On `E_DAILY_LIMIT_EXCEEDED` nothing is sent, `dailyLimitReached` is `true` until UTC midnight, and the card shows `Daily email limit reached` with Send disabled.
- `GET`/`POST /api/dev/email` (development and E2E only, `403` in production): `GET` returns `{ outbox, dailyLimit }` of the fake sender (`EMAIL_PROVIDER=fake`). `POST { dailyLimit?, reset? }` simulates a full daily quota or empties the outbox.

Better Auth endpoints live under `/api/auth/*` (`AUTH_PATHS`). `GET /api/auth/desktop/start` and `GET /api/auth/desktop/finish` are browser redirects, not JSON routes.

## Hooks

`useMe`, `useUpdateMe`, `useAccountPicture`, `useSetAccountPicture`, `useBots`, `useConversations` (refreshes every 15 s while the page is visible), `useMarkConversationRead(kind, id, seenAt)`, `useMessages`, `useTurns`, `useStopRun`, `usePauseAll`, `useApprovals`, `useResolveApproval`, `useBotSettings`, `useUpdateBotSettings`, `useUpdatePolicy`, `useSetBotBrain`, `useSuggestions`, `useDesk`, `useUsage`, `useOnboarding`, `useApplyOnboarding`, `useSecrets`, `useSaveSecret`, `useDeleteSecret`, `useSecretRequest`, `useCreateSecretRequest`, `useCancelSecretRequest`, `useVaultStatus`, `useConnectInfisical`, `useDisconnectInfisical`, `useSetVaultDefault`, `useModelSlots`, `useSetModelSlots`, `useModelCatalog` (the snapshot until the server answers), `useModelFavorites`, `useSetModelFavorite`, `useVendors`, `useAddVendor`, `useUpdateVendor`, `useRemoveVendor`, `useApps`, `useConnectApp`, `useRenameAppAccount`, `useRefreshApps`, `useDisconnectApp`, `useAppsWebhook`, `useMcpServers`, `useAddMcpServer`, `useConfirmMcpTools`, `useRefreshMcpServer`, `useRemoveMcpServer`, `useSkills`, `useReviewSkill`, `useReviewSkillUpdate`, `useInstallSkill`, `useRemoveSkill`, `useSignUp`, `useSignIn`, `useSignOut`.

M2: `useDeskItem`, `useDismissDeskItem`, `useResolveDeskApproval`, `useResolveMissedRun`, `useMemorySummary`, `useProfile`, `useSetProfileEntry`, `useProfileProposals`, `useResolveProposal`, `useLongTermMemory`, `useAddLongTerm`, `useUpdateLongTerm`, `useDeleteLongTerm`, `useMemoryChangelog`, `useUndoMemoryChange`, `useActivityLog`, `useExportMemory`, `useDreamNow`, `useRoutines`, `useRoutine`, `useRunRoutineNow`, `useRuns`, `useTasks`, `useNotificationSettings`, `useUpdateNotificationSettings`, `useNotificationDevices`, `useSwitchNotificationDevice`, `useSendTestNotification`, `usePushDevice` (this browser: `permission`, `register`, `enable`, `disable`), `useNotificationPrompt(needsYouCount)` (D7: ask only when the first `Needs you` item arrives, never at sign-up), `useLiveNotifications(store, onNotify)` (toast on web, `usePlatform().notify` on Desktop).

Platform: `Platform.push?` (web only) subscribes this browser to Web Push with the service worker `PUSH_SERVICE_WORKER_PATH` (`/push-sw.js`). The worker shows `Needs you` notifications and answers Approve/Deny on approval pushes by calling `POST /api/bots/:bot/approvals/:id` with the session cookie.

Each User can link one Computer. The User must save the Instabox BYOK Key in Vault as `INSTABOX_API_KEY`.
New Computers pause after 30 minutes of inactivity. Duck Bot keeps the current settings when you link an existing Computer.
Linking does not start the Computer. A Run can start it later.

M3: `useComputers` (polls presence every 15 s), `useComputerAction`, `useConfirmPairing`, `useRevokeDesktop`, `useDetectDesktopAgents`, `useCodingRuns`, `useCodingRun`, `useStartCodingRun`, `useStopCodingRun`, `useLiveCodingRun(bot, runId, store)` (stored output plus live `duckbot.coding-output` chunks, in `seq` order).

Group, Channel, and Thread history uses the same `page` values as direct chat.
Use `latest`, `before:<seq>`, `after:<seq>`, or `around:<id>` to get up to 50 messages.
A Channel can use the Thread ID or its opening message ID.
The client gets the Group or Channel settings once when it opens the conversation.
If the client omits `page`, the server returns the full state.

The Group and Channel sockets send the previous position and the new position with each change.
Each Surface ignores duplicate positions and replaces messages by ID.
A gap, an unknown Duck Bot change, or more than 99 changed messages starts a new load.
A ping response keeps the older pages and the reading position.
The client keeps former members for author names and avatars.
When a Run uses a Handoff tool, the client refreshes the Handoffs of that Bot.
The Sidebar gets the saved summary after the server removes Secret values.

M5/M6: `useCreateBot`, `useUpdateBot`, `useDeleteBot`, `usePauseBot`, `useOpenHandoffs(bots, workKey)`, `useDelegationAction`, `useShareLongTerm`, `useGroups`, `useGroupState`, `useCreateGroup`, `useUpdateGroup`, `useDeleteGroup`, `usePostGroupMessage`, `useGroupRoundActions` (`continueRounds`, `requestSummary`), `useChannels`, `useChannelState`, `useThread(channel, thread | null)`, `useCreateChannel`, `useUpdateChannel`, `useDeleteChannel`, `usePostThread`, `usePostReply`, `useSetThreadLabels`, `useContinueThread`, `useSetChannelSubscriptions`, `useReports`, `useRevokeReport`, `useSurfaceLive(kind, key)` (checks the position on connection and reconnects after 2 s).

The screen shows pending Task changes, Desk dismissals and new Bot, Group and Channel names.
Each pending change applies to the latest server data. A refusal removes only that change.
Group and Channel messages include the User message key. The outbox uses this key to match a live message to a send.

The Tasks page checks every 10 seconds while a Task has the `in_progress` status. Otherwise, it checks every minute. A hidden page stops these checks.

M7: `useTasks(query, { poll? })` (`label` filter), `useTask(task | null)`, `useCreateTask`, `useMoveTask` (moves the card at once and rolls back when the server refuses), `useUpdateTask`, `useReleaseTask`, `useLinkTaskThread`, `useUnlinkTaskThread`, `useAgents`, `useRevokeAgent`, `useConsentInfo`, `useDecideConsent`. Helper: `signedOAuthQuery(search)` (the signed query of a sign-in or consent page; the client `signInEmail` with `oauthQuery` continues an agent's authorization and returns `{ url }`).

M23: `useDeleteBot({ onDone, onFailed })` (`onDone` gets `deleted` or `deleting`; only `deleted` is success), `useExportBot`, `useRefreshBots`, `useWork(bot, { enabled, refreshMs })`.

M8: `useEmailSettings({ enabled? })`, `useUpdateEmailSettings`. Theme: `useUpdateMe` with `{ theme }`. `FeaturesRoot` applies the stored Theme through `Platform.applyTheme?(choice)` (web and Desktop: `createDocumentTheme()` toggles `.dark`, `color-scheme`, and `data-theme`, and follows `prefers-color-scheme` under `system`; Desktop also sets the native window theme; mobile: `Uniwind.setTheme`). The last choice is cached in storage key `duckbot.theme` so the first paint is right.

Platform (M8 Desktop): `NotificationInput.approval?: { deskItemId, bot }` asks for a native notification with Approve and Deny (macOS). `NotificationInput.deskItemId` is the item that a click opens. `Platform.onNotificationAction?(handler)` delivers `{ deskItemId, bot, action: "approve" | "deny" | "open" }`. The app calls `answerNotificationAction`, which resolves through `POST /api/bots/:bot/approvals/:id`; a second answer is `already-answered`.

Use `useLiveState(store)`, `useActiveTurn(store, threadId)`, and `useLiveInvalidation` for live data.
Pass each parsed Bot event to `applyChatChange`.
Each `change` has the previous position and the new position.
The client updates messages and Turns by ID only when the previous position matches.
It ignores older changes and loads each list with a gap again.

## Live Call

`POST /api/bots/:bot/live` returns a short-lived OpenAI credential. Use `ApiClient.liveToken` outside the query cache.
`PUT /api/bots/:bot/live` saves the words of one completed call. It starts no Run.

## Chat WebSocket

`GET /api/bots/:bot/ws` upgrades to a socket on the Bot's `BotAgent` Durable Object. Web uses the cookie. Bearer clients append `?ticket=` from `wsTicket`. A ticket works once.

Frames use the `@tanstack/ai` WebSocket encoding, so `webSocket()` from `@tanstack/ai-client` works unchanged (`client.chatConnection(bot)`). The full protocol is in the header of `ws.ts`.

- **Client to server:**
  - `RunFrame`: an AG-UI `RunAgentInput`. The server uses only the newest user message. History comes from DO SQLite.
    - The `runId` is the idempotency key of the message. The server saves the message with the id `userMessageId(runId)`. The same `runId` again saves nothing and starts nothing. It returns `duckbot.thread-updated` with that id.
    - A message that is too long returns `RUN_ERROR` with the code `bad_request` and its `runId`.
    - A message sent while a turn works is a steer: it is stored as `waiting` (the UI shows `Waiting…`) and the Bot reads it before its next step (`duckbot.steer-read`). There is no queue.
    - `resume` answers Approvals (useChat `resolveInterrupts`). The ApprovalStore confirms first; the run then continues once.
    - `forwardedProps: retryForwardedProps()` replaces the last Bot reply. `editForwardedProps(messageId)` changes the last User message. Both are refused (`duckbot.error`) while a turn works.
    - `forwardedProps.duckbotQuote` is the **Quote** of the message. The server saves it with the message. An edit without it removes the Quote.
    - A new message while a turn waits on Approvals denies those Approvals and stops that turn.
  - `AbortFrame`: `{ "type": "abort", "runId" }` stops the turn.
  - `SyncFrame`: `{ "type": "duckbot.sync", "runId", "afterSeq" }` replays the buffered chunks of an active turn (after reconnect or on a second Surface).
- **Server to client:**
  - AG-UI chunks (`RUN_STARTED`, `TEXT_MESSAGE_CONTENT`, `TOOL_CALL_*`, `RUN_FINISHED` with `outcome.interrupts`, `RUN_ERROR`, ...) go to the socket that started the run. Secret values are redacted before a chunk leaves the DO.
  - `CUSTOM` chunks named `duckbot.*` (`DUCKBOT_EVENTS`) go to every socket of the Bot:

| Event | Value |
| --- | --- |
| `duckbot.hello` | `{ activeTurns }`, once on connect. Send a `SyncFrame` for each. |
| `duckbot.thread-updated` | `{ threadId, messageId, removed?, change? }`. Use the saved message in `change`. Otherwise, load the messages again. After Retry or Edit, `removed` has the ids of the deleted replies and their Turns: hide them at once. |
| `duckbot.reaction-updated` | `{ threadId, messageId, reactions }`. The Reactions of one message changed. Refetch `listMessages`. |
| `duckbot.turn-status` | `{ runId, threadId, status, step, failedSteps, origin, problem?, change?, ... }`. The final change includes the stored Turn and its reply. `status`: `working`, `waiting`, `done`, `stopped`, `failed`. `problem`: what the User must repair (a Model key, or the sign-in of an App), or `model_server` for a problem of the server. |
| `duckbot.work-step` | `{ threadId, step }`. One Worked Trace step (labels only, never thinking text). |
| `duckbot.approval-updated` | `{ approvalId, status, runId }`. Show "Approved" only after this event. |
| `duckbot.secret-requested` | `{ requestId, runId }`. Show the masked card. |
| `duckbot.secret-updated` | `{ requestId }`. The User answered the card on a Surface. Refetch `getSecretRequest`. |
| `duckbot.run-chunk` | `{ runId, seq, chunk }`. A run of another socket, or a replay. |
| `duckbot.steer` | `{ threadId, runId, messageId, delivery: "waiting" }`. |
| `duckbot.steer-read` | `{ threadId, runId, messageIds }`. Drop `Waiting…`. |
| `duckbot.error` | `{ runId, code, message }`. A refused frame. |
| `duckbot.desk-updated` | `{ deskItemId }`. A Desk item was added or changed; refetch Desk. |
| `duckbot.notification` | `{ kind, title, body, deskItemId, botId }`. Show a toast (web and mobile). Desktop reads Desk on connection and on each relay alert (`useDesktopDesk`). Without a live connection it checks every 30 seconds. Fixed sentences only: never chat text, Memory, or Secret values. |
| `duckbot.coding-output` | `{ runId, threadId, seq, type, text, tool, at }`. Live Coding Agent Run output, redacted of Secret values (M3). |
| `duckbot.coding-run` | `{ run: CodingRun }`. A Coding Agent, terminal, or Skill script Run was created or changed (M3). |

| `duckbot.turn-status` (M5) | Also carries `actor` (`{ botId, slug, name, character, delegationId }`) on a Handoff Worked Trace (run id `dlg_…`). |

### Group and Channel sockets

`GET /api/groups/:group/ws` and `GET /api/channels/:channel/ws` upgrade to the `GroupDO` or `ChannelDO`. Web uses the cookie; bearer clients append `?ticket=` from `groupWsTicket` or `channelWsTicket` (a ticket works for that one Group or Channel). The server sends only `CUSTOM` frames:

| Event | Value |
| --- | --- |
| `duckbot.group-updated` | The change contains the Group, changed messages, working Bots, and round state. |
| `duckbot.channel-updated` | The change contains the Channel, working Bots, affected Reply Summaries, and changed replies. |
| `duckbot.conversation-updated` | `{ kind, id, read?, summary? }`. Apply the redacted conversation summary or the read position. Load the list again if both are absent. |

`RUN_ERROR` with `code: "model_key_missing"` means the User has no Main Model or Model BYOK Key.

## Echo Model (development and E2E)

With `ECHO_MODEL=on` (never in production), a Model Slot with model id `duckbot-echo` (any vendor, no key needed) uses a deterministic Model. Probes: `/tool <name> [json]`, `/read`, `/send <to> [text]` (send), `/delete <id>` (destructive), `/fail` (error badge), `/slowstep [s]` (steer and Stop), `/secret <NAME> [host]` (request_secret card), `/canary <NAME> [host]` (redaction), `/app <query>`, `/useapp <SLUG> [json]`, `/memory <text>` (`remember`), `/think <text>`, `/loop` (loop guard). Any other text answers `Echo: <text>`. Dreaming prompts (`Dreaming review …`) get a deterministic plan: each User message that says remember, prefer, always, never, or "I like" becomes one Long-term Memory, and "my name is X" becomes a Profile Proposal. Chat tools for M2: `/tool create_routine {"title":…,"prompt":…,"schedule":"0 7 * * 1-5"}`, `/tool create_task {"title":…}`, `/tool create_trigger {…}`. M3: `/tool coding_agent {"agent":"claude-code","task":…}`, `/tool terminal {"command":…}`. M5: `/tool delegate_task {"bot":"research-bot","task":…}`, `/tool message_bot {…}`, `/tool list_bots {}`, `/tool post_to_channel {"channel":…,"markdown":…}`, `/tool publish_report {"title":…,"markdown":…}`. M8: an Email Run body (`Email from …`) uses its first `/probe` line, for example `/tool send_email {"to":…,"subject":…,"body":…}`. A prompt that starts with `Group routing` (M6 `auto` mode) answers with the Bots named in the message, else the first Bot. See `packages/harness/src/turn/echo-model.ts`.
