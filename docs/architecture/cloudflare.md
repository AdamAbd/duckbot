# Cloudflare Architecture

Duck Bot runs its entire cloud backend on Cloudflare. Every Bot stays always-on inside a Durable Object, while heavy or local work runs on a machine owned by the User ([ADR 0001](../adr/0001-bot-durable-object-schedules-computer-executes.md)).

## Installation boundaries

The [installation settings](../../apps/web/AGENTS.md#installation-settings) select a Worker, D1, KV, R2 and an optional Vectorize index.
Each Worker binds its five Durable Object classes to itself.
Without Vectorize, each BotAgent searches its own SQLite index.
Only the original Worker can use the operator's optional Firebase Cloud Messaging identity.

## Durable Object calls

Use `agentStub` with a name from the session and the records of the User.
It calls `getByName` and sends no separate start request.
Each public RPC method must use native `async`.
Agents 0.37 starts the object before it runs that method.
Concurrent calls wait for the same start. A failed start stops the call.
Do not retry an action that can occur two times.

## Topology

```mermaid
flowchart LR
  subgraph Clients
    W[Web]
    D[Desktop Tauri]
    M[Mobile Expo]
  end
  subgraph Worker["Worker: apps/web"]
    API[TanStack Start<br/>SSR + API]
    BOT[(BotAgent DO<br/>1 per Bot)]
    HUB[(UserHub DO<br/>1 per User)]
    REL[(DesktopRelay DO<br/>1 per User)]
    GRP[(GroupDO / ChannelDO<br/>Phase 2)]
  end
  W & M -->|HTTP + WS| API
  D -->|HTTP + WS| API
  D -->|Outbound WS| REL
  API --> BOT & HUB
  BOT --> REL
  BOT --> GW[AI Gateway] --> P[Model Vendor<br/>BYOK]
  BOT --> CMP[Composio API]
  BOT --> IB[Instabox API<br/>Computer]
  BOT --> VEC[(Vectorize)]
  API & BOT & HUB --> D1[(D1)]
  API & BOT --> KV[(KV Policy Flags)]
  BOT --> R2[(R2)]
  HUB --> SS[Secrets Store]
  HUB --> INF[User Infisical]
```

## Service Usage

| Service | Purpose | Phase |
|---|---|---|
| **Workers** | TanStack Start (SSR and HTTP/WebSocket API); one Worker in M1 | 1 |
| **Durable Objects (SQLite)** | `BotAgent`, `UserHub`, `DesktopRelay`; Phase 2 adds `GroupDO` and `ChannelDO` | 1, 2 |
| **Agents SDK (`agents` 0.35.x)** | Base `Agent` class as DO host: `schedule()`, `queue()`, SQLite, and WebSocket Hibernation (not experimental `@cloudflare/think`) | 1 |
| **D1** + Drizzle ORM | Cross-entity directory and auth tables (see Data Placement) | 1 |
| **R2** | Skill files (commit-SHA pinned), attachments, account pictures, data downloads, and Activity Log archives | 1 |
| **KV** | Coding Agent vendor policy and feature flags for zero-deploy kill switches ([ADR 0005](../adr/0005-scheduled-coding-agents-cloud-scheduler.md)). The last valid remote [Model catalog](./harness.md) | 1 |
| **Vectorize** | Vector recall for Long-term Memory (up to 1,536 dimensions, 20M vectors per index) | 1 |
| **AI Gateway** | Route per-request BYOK Keys to vendors ([paths](./harness.md)). For a gateway with authentication, the operator sets the Secret `AI_GATEWAY_TOKEN`. Duck Bot sends it as `cf-aig-authorization`, and only to `AI_GATEWAY_URL`. The gateway does caching, rate limiting, and logging of metadata only (each request sends `cf-aig-collect-log-payload: false`, so the gateway does not store prompts or replies; logs are stored in Workers Logs when the account creates its first gateway on or after September 24, 2026; older accounts use Legacy Logs) | 1 |
| **Secrets Store** | Store the master encryption key for built-in Vault only (never per-User keys, to stay under the 100-secret account limit) | 1 |
| **Workers Logs, Traces, and Issues** | Worker and DO logs (`50 GB` included on Paid), traces, native Issues (`observability.issues.enabled: true`), and threshold monitors; Better Stack stays Free tier for external uptime and status page only | 1 |
| **Email Routing / Email Workers** | Inbound email to Bots (unlimited inbound) | 2 |
| **Email Service (Sending)** | Outbound email from the Duck Bot domain (Beta, strict daily cap; fallback BYOK Resend). After [M47](../roadmap/phase-3-email.md), Bots use the Cloudflare or Resend account of the User ([ADR 0016](../adr/0016-email-for-bots-byok.md)) | 2 |
| **Workflows and Queues** | Evaluate in Phase 2 for multi-step work beyond 15 minutes (cross-Bot Dreaming) and push, email, or Trigger fan-out | 2 |

**Intentionally unused in Phase 1:**

- **Workers Scheduled Triggers:** `BotAgent` DO owns all Routine schedules so per-User IANA timezones stay accurate.
- **Dynamic Workers (`env.LOADER`) and Sandbox Containers:** Paid-only operator compute conflicts with BYOK. Work runs on the User's Computer or Desktop.
- **Browser Rendering:** Deferred to Phase 3+ (API over Browser).
- **Workflows and Queues:** `Agent.queue()` covers Phase 1 workloads.

## Server failures in Cloudflare Issues

Cloudflare Issues detects failed invocations, exceptions, error logs, and Worker responses with status 500 to 599.
The Worker uploads server source maps with the build. Public assets must contain no source maps.
The log function creates a new stack at the reporting site. It discards the original message, stack, and cause.
Use [Issues automations](https://developers.cloudflare.com/workers/observability/issues/automations/) for alerts.

After release approval, the owner must complete these checks.

1. Store the webhook destination as a deployment Secret. Keep the address out of logs and source files.
2. Add a webhook automation for this Worker in Cloudflare Issues. Set the first occurrence threshold to 1.
3. Use synthetic data for one test exception and one HTTP 503 response.
4. Check both events in Issues. Confirm the original TypeScript file and line for the reporting site.
5. Check the first alert at the destination. Check logs and traces for the synthetic values.
6. Stop the release if any chat text, Memory entry, or Secret value appears.

## Memory search privacy

The Worker removes query strings from URLs in logs and traces.
It keeps all logs and samples 5% of traces.
The shared client sends search text in the JSON body of each POST request.

| Data | POST path | Body fields |
| --- | --- | --- |
| Long-term Memory | `/api/bots/:bot/memory/search` | Optional `q` |
| Activity Log | `/api/bots/:bot/memory/activity` | Optional `q` and `day` |

Deploy the Worker before you update the apps.
Earlier apps still send `q` in GET requests to `/memory/long-term` and `/memory/activity`.
These URLs can contain private data. Do not record them.
Remove both GET handlers on 1 July 2027.

## Durable Objects

| DO | Key | State Owned |
|---|---|---|
| `BotAgent` | `userId:botId` | Conversations, Profile, Activity Log, Long-term Memory, Memory Changelog, Routines and Runs, Approvals, Tasks, installed Skills, and alarm schedules |
| `UserHub` | `userId` | Desk, push subscriptions, encrypted BYOK Keys, Infisical configuration, App Accounts, Composio session metadata, and default Policy presets |
| `DesktopRelay` | `userId` | Desktop WebSocket connections, Desk alerts, command queue and local Coding Agent status |
| `GroupDO` / `ChannelDO` (Phase 2) | `groupId` / `channelId` | Messages, Threads, inter-Bot turn coordination, and Group or Channel Approvals |

Mandatory DO rules:

- **Derive every DO name from the authenticated session**, never from URL parameters (`twibbot/app` security rule).
- **Never rename scheduler callback methods** (`fireRoutine`, `heartbeat`, `dream`, `continueBotDeletion`, `expireStagedCopy`, `syncConversation`, `syncActivity`, `expireApproval`, `syncApprovalOnDesk`, `cleanAccountPictures`, `continueDataDownload`, `continueAccountDeletion`) because stored alarms depend on exact method names.
- **WebSocket Hibernation is always active (~10s idle) and DOs evict after ~70–140s idle.** Never keep durable state in JavaScript memory. Persist state to SQLite or `connection.state`, and wrap long operations in `keepAliveWhile()`.
- **Accept only HTTPS and WSS.** Reject plain HTTP and WS connections.
- **DO alarms have a 15-minute wall-time limit.** Dispatch long tasks asynchronously to Computer or Desktop and receive results as messages.

### Live text

`BotAgent` keeps redacted WebSocket frames in the active Turn during `keepAliveWhile()`.
It sends and buffers each frame synchronously. Replay also runs synchronously.
Each Turn can keep 2,097,152 UTF-16 code units of frame text, at most 4 MiB before object overhead.
This holds about 12,000 short parts.
Above this limit, the Bot discards the entire buffer and continues the sequence.
The [chat Surface](chat.md) reads saved messages when it connects and when the reply changes.

The buffer expires when the Turn ends or waits for Approval.
SQLite keeps the Turn status and saved messages. A restart marks an interrupted working Turn as `failed`.
The User can select `Retry`. The `turn_chunks` table stays for a Worker rollback.
The current Worker ignores any rows from an earlier version.

## Data Placement

| Store | Data | Reason |
|---|---|---|
| **D1** | Better Auth tables, `bots` directory, `desktops` and `pairings` (hashes only), `computers`, installed Skill metadata, the Skill Catalog; Phase 2: `groups`, `channels`, `channel_members` | Requires cross-Bot queries and list views |
| **D1** (copy) | Summary of each conversation (`last_message_text`, `last_message_at`, `unread_count`, `read_at`) and `open_approvals` | The Sidebar reads all conversations without a call to each DO. See [Conversation Summary](#conversation-summary) |
| **DO SQLite** | All per-Bot, per-User, and per-Group or Channel state (up to 10 GB per DO) | Transactional consistency with active turns and zero D1 latency |
| **KV** | Coding Agent vendor policy, feature flags, and the remote Model catalog | Fast global reads and instant updates without deploys |
| **R2** | Skill file contents, attachments, account pictures, data downloads (7 days), Activity Log archives | Large objects read infrequently |
| **Vectorize** | Long-term Memory embeddings | Vector similarity search |

## Conversation Summary

The Sidebar shows the last message, its time, the unread count, and an open Approval of each Bot, Group, and Channel. `packages/harness/src/surfaces/conversation.ts` makes this summary.

- **Owner:** `BotAgent`, `GroupDO`, or `ChannelDO` owns the messages and the read position of its conversation. The read position is in the KV storage of the DO. No other code writes the summary.
- **Copy:** After each change, the owner writes the summary to its own D1 row (`bots`, `groups`, or `channels`). `GET /api/conversations` reads only D1 and wakes no DO. If a write fails, the `syncConversation` alarm tries again after one minute.
- **Approvals:** The `ApprovalStore` is the only truth. `BotAgent` copies the id, the place of the card, and the expiry time of its open Approvals to `open_approvals`. A reader ignores a row past its expiry time. The Bot that asks shows `Needs your Approval`. The Group, the Channel, or the Bot that handed over the work also shows it, because the card is there.
- **Read position:** Each conversation has one read position for all Surfaces of the User. It is the time of the newest message that the User read. It never moves back, and never past the newest message. `POST /api/conversations/:kind/:id/read` moves it. A Surface sends it only while the page is visible. When only the read position changed, `duckbot.conversation-updated` has it in `read` (`readAt`, `unread`), so no Surface reads the list again.
- **Unread:** Messages of Bots after the read position, up to 100. Messages of the User and system lines do not count. A Bot reply without visible text or card does not count.
- **Channel:** One summary for the posts of all Threads. An open Channel is read, also when its Threads are closed.
- **Conversations from before this version:** All messages that exist at the first start of the DO are read. The first request of the list calls each owner one time, because `read_at` is null. An empty conversation has `read_at` 0.
- **Privacy:** The text is User content. Before the write, `UserHub` removes the Vault values, and the owner removes texts that look like Secrets. If `UserHub` does not answer, the owner writes nothing and tries again. The text must never enter logs or errors. After the D1 write, `duckbot.conversation-updated` can send the redacted Bot summary to the open chat.
- **`New since you left`:** The divider still uses the time on the device (`duckbot.seen.<user>.<bot>`). `readAt` of `GET /api/conversations` can replace it. The page must read `readAt` before it moves the read position.

## Group and Channel Deletion

`deleteGroup` and `deleteChannel` (`apps/web/src/server/surfaces.ts`) do these steps in this order:

| Step | Place | Work |
|---|---|---|
| 1 | Durable Object, `stopWork` | Close the conversation and stop its work in each Bot |
| 2 | R2 `attachments/<user>/<group or channel>/` | Delete the files |
| 3 | Durable Object, `destroyGroup` or `destroyChannel` | Delete the messages |
| 4 | D1 row | Remove the conversation from the Sidebar |
| 5 | R2, the same folder | Delete a file whose upload ended during the deletion |

**Stop**

- `Archive` and `Delete` use the same stop. The Durable Object calls `BotAgent.stopSurfaceWork` of each Bot that is or was a member.
- The Bot stops each Run for this conversation. A Run of the same Bot in a different conversation continues.
- The stop also finds work that continues after the Run ended: a Handoff to another Bot, and a Coding Agent Run. It goes through each Handoff of the chain that is open, or that ended in the last 7 days.
- An open Approval of a stopped Run closes, also on Desk. A late answer starts no work.
- `Archive` does not wait for the Bots. `Delete` waits for a maximum of 10 seconds (`STOP_LIMIT_MS`), and then it continues.
- A Run that starts during the deletion stops immediately after its start.
- If a Bot refuses the stop, for example during a restart, Duck Bot tries again two times.
- Before `Approve` starts work, the Bot reads the D1 row of the conversation. If the row is archived or deleted, the Run stops. Work from a Handoff asks the Bot that made the Handoff.
- A Bot that did not answer can still finish its Run. The Durable Object has no data for this Run, so it ignores each late event.

**Failed steps**

- If step 1, 2, 3, or 4 fails, the User sees an error and can select `Delete` again. Each step is safe to repeat.
- After a failure in step 2 or 3, the conversation opens as archived. The User can delete it or select `Unarchive`. A rename also opens it again. No stopped Run starts again.
- After a failure in step 4, the Durable Object is empty. `GET /api/groups/:group/state` and `GET /api/channels/:channel/state` then return an empty, archived conversation, not `404`. Thus its menu still has `Delete`.
- If only step 5 fails, the deletion is complete for the User, and the server writes `chat_files.delete_failed` to the log.
- An upload that ends after the deletion deletes its own file and gets `404`.

## Bot Copies

Only a signed-in User can read a Shared Bot.
The Worker reads a fixed version from `bot_shares`.
The Worker reads the display name of the maker only while the link is active.
The response must exclude the account ID, email address and account picture.
The snapshot and the Bot Copy do not store the display name.
It prepares a new `BotAgent` for the User who adds the Bot Copy.
The `BotAgent` schedules `expireStagedCopy` before it saves the instructions or Routines.
The Worker has ten minutes to add the Bot Copy to `bots`.
One D1 batch checks the link, adds the Bot Copy, and increases the count.
A unique index on `user_id` and `copy_of` prevents duplicate copies of the same link.
The callback checks the exact User ID and Bot ID after the deadline.
It removes the object only if D1 confirms that no record exists.
If D1 is unavailable, the callback tries again later.

## Bot Deletion

`DELETE /api/bots/:bot` calls `UserHub.deleteBot(botId)`. `BotDeletions` (`packages/harness/src/bot/bot-deletion.ts`) removes every place that keeps data of one Bot, in this order:

| Step | Place | Data |
|---|---|---|
| `block` | D1 `bots.deleting_at` | Mark only. From now on no request, Trigger, email, or Bot finds this Bot |
| `stop` | Active work and alarms of `BotAgent` | Active turns, Coding Agent Runs, Routines, Heartbeat, Dreaming, and open sockets. If a Computer does not confirm the stop, the step fails. First, Tasks that waited only on this Bot get their `Task ready` post, one time |
| `surfaces` | `GroupDO`, `ChannelDO`, D1 `group_members`, `channel_members`, `groups.lead_bot_id` | Memberships, queued replies, and active replies. If the Bot was the lead, the Chief of Staff or the oldest member becomes the lead. |
| `memory-index` | Vectorize | Vectors of Long-term Memory. The ids are in the `BotAgent`, so this step is before `object` |
| `object` | `BotAgent` SQLite and alarms | Chats, Memory, Activity Log, Tasks, Routines, Triggers, Runs, Approvals, Usage, Coding Agent Runs, and settings |
| `files` | R2 `attachments/<user>/<bot>/`, `archive/<user>/<bot>/`, `reports/<id>.html` | Attachments, archived Activity Logs, and reports. The report keys are in D1, so this step is before `directory` |
| `directory` | D1 `reports`, `email_threads`, `email_messages` | Report links and email threads |
| `hub` | `UserHub` `desk_items`, `secret_requests`, `shared_memories`, `shared_profile.updated_by_bot_id` | Desk items, Secret requests, copies of shared Memories, and the id of the last writer of a Profile entry |
| `relay` | `DesktopRelay` `runs`, `bots` | Run routes. A Desktop that was offline stops its Runs of this Bot when it connects |
| `record` | D1 `bots`, `bot_shares`, `open_approvals` | The Bot itself, with its conversation summary and the copies of its open Approvals |

Rules:

- The `UserHub` stores the next step in `bot_deletions` and sets an alarm before each step. After a crash or a failed step, the work continues from that step. The wait between attempts starts at 5 seconds and doubles to a maximum of 1 hour.
- Each step is safe to repeat. Each statement uses the exact Bot id and the User id, or an id from such a query.
- The API answers `200 {"status":"deleted"}` when all steps are complete, and `202 {"status":"deleting"}` when a step failed. A second request reports the same state. After the deletion the answer is `404`.
- The query `?id=<bot id>` is optional. If the address belongs to a different Bot now, the answer is `404`. Thus a second attempt cannot delete a new Bot with the same address.
- `GET /api/bots/:bot/export` makes the file for `Download first`. `BotAgent.exportBot` removes each Secret value and each text that looks like a Secret. If the `UserHub` cannot read all Secret values, there is no file. A Bot that is being deleted gives no file.
- The Worker refuses the Chief of Staff. `UserHub.deleteBot` does not, because account deletion ([M42](../roadmap/phase-3-account.md#m42-download-and-delete)) uses the same function for every Bot.
- A new place for Bot data needs a line in this table, a step, and a test in `bot-deletion.test.ts`.

These items stay:

- Messages in Groups and Channels, with the name of the Bot.
- Profile and Secrets, because they belong to the User.
- Work that the Bot gave to other Bots, with their copy of the text.
- Work in Apps and on computers.
- One `deleted` mark in the empty `BotAgent`. It has no private data and stops late calls.

## Data Download

`Download your data` ([M42](../roadmap/phase-3-account.md#data-download-on-the-server)) makes one ZIP file in R2. `DataDownloads` (`packages/harness/src/data-download/`) runs in the `UserHub` with its alarm. It uses no Workflow and no Queue, so it needs no new binding.

| Phase | One step |
|---|---|
| Plan | Reads D1: the Bots, reports, Groups, and Channels of the User. A Bot that is made later is not in the file |
| Collect | Reads one page of one table (approximately 512 KB), or one file. Removes the Secret values. Saves the result as one object in R2, with its size and checksum in SQLite |
| Write | Reads the objects for one part of 8 MiB, and sends this part to an R2 multipart upload |

- The ZIP file has no compression. After `Collect`, the size and the checksum of each entry are known, so each byte has a fixed place (`zip.ts`). A step can thus make its part again with the same result. ZIP64 permits a file of more than 4 GiB.
- The next step is in SQLite, and an alarm is set before the work. After a crash or a failed step, the work continues from that step. One alarm does steps for 10 seconds, and then sets the next alarm.
- A step gets 8 attempts in approximately 10 minutes. Then the User gets the failure. A step that stops the Durable Object each time also counts.
- The parts of an upload have the same size, because R2 needs this. A file of more than 80 GB gets larger parts, because R2 permits 10,000 parts.
- The folder is `exports/<user>/`. All its objects of a download go away 7 days after the file is ready, after `Stop`, and after the last failure. If R2 does not answer, the alarm tries again. If the `UserHub` stops at the moment when an upload starts, R2 ends this empty upload after 7 days.
- `UserHub.deleteDataDownloads()` ends the work and deletes the folder. The account deletion must call it. It is safe to repeat.
- `tables.ts` has the list of the tables and columns of the Durable Objects that can be in the file. `plan()` in `data-downloads.ts` has the columns of D1. A new table is never in it by itself. `account-data.test.ts` writes a text in each column of each table, and permits only the columns of its own list.

## Account Deletion

`POST /api/me/deletion` ([M42](../roadmap/phase-3-account.md#account-deletion-on-the-server)) stops the account at once and keeps all data for 7 days. `AccountDeletion` (`packages/harness/src/account/account-deletion.ts`) does these steps in this order:

| Step | What stops |
|---|---|
| `access` | One D1 transaction: `user.deletion_started_at` and `user.deletion_at`, then all sessions, Pairings, and the consents, tokens, and codes of Coding Agents |
| `hub` | Push registrations, open MCP calls, and a data download in work. A ready file stays |
| `surfaces` | Active replies and open sockets of each Group and Channel |
| `bots` | Active Runs, Coding Agent Runs, and open sockets of each Bot. Leases stay, and their alarm waits. Each Bot saves the mark `account-stopped` |
| `desktops` | The relay ends the connection of each Desktop |
| `email` | One email with the final date. Without an email sender, the step does nothing |
| `confirm` | Each Group, Channel, and Bot confirms that nothing runs |

Rules:

- The `UserHub` saves the next step in `account_deletion` and sets an alarm before each step. After a crash or a failed step, the work continues from that step. Each step is safe to repeat.
- The account counts as stopped from the first write in the `UserHub`, before `access`. Then no Secret, App, or push notification works.
- The User gets the answer after a maximum of 15 seconds. The other steps then continue with the alarm.
- If `access` fails, the User reads that the deletion started and needs more time. The alarm tries again after 5 seconds. Until then, the sessions still work.
- A failed email does not hold the stop: each attempt also stops the Groups, Channels, and Bots again. After 40 attempts, the server sends no email.
- The server saves the time of the email before it sends it. If the `UserHub` stops at this moment, the User can get no email, but never two. `Keep your account?` still shows the date.
- No step deletes User data.
- The email of step 2 must be the email of the account. Capital letters and spaces at the ends do not count, as at the sign-in.

`Keep account` (`POST /api/me/deletion/keep`) is the reverse. It uses the same row, the same alarm, and the same rules, with these steps:

| Step | What starts again |
|---|---|
| `keep-access` | D1: the two dates go away. The account is open |
| `keep-bots` | Each Bot removes its mark. Its Routines, Heartbeat, and Dreaming get their next time from now |
| `keep-tasks` | Each Bot examines its Leases. This is last, because a post about a Task can start a Run in a different Bot |

After the last step, the row in `account_deletion` goes away. Groups and Channels have no mark, so they have no step.

Rules for `Keep account`:

- `AccountDeletion.decide()` is the one decision between `Keep account` and the removal of the data. It reads the clock and writes the next step without an `await` between them. `keep` can win only before the final date, and `remove` only at or after it. The first one wins, and the other gets `false`.
- A stop that did not finish can still run a step. This step sees the decision at its end and does not continue the stop. The stop has a start time, and each Bot remembers the last stop that ended. Thus a late call cannot stop the Bot again.
- The User gets the answer when the account is open, after a maximum of 15 seconds. A Bot that did not answer gets a new attempt from the alarm, at least each 5 minutes.
- A Routine that passed during the 7 days does not run late, also with `Catch up`. No Missed Run is made for it.
- Sessions, Pairings, access of Coding Agents, and push registrations do not come back. Approvals and Runs that the stop closed stay closed.
- If a computer did not confirm the stop of a Coding Agent Run, the Bot cancels this Run before it works again.
- Between `keep-access` and `keep-bots`, a Bot drops Trigger events, as during the stop.
- A data download has its own 7 days. The stop and `Keep account` do not change them.
- The route does not read `ACCOUNT_DELETION`. Thus a User can keep the account also after the switch is off again.

Each entry point has a gate:

| Entry point | Gate |
|---|---|
| Web and API requests | `getSession` in `apps/web/src/server/auth.ts`. A new sign-in works, and each request after it gets `403` with the reason `account_stopped` and the final date |
| `POST /api/me/deletion/keep` | None: this is the one action of a stopped account. It needs a session, and `decide()` refuses it at the final date |
| Routes of Better Auth | `hooks.before` in `auth.ts`. Only sign-in, sign-up, callback, log out, and the read of the session stay open |
| WebSockets of chats, Groups, and Channels | `sessionAlive`, and the mark of the Bot at the connection |
| Desktop relay | `isAccountStopped`, and the Pairing is revoked |
| Coding Agents at `/mcp` and their tokens | The consent is gone, and `consentedClient` reads the user |
| Incoming email | `EmailStore.owner` finds no Bot of a stopped account |
| Webhook of Composio | `isAccountStopped`. The server answers `200` and drops the event |
| Report links | `serveReport` answers 404 |
| Triggers, Routines, Heartbeats, Dreaming, Runs, Approvals, Handoffs, and Coding Agent Runs | The mark `account-stopped` in `BotAgent` |
| Groups and Channels | `stopForAccount()` empties the queues. No session can send a message, and each Bot refuses a new Run |
| Apps, MCP servers, Models, and Secrets | `UserHub` gives no Secret and opens no MCP server. The key of a Computer works until `confirm`, to stop its Runs. The key of the Secret store works only to remove Secret values from texts |
| Push and Desktop notifications | No registrations, and `UserHub` sends nothing |
| Data download | The session, as for all API routes |

`apps/web/src/server/account-deletion.test.ts` reads all files in `routes/api`. A new route without a session check fails, unless the list in the test has it with a reason.

`ACCOUNT_DELETION` defaults to `on`. Set it to `off` to prevent new requests. Existing alarms and `Keep account` still work.

## Account Removal

After seven days, the alarm checks both dates in D1 and the `UserHub`. A mismatch stops removal.
An hourly Worker schedule wakes accounts that missed the alarm. The saved step continues after a restart.
The server logs only the step, IDs, counts and error types.

| Storage | Decision |
|---|---|
| D1 recovery | Keep `pending_hub_removal` until the `UserHub` is empty. The hourly Worker retries this step even after an alarm stops. |
| D1 directories | Remove `group_members`, `channel_members`, `groups`, `channels` and `bots` with their objects. |
| D1 Bot catalog | Keep `ready_bots`. The service owns the versions, drafts, sample data and test results. |
| D1 Skill Catalog | Keep `skill_catalog` and `skill_stops`. The service owns these entries. They contain no User ID or private files. |
| D1 Admin features | Remove `admin_features`, `admin_apps`, `admin_skill_events` and `admin_bot_counts`. Keep the service switch in `catalog_settings`. |
| D1 Admin | Remove the UTC dates in `admin_activity` and the Run counts in `admin_runs`. Keep `admin_health`. It contains service times only. |
| D1 work | Remove `bot_shares`, `open_approvals`, `reports`, `skills`, `email_messages`, `email_threads`, `email_settings` and `telegram_connections`. |
| D1 devices | Remove `computers`, `desktops`, `pairing_codes` and confirmed `desktop_pairings`. |
| D1 authorization | Remove `oauth_access_token`, `oauth_refresh_token`, `oauth_consent` and private `oauth_client` rows. Release shared clients. |
| D1 service data | Keep `oauth_resource`, `oauth_client_assertion` and `jwks`. Each `oauth_client_resource` row follows its client. |
| Better Auth | Remove related `verification`, `session` and `account` rows. Delete the `user` row last. |
| R2 | Delete only folders with the exact User ID and a final slash under `pictures`, `attachments`, `archive`, `exports`, `reports` and `skills`. End incomplete data downloads. |
| KV | Remove `composio-hook`, `computer-agents` and `skill-check`. Short access codes in `ws-ticket` and `desktop-code` expire automatically. |
| Shared KV | Keep `model-catalog`, `vendor-policy` and server limits in `email`. |
| Vectorize | Each Bot removes its Memory vectors before it deletes their IDs. |
| Durable Objects | Empty each `GroupDO`, `ChannelDO`, `BotAgent` and `DesktopRelay`. Empty the `UserHub` last, including Vault, alarms and removal state. |

Duck Bot requests disconnection from Composio and MCP servers up to 12 times.
It keeps external files, code and emails. A failed storage step retries with the same User ID.
A new account with the same email gets a new ID.

## Routines and Timezones in `BotAgent` DO

1. Schedule expressions in base `Agent.schedule()` run in UTC only (timezone DSL exists only in `@cloudflare/think`). Duck Bot stores every Routine as `{schedule, timezone, catchUp}` with an IANA timezone.
2. Pure logic in `packages/domain` calculates the next Run timestamp in that timezone and schedules an absolute `Date` via `schedule(date, "fireRoutine", {routineId})`.
3. After each Run, or when the User updates timezone, Duck Bot recalculates the next schedule. DST changes adjust automatically.
4. Daily Run budgets count against the local calendar day of the User.

## Platform Limits (Verified December 2026)

| Limit | Value | Impact |
|---|---|---|
| DO alarm and handler | 15-minute wall time; 30s CPU default (5 minutes max); 70–140s idle eviction | Run heavy work asynchronously; use `keepAliveWhile()` during active operations |
| R2 multipart upload | 10,000 parts of 5 MiB to 5 GiB. All parts except the last one have the same size. R2 ends an incomplete upload after 7 days | Write a large file in parts, one part in each step ([Data Download](#data-download)) |
| D1 | 10 GB per DB, 2 MB per row, 30s per query (single-threaded per DB) | Keep per-Bot state in DO SQLite (10 GB per DO), not D1 |
| Secrets Store | Open beta; 100 production secrets per account (1 store, 64 KiB each) | Store only the **master encryption key**; keep encrypted User BYOK Keys in `UserHub` DO and pass per request through AI Gateway |
| Workers Logs | December 1, 2026 pricing: Free caps at 0.5 GB/day (ingestion stops at cap); Paid includes 50 GB per billing cycle | Keep log volume tight, keep backend logs in Cloudflare, and scrub chat data |
| Email Service (Sending) | Beta: Free sends to verified addresses only; Paid includes 3,000/month with a new-account daily cap | Treat as outbound risk in Phase 2 and provide BYOK Resend from launch |

## Backups on an own server

The installer creates a private R2 bucket for backups in the Cloudflare account of the owner.
It records both bucket names and creation times separately.
The hosted Worker has no backup binding or backup job.
**If the owner loses the Cloudflare account, the owner also loses the backups.**

The hourly trigger runs at minute 17.
The Worker uses the time zone of the owner.
It starts between 02:00 and 05:00 if the local date has no checked backup.
A skipped hour leaves another chance. A repeated hour does not repeat a successful backup.
After a failure, the next trigger in that window can try again.
An update must request a new checked backup before it changes the installation.

Only the signed-in owner can use these routes.

| Request | Result |
| --- | --- |
| `POST /api/backups` | Make and check a backup. Send an empty JSON object from the same origin. |
| `GET /api/backups` | List checked backups, newest first. |
| `GET /api/backups/:id` | Read the time, release and migration of one checked backup. |

### What the owner can recover

| Store | Data in the backup | Data outside the backup |
| --- | --- | --- |
| D1 | User, password hash, Bots, membership, settings, catalog, Email, reports, Approval index, usage and migration records | Sessions, verification codes, Pairing codes, OAuth grants, social sign-in and signing keys |
| BotAgent | Chat, Memory, Policy, Approvals, Turns, work steps, Routines and Triggers | Live connections |
| UserHub | Vault ciphertext, wrapped data keys, shared Memory, settings and Desk | Push subscriptions, pending MCP sign-in and temporary data downloads |
| GroupDO and ChannelDO | Messages, posts, replies, reactions, queues and work | Live connections |
| DesktopRelay | Devices, folders and Run records | Pairing attempts and sockets |
| R2 | Attachments, pictures, Skill files, reports and archives | Temporary account downloads and the backup bucket itself |
| KV | No separate copy | Rebuild hook lookups from UserHub. Refresh vendor rules and caches. Discard tickets and codes. |
| Vectorize | No separate copy | Rebuild the search index from Memory. |

The Worker has no Queue or Workflow binding.
Each object copy includes persistent key-value records, Agent jobs and the alarm time.
A restore must keep outbound work off during the check.
Keep pending Approval IDs. Reconcile each action with an unknown result. Never send that action again automatically.
Create a claimed owner record without a setup code.
Sign in again. Connect phones, notifications and social sign-in again.
The backup contains neither the Vault master key nor a recovery key.
Keep the original master key separately. Only that key opens the Vault ciphertext.
The recovery key procedure belongs to [#535](https://github.com/AdamAbd/duckbot/issues/535).

### Copy and check

The Worker takes a conditional R2 lease for one installation.
It reads files in ranges of at most 6 MiB and checks their versions again during the pause.
Each object stores a lease with a deadline. The pause lasts at most 90 seconds.
New chat messages wait with their Run IDs. The Bot checks each ID before it starts a Turn.
The Worker reads D1 and object rows in pages. It releases the objects before the final check.
An expired lease permits work after a crash. A late coordinator cannot publish an expired copy.

Format 1 uses `v1/<installation>/parts/<id>/` and `v1/<installation>/checked/<id>`.
Numbered parts contain JSON arrays of records or a JSON header, a newline and file bytes.
The manifest records the installation, release, migration, local date, counts and SHA-256 digest.
The digest covers each part in order, including its header and bytes.
The Worker opens the parts again and checks their names, counts and digest.
Only a checked copy counts towards the last seven. Each copy has its own files.
Each run removes older copies and the parts that a crash left.

Use Workers Paid for large backups. Each attempt has a 14-minute deadline.
One run has 10,000 requests to Cloudflare services by default. A server with about 3,000 files reaches this limit.
A limit error stops the attempt. Check the last successful date after a failure.
Seven copies of 1 GB use about 7 GB plus headers and records.
At [R2 Standard rates](https://developers.cloudflare.com/r2/pricing/), 7 GB costs about US$0.105 per month before allowances.
Requests, compute and temporary copies can add charges.
