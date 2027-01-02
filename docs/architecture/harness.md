# Bot Harness

This document maps Duck Bot features across Phases 1, 2, and 3+ onto the five harness components: **Tools, Surface, Memory, Proactivity, and Permissions**.

Every Bot work turn passes through one unified pipeline, regardless of what triggered it:

```mermaid
flowchart LR
  subgraph Triggers
    U[User Message<br/>from Surface]
    R[Routine]
    T[Trigger]
    H[Heartbeat]
  end
  U & R & T & H --> DO[BotAgent DO<br/>work turn]
  DO --> M[Memory<br/>Profile + recall]
  DO --> MODEL[Brain: TanStack AI chat&#40;&#41;<br/>BYOK Model via AI Gateway]
  MODEL --> P{Policy Gate}
  P -->|Allow| TOOLS[Tools: Apps, Skills,<br/>terminal, Coding Agent]
  P -->|Ask| AP[Approval → Desk]
  P -->|Deny| X[Denied]
  TOOLS --> LOG[Activity Log]
  LOG --> DR[Nightly Dreaming]
  DR --> M
```

## Component Matrix

| Component | Phase 1 | Phase 2 | Phase 3+ |
|---|---|---|---|
| **Tools** | Apps (Composio BYOK), custom MCP, Skills (`/`), Coding Agents on Desktop/Computer, terminal on Computer | Inter-Bot tools (Handoff Cards, Channel posting, Task claiming), MCP Control Plane, send email | Managed browser automation |
| **Surface** | Web, Desktop (macOS), Sidebar, Top Bar & Quiet-pill Composer, Settings Modal, Bot Panel, Usage | Android (Expo), Email, Desktop (Windows/Linux), Groups (Responder Modes), Channels & Thread Panel | Telegram, WhatsApp, iMessage, iOS |
| **Memory** | Profile, Profile Proposals, Activity Log, Long-term Memory, Dreaming, Memory Changelog | Shared User Memory across Bots, per-Channel Memory, Cross-Bot Dreaming digest | — |
| **Proactivity** | Routine (chat-only creation + week-strip agenda), Trigger (Composio), Heartbeat, Task (list), Desk | Kanban, multi-Bot Task Leases, inbound email & Channel Triggers | — |
| **Permissions** | Action Class, Policy, Policy Gate, Approval, Vault (built-in + Infisical), execution isolation | Per-Bot Policy in Group/Channel, inter-Bot delegation limits | — |

---

## 1. Tools

Duck Bot follows **API over Browser**. A Bot always selects the most structured path available.

| Priority | Path | Example | Execution Location |
|---|---|---|---|
| 1 | **HTTPS MCP** | An App with an MCP server in the catalog, or an MCP server that the User adds | Worker |
| 2 | **App through Composio** (BYOK) | Gmail, Calendar, GitHub | Worker to Composio API |
| 3 | **Skill** | `/weekly-review`, `/deploy` | Instructions in the Durable Object. Scripts run only on a Computer. |
| 4 | **Terminal** | `git`, `pnpm test` | Computer (Instabox) |
| 5 | **Coding Agent** | Claude Code, Codex, Antigravity (`agy`) via Bot delegation | Desktop or Computer |
| 6 | Browser | Sites without APIs | Deferred to Phase 3+ |

**Apps:** Composio Tool Router v3.1 creates one session for each User, Policy, and set of accounts, with a *search then execute* pattern (`COMPOSIO_SEARCH_TOOLS` and `COMPOSIO_MULTI_EXECUTE_TOOL`). The Hobby plan ($0) includes 100,000 tool calls and 50,000 trigger events per month (20,000 tool calls and 10,000 trigger events for Composio-managed apps). The harness exposes these as `find_app_tools` and `use_app_tool` so hundreds of tool schemas never fill the context window. `find_app_tools` gives the Bot Policy level of each tool. The Model calls `use_app_tool` for `allow` and `use_app_tool_with_approval` for `ask`. The Policy Gate checks each call again. Deterministic blocking of destructive tools uses server-side per-session `tools` and `tags` policies combined with Duck Bot's Policy allowlist. Do not rely on Composio Firewall, Approvals, or Hooks as primary controls. Hobby does not include Firewall. Firewall needs a paid Pro add-on or an Enterprise plan. Composio holds narrow-scope OAuth tokens; Vault holds the User's Composio BYOK Key. After saving the Composio BYOK Key, an App sign-in link expires in 10 minutes (Composio docs).

**Connection order:** [ADR 0015](../adr/0015-direct-mcp-first.md) puts the official MCP server of a vendor before Composio, except for Google. Notion and Linear (#224), and Exa, Context7, and Hugging Face (#283) use their MCP servers. All other Apps of the catalog use Composio.

**Catalog Apps with MCP (#224):** `packages/domain/src/app-mcp.ts` contains the servers. The User selects an App, and Duck Bot takes the address from this file. The connection is the same as a custom MCP server, with a catalog ID. All rules below apply to it. An App can also have a Composio connection from before, or for Triggers. Each connection then has its own row and its own switch for each Bot.

**App Accounts (#225, #230):** `UserHub` has one record in `app_accounts` for each account of an App.

- **Fields:** The App, the connection path (`composio` or `mcp`), the name from the User, the vendor identity, and the status. For `mcp`, the row in `mcp_servers` has the status. It also says if the account uses a sign-in or a key of the User in Vault. A custom MCP server has no App, so it has no record.
- **Calls:** Each Composio session has multi-account mode on. A session for a search or a tool call names the accounts that it can use. Each tool call also names one account. Only the session for a sign-in link has no account, because the account does not exist yet. Both come from the record of this User, never from a Model, a tool argument, or a client. Without a connected record, no call goes out.
- **Source of an account:** Only a sign-in from Duck Bot adds an account. A sign-in at Composio itself never replaces it, also when the first one ends. The account then shows `Sign in again`.
- **New sign-in:** It repairs the same account. If the vendor gives a different vendor identity, the sign-in becomes a new account, which is off for each Bot. The old account still needs a sign-in.
- **Vendor identity:** For example an email address. Composio supplies it. Duck Bot treats it as untrusted text and personal data. It is in `UserHub`, on the pages of the User, and in the Approvals of the Bot that used the account. The Model gets it only for the accounts that its Bot can use, as data. It is never in a log. `Disconnect` deletes it from `UserHub`, and it stays in the earlier Approvals of the Bot. `Disconnect` also deletes each account of this App that a sign-in from Duck Bot made at Composio. An MCP server gives an identity only in the ID token of its sign-in. Duck Bot checks the issuer, the client, and the subject of that token. It stores a hash of them (`vendor_subject`) and shows the email address. It does not ask for the `openid` scope.
- **Accounts through MCP (#238):** Each account has its own row in `mcp_servers`, with its sealed tokens, refresh lock, status, and tool list. So a failed sign-in or a slow refresh of one account does not change another one.
  - **Action Classes:** The User confirms the tools of each account. A new account has no confirmed tool.
  - **Same account two times:** A second sign-in with the same `vendor_subject`, or a second connection with the same key, gets a refusal. Without an ID token, Duck Bot cannot see this, and the sign-in becomes a second account. It gets a name such as `Notion 2`, because the two have no other difference.
  - **Different account in a new sign-in:** It becomes a new account that is off. The old account keeps its state.
  - **Switch:** `appAccountChoices` uses the ID of the MCP server for its account.
- **Number:** At most five accounts for each App, through Composio and MCP together. More than one can be through MCP ([#238](https://github.com/AdamAbd/duckbot/issues/238)). An account with an expired sign-in counts. A sign-in that did not finish does not count. The server checks the limit before the sign-in and again at its end. `Disconnect` deletes a sign-in that ended too late.
- **Bots:** The first account of an App is on for the Bots, through Composio or MCP. Each account after it is off for every Bot (`on_for_bots`). `appAccountChoices` in the settings of a Bot changes this for one account.
- **Choices of a Bot (#234):** Bot Panel and the App page in Settings write `appAccountChoices`. A request contains only the changed accounts, and the server keeps the others.
  - **App switch:** `disabledApps` wins. The account choices then have no effect and keep their values.
  - **Refusal:** `UserHub` refuses a call with an account that is off, also when the call names it. No request goes to Composio. The server reads the choices again for each call, so a change also applies to a Run that is active.
  - **Copies:** A copied or ready-made Bot starts with `NO_ACCOUNTS`. Each account and MCP server, also a later one, is then off until the User turns it on. `configure({ isCopy: true })` sets this start. A client cannot change it. `allowAppAccount` turns on the one account that the User selected. [M28](../roadmap/phase-3-expansion.md#m28-shared-bots) and M46 call both.
  - **After `Disconnect`:** An App that is off for a Bot stays off after a new connection. For an MCP server, `appAccountChoices` keeps `app:<app>` for the next server of the same App. Each change is one step in the Bot, and a client cannot send this key.
- **More than one account for one Bot (#233):** Each call uses one account ID. The server decides it (`tools/app-accounts.ts`), never the Model. The section [Which account?](#which-account) has the rules. As a second check, `UserHub` refuses a call without an account ID before a request goes out.
- **Name:** The User gives it after the sign-in, or later with `Rename`. It does not go to Composio or to a log. `find_app_tools` gives the Model the ID, the name, and the vendor identity of each account that the Bot can use. The Model reads them as data. Without a name, the page and the cards show the vendor identity.

**Apps with a BYOK Key of the vendor (#283):** `key` in `app-mcp.ts` marks an App that connects with a key, and never without one. It has the header, the page of the vendor for the key, and the test of the key. Nothing of this comes from a client.

- **Connect:** The page asks for the key. `UserHub` tests it first: it reads the tool list, and makes one small read when the vendor lists its tools for a wrong key also. A refused key saves nothing. The page shows the reason at the field.
- **Storage:** The key is a Vault Secret with the host of the server and the header. No answer, log, or error contains it, and it never goes out after a redirect. Duck Bot uses an old Secret only when the User selects it, and never changes it.
- **No key, no request:** `mcpClientWith` makes each MCP client, and refuses an App that has no key. The App then shows `Needs a key`. This also applies to a connection from #229, a deleted Secret, and a key that the vendor refuses later. The connection keeps its tools and its Bot switches.
- **Replace the key:** The connection keeps its ID, its confirmed tools, and its Bot switches. The User reviews each new tool. If the new key does not work, the old one stays. A late answer to the old key does not change the connection.
- **Limit:** Each User has their own key, so a limit of the vendor stops the App for this User only. A different key ends the pause.

**Custom HTTPS MCP:** The User adds a custom MCP server with `+` in Settings `Apps`. It accepts a server without sign-in, with OAuth sign-in, or with one Vault Secret in the `Authorization` header. MCP tool annotations are untrusted hints (MCP spec 2026-07-28; `destructiveHint` defaults to `true`). The User confirms each tool's Action Class before Bots use it.

- **Client:** `UserHub` uses the official client (`@modelcontextprotocol/client`) through `packages/harness/src/mcp/client.ts`. It opens one connection for each call. It sends a call a second time only when the server refused it with a 401, before the tool ran. A call with an unknown result never runs again.
- **URL checks:** Each request must use HTTPS, also after a redirect. A Vault Secret never goes to a different origin: the call fails.
- **OAuth sign-in (#199):** `packages/harness/src/mcp/oauth.ts` uses the OAuth functions of the official client.
  - **Start:** A 401 answer starts the discovery. Duck Bot registers with its hosted client metadata document (`/api/mcp/client-metadata`). If the server does not accept this type, Duck Bot tries automatic registration. If both are not possible, the page asks for a client ID.
  - **Client ID of the User (#229):** The page shows the callback address and, for a known server, a link to the vendor page. The link comes from `app-mcp.ts`, never from the server. The User enters the client ID and an optional secret.
    - `UserHub` encrypts the secret with the tokens. No answer, log, or error contains it. The page shows only the client ID.
    - The client belongs to one server and one authorization server (`issuer`). If the server names a different one, Duck Bot sends no secret and asks again.
    - A new sign-in uses the saved client. `Change` asks for a different client ID. When its sign-in finishes, Duck Bot replaces the old connection and revokes its tokens. The confirmed tools stay.
  - **Checks:** Each address in the sign-in data must be public HTTPS, and its DNS answer must be a public IP. No request follows a redirect to a different origin. The `issuer` and the `resource` must match. The server must list PKCE `S256`.
  - **Callback:** `/api/mcp/callback` accepts one `state` for 10 minutes, one time. It must come from the User and the session that started the sign-in.
  - **Desktop and mobile:** The vendor page opens in the system browser, which has a different session. The callback gives the answer to the app in `duckbot://mcp/callback`. The app finishes the sign-in with its own session.
  - **Known limit:** An authorization server can send no `iss` value. Duck Bot then cannot detect a bad MCP server that sends the User to the sign-in page of a different vendor. The code of that vendor can go to the bad server. The page shows the host of the first sign-in page.
  - **Storage:** `UserHub` encrypts the tokens, the client secret, the PKCE verifier, and the `state` with the Vault encryption. Duck Bot removes these tokens from tool texts, results, and errors.
  - **Stop:** `Back` during `Connecting` stops the sign-in and saves no connection. Duck Bot saves a server only after the sign-in gives its tool list.
- **Refresh (#205):** When the access token expires or the server refuses it, `UserHub` gets a new one. All calls at the same time wait for one refresh.
  - **One use:** Duck Bot sends a refresh token one time. It first sends a request without a token, to find out if the server answers. It saves a mark before the refresh token goes out, and the new tokens before a call uses them.
  - **Refused:** The state becomes `needs-sign-in`. Each surface shows `Sign in`.
  - **No answer to the first request:** The connection stays, because the refresh token did not go out. The reply shows `Try again`.
  - **Not now:** The server answers the refresh with `429` or a temporary OAuth error. It did not use the token, so the connection stays. This is the only case where the same token can go out again.
  - **Unknown result:** The refresh token went out, and no clear answer came back, also after a restart. The state becomes `needs-sign-in`, because the server can have used the token.
- **New sign-in (#205):** `Sign in` uses the same server ID, URL, tool names, Action Classes, and Bot access. The server does not change until the sign-in finishes. `Back` or a failure keeps it as it was.
- **Changed tools (#205):** A new tool list keeps the Action Class of a tool only when its description, input schema, and annotations are the same. All other tools need a new confirmation. The order of tools, of JSON keys, and of the lists `required`, `enum`, and `type` does not count. A confirmation from an old page does not count for a changed tool: Duck Bot refuses it and shows the new list (#224).
- **Limit of a vendor (#205):** HTTP `429`, an MCP error with the code `429`, or an error text that names a limit is a limit. It stops all calls of all Bots to this server.
  - Duck Bot reads `Retry-After` or `retryAfter`. It waits a maximum of 24 hours, and 15 minutes when the vendor gives no time. It does not retry on its own.
- **Disconnect (#205):** Duck Bot deletes the local copy, and then asks the vendor to revoke both tokens (RFC 7009). It tries one time, for a maximum of 5 seconds for each token. The User does not wait. The address check is the same as for the sign-in.
- **Result for the Bot (#205):** An expired sign-in, a failed connection, or a limit gives one clear answer. In the same Turn, the next calls to this server get the same answer, and no request goes out.
- **Forms of a server:** Duck Bot offers no elicitation. A form of a server gets an error and never resolves an Approval.
- **Search and run:** A turn gets two tools for all servers: `find_mcp_tools` and `use_mcp_tool`. It gets no schema of an MCP tool.
  - The search compares words and calls no Model. It gives a maximum of 20 confirmed tools of the servers that are on for the Bot. The result omits a schema that does not fit. The Model then searches for the exact name.
  - For each call, the Policy Gate reads the Action Class and the confirmed state from `UserHub`, and the server access from the Bot settings. A tool that is not confirmed, is off, or does not exist gives one answer: it is not available.
  - `use_mcp_tool` runs for `allow` and creates an Approval for `ask`. The Approval shows the server, the tool, and its input. When one call in a Model answer asks, each `use_mcp_tool` call in that answer asks.
  - An Approval does not count when the Action Class of the tool is stricter than the class on the card.
  - An open Approval from before #198 has the old tool name. That one Run gets this tool by its old name, with the same checks.
- **Tool names:** The search gives the name `mcp_<prefix>_<tool>`. The prefix contains a part of the server ID, so it is unique. It never changes. A server from before #195 keeps its old prefix, unless two old names could be the same. A tool name that is longer than 38 characters, or that has other characters than letters, digits, `_` and `-`, gets a hash.
- **Limits:** 10 pages and 500 tools for each server, 60 seconds to connect or to list, and 5 minutes for each call. When a Run stops, the call stops and the server gets a cancel message.

**Skills:** Duck Bot uses the standard Agent Skills format (`SKILL.md` plus optional files):

- Users install Skills from GitHub, [skills.sh](https://skills.sh), or a private upload. Duck Bot stores the installed files in R2.
- A repository Skill has a fixed commit SHA. An upload uses the first 160 bits of a SHA-256 digest of sorted paths and file contents.
- The User can upload a folder or a ZIP file with `SKILL.md`. Duck Bot accepts up to 50 files and 1 MB after extraction. Each file can have up to 256 KB.
- Duck Bot rejects ZIP links, special entries, and paths outside the folder. The folder picker can omit symbolic links without notice.
- The browser gives Duck Bot only the selected files and their relative paths. The User must review the files before installation. The review expires after one hour.
- `Make with a Bot` opens a new chat in Settings. The Chief of Staff uses the Main Model without tools or previous messages.
- Duck Bot checks the task and generated files for Secret values. The same upload limits and path rules apply.
- Duck Bot checks uploads for Secret values before review and installation. It checks installed instructions and scripts before use.
- If the Vault check fails or finds a Secret value, Duck Bot blocks that operation.
- The review and installed list show the Bot name. Only the User can install the Skill after review.
- Uploads have no safety results. Each uploaded script needs Approval for its version, even with `Act freely`. A Policy denial still blocks it.
- Only the User and their Bots can use an upload. Shared Bots must exclude uploaded Skills. Duck Bot skips GitHub update checks for uploads.
- A GitHub repository link lists each folder with a `SKILL.md` file. A folder link opens that Skill directly. Folder names can contain spaces. A link can use `%20` for a space.
- The User must refresh the list if the repository or commit changes before review. Each nested Skill has a separate review.
- Duck Bot saves the branch or tag of the link, and updates come only from it. The User must confirm a different source.
- Before install or update, the UI shows every file, script, and requested Action Class for review. The server reads the safety checks for the exact repository, folder, and commit at review and installation.
- A failed check blocks installation. A warning shows an orange notice and permits installation. A version without results tells the User to read the files first.
- If the server cannot read the safety checks, the User must try again. The same rules apply to updates and Skills from a Bot Copy.
- The harness loads Skill instructions only when the User starts a message with `/slug`.
- The Bot can request a script from an active Skill even when the message has no slash command.
- The Bot uses `run_skill_script` with the Skill slug and the reviewed script path. The Action Class is `execute`.
- The Policy controls Approval. An uploaded script always needs Approval for its version.
- Skill scripts run only on a Computer. If no Computer is available, the Bot tells the User.

**Coding Agents** can handle direct chat or delegated coding tasks. The same Policy gate checks both paths. See [ADR 0012](../adr/0012-interactive-agent-brain.md).

**Loop and reliability guards:**

- The harness blocks the 6th consecutive identical tool call.
- A work turn warns at minute 1, prompts wrap-up at minute 3, and removes tool access at minute 5.
- Never start a new work turn inside an active turn.
- Cap tool output size and redact Secrets and PII before storage.
- **Long chats:** Each Model request stays within the smaller of 120,000 tokens and 80% of the maximum input of the Model (`turn/compact-history.ts`).
  - System prompts and the tools of the request (names, descriptions, and JSON schemas) count against this limit. A minimum message budget of 1,000 tokens always stays, and the newest User message and tool call pairs never leave the request.
  - Unknown Models and custom providers keep the 120,000-token limit. When both the Model catalog and the live list of a vendor give a maximum input, Duck Bot uses the smaller value.
  - When a Backup Model takes over or the User changes the Main Model, the harness uses the limit of the active Model immediately. A larger Model never keeps the smaller limit of a previous Model.
  - For a finished Heartbeat, later Model requests include only the report text, and no tool calls or tool results (`bot/bot-agent.ts`, `turn/messages.ts`).
  - Duck Bot decides this from the saved origin of the Run, so reports saved before this rule use it too.
  - A Heartbeat that waits for an Approval or a Secret keeps its tool calls until it ends.
  - A finished Heartbeat without report text leaves no empty message in the request.
  - Saved messages, the chat, and the Worked Trace stay unchanged.
  - When a chat passes the limit, the harness shortens the request to about 60% of the remaining message budget (`COMPACTION_TARGET_RATIO`). It removes old tool results first, and the oldest messages only when that is not enough. The tool results of the current turn go last. A short note replaces removed messages.
  - Duck Bot saves one compaction record for each thread in `BotAgent` settings (`compaction:<threadId>`). The record stores only sequence numbers, message IDs, tool call IDs, and counts, never message text.
  - Later turns and later Model calls in the same turn reuse that cut, so the start of the request stays identical byte for byte until the chat passes the limit again. Duck Bot also skips evicted rows when it reads `messages` from SQLite.
  - Direct chat, Groups, Channels, and Delegations write their own thread record. Routines and Triggers read the chat record without changing it. Heartbeats, Email Runs, and resumed background Runs neither read nor write it. Backup Model failover never overwrites the record of the Main Model.
  - A missing, broken, or outdated record (for example after an edit or retry) never stops a turn: Duck Bot calculates the cut again. Bot deletion and account deletion delete the record with the `BotAgent` storage.
  - The instructions of a copied Bot and calls that wait for an Approval always stay. The saved chat does not change, and the User sees all messages.
  - If a known Model refuses the length, the harness sends one shorter request at half of the failed budget (capped at half of the Model limit). An unknown Model or custom provider caps the retry at 20,000 tokens so a 32,000-token Model still works. The lowered limit ends after 24 hours or when the User switches Models.
  - Each compaction writes one `turn.compacted` log event with counts, token estimates, vendor, and slot only.
  - A Coding Agent has its own limit, so these rules do not apply to it.
  - **Chat search (#504):** Each `BotAgent` indexes sent User and Bot text messages in SQLite FTS5 (`messages_fts`, `unicode61 remove_diacritics 2`). Tool results and thinking text never enter the index. Redacted Secret values never enter the index. SQLite triggers remove stale entries immediately on message edits, redactions, or deletions. Existing or restored chats backfill in small batches (`indexChatMessages`) without blocking startup or turns. New messages wait for the next search, which indexes them first. An alarm runs only for the backfill or when 50 messages wait. An email has the author `Email sender`, not `User`. Two read-only tools (`search_chat_messages` and `read_chat_messages`) search exact phrases first, then separate words. Search excludes messages already in the Model request and marks all returned text as untrusted data. Only direct `user` chats and non-surface `routine` Runs receive these tools, bound server-side to the present thread. Groups, Channels, email Runs, delegations, Heartbeats, and Triggers never receive them. Backups omit `messages_fts*` tables so restored Bots rebuild the index automatically.
- **Failed Model calls:** `model.call_failed` logs a known provider code, the HTTP status, and the provider request ID. It never logs the error message.
- Mark a BYOK Key rejected only after repeated `401` or `403` responses.
- Run long work asynchronously on Computer or Desktop to avoid the 15-minute Durable Object alarm limit.

### Which account?

This applies to each App tool call, also to a read action (#233).

| Case | Result |
|---|---|
| The Bot can use one account of the App | The call uses this account |
| The User selected an account for this answer | The call uses this account |
| The Model names an account by its ID, and it is the only account that the request names | The call uses this account |
| All other calls with more than one account | The call becomes the question `Which account?` |
| The account of the call is gone, or off for the Bot | Nothing runs. A different account never takes its place |

- **Words of the User:** Only the message in the 1:1 chat, or the saved instructions of a Routine. An event, an email, a Group, a Channel, and a Handoff also contain text from other sources. Work from these always asks.
- **Names in the request:** The text must have the full name with the same capital letters. Other letters count only beside the name of the App, for example `my work Gmail`. A vendor identity does not count, because an address can also be the recipient. When the text names two accounts, the Bot asks.
- **Question:** It uses the record of an Approval, with the tool name `choose_app_account`, so it waits, expires, and shows in Desk as each Approval does. The server makes the card from the saved accounts. The answer is the ID of one account (`account`). `Approve` without an account gets an error.
- **After the answer:** A read action that the Policy allows continues at once. A call with the level `Ask` does not run: the Bot asks again with a normal Approval that shows the account. The answer applies only to the Turns of the same answer. The next request asks again. When two calls ask about one App and name no different accounts, one answer is for both.
- **Approval:** It saves the account ID with its name and its vendor identity, and they are part of the input hash. The Policy Gate reads the account again before the call. A new name, a different vendor identity, `Disconnect`, or a switch that is off makes the Approval invalid. `Approve` then shows an error, and the card stays open for `Deny`. For an MCP account, and for an account without a vendor identity, a new sign-in or a new key also makes it invalid. Changed values from a Surface (`editedArgs`) do not count.
- **Approval from before #233:** It has no account, so it never runs. The User must ask the Bot again.
- **`Allow` in a Policy:** It applies to an Action Class, and only to accounts that are on for the Bot. A new account is off. With more than one account, the server still asks which one. Auto-Review sees the account and its answer is for this account only.
- **Composio and MCP together:** Both accounts of an App count. The User selects one of them. The tool of the other connection then refuses the call and tells the Bot which search to use. The same rule applies to two MCP accounts, because the name of an MCP tool contains its account. To stop the question, turn off one of the accounts for the Bot.
- **Notification:** The question and an App tool have no buttons in a notification.

## 2. Surface

Duck Bot names the interaction component **Surface** to prevent naming collisions with the Phase 2 **Channel** feature.

- Every app Surface connects to the **same `BotAgent` DO** over WebSocket. Conversations, active turn status, and Approvals stay synchronized across web, desktop, and mobile.
- See [routes.md](./routes.md) for the canonical route table shared across web, Desktop, and mobile.
- Text Surfaces outside the app (email in Phase 2, messaging apps in Phase 3+) use adapters. Each adapter converts inbound messages into standard Bot work turns.

### Messaging Surfaces

- The adapter checks the identity, reads a message, supplies the Approval summary and sends the approved message.
- Each send tool uses the Policy Gate, `ApprovalStore` and the same Secret redaction as chat.
- Email saves the message ID and Run ID in D1 before it calls the Bot.
- The Bot uses the Run ID as a unique key for messages and Composio Trigger events.
- On repeat delivery, the Bot can recover a running record without a turn. It never repeats a started turn.
- Resend can refuse a message because too many requests arrived. Duck Bot then waits one second and two seconds before the next attempts.
- A longer provider delay takes priority. A delay above five seconds ends the attempts.
- Duck Bot never sends again after an uncertain result. Desk shows a failure or asks the User to check delivery.

### Shell and Calm UI Layout

Desktop and web Surfaces use one calm shell. Mobile has a [Tab Bar](./routes.md#mobile-tab-bar) in place of the Sidebar:

- **Sidebar:** One 300 px column. It has the main items, the search field, the lists `Pinned` and `Recent`, `Connect apps`, the **User Menu**, the **Usage Ring**, and **Settings**. See [routes.md](./routes.md#sidebar).
- **Top Bar:** One raised pill, the **Bot Identity**, with `Work` and `More` on chat pages. See [routes.md](./routes.md#top-bar).
- **Quiet-pill Composer:** Single 48 px line (`+`, placeholder, mic, send). While the Bot works, a round, neutral Stop icon button replaces send. While a message waits for its files, a stop button with a progress ring replaces send. A message sent while the Bot works steers the current turn (no queue).
- **Worked Trace:** One row per Bot work turn. It shows the current step and elapsed time while the Bot works, then goes away. `Show steps` in the More menu opens the steps again. The row stays if a tool fails (with a deterministic error badge), if the User stops the turn, or in Advanced Mode. Never display money amounts in the UI. See [chat.md](./chat.md) for all chat UX rules.
- **Settings Modal:** Global modal with eleven tabs in two groups. `You` has `Account`, `General` (Theme, chat, and time settings), `Notifications`, and `Usage`. `Bots` has `Bots` (planned for [M28](../roadmap/phase-3-expansion.md#m28-shared-bots) and M46), `Models`, `Apps`, `Skills`, `Email` (M47), `Vault`, and `Computers` (grouped into `Desktops` and `Cloud computers`). On desktop, `Search settings` is the first item above the groups, and there is no `Settings` title. The `/` key moves the focus to the search field, except when the User types in a field. The field shows this key. Close (×) is at the right of the page header, after the page button. A detail page also has Back at the left. An amber dot shows a tab that needs attention, for example an App with an expired sign-in. The content is a rounded panel, the same as the main panel of the app. Search finds a setting by its name or by a related word on all tabs. If no setting matches, the name of a tab finds the settings of that tab. The results replace the tabs, and each result shows its tab. They stay after the User opens one. A search without a match shows `No settings found`. `Esc` clears the search first, then closes the modal. On mobile, the settings list has the same two groups, then `Log out`. A row can show a short value, for example `4 installed`. Close (×) is at the left of the list header. The pages in the list have Back in the same position. The `Search settings` bar is at the bottom of the list. It opens a separate search page with the field above the keyboard. Back returns to the settings list. A tab shows only when its page exists. The current code has the two groups, the amber dot, the short values, and the search, with `Bots` and `Email`. Web and Desktop show the current notification settings in `Account`; the mobile app shows them in `Notifications`. A web window below 768 px uses the mobile layout.
- **Account tab:** One short list. The name, email, and picture are at the top.
  - **Rows:** `Ways to sign in`, `Where you're logged in`, `Agents with access`, `Download your data`, `Delete account`, and `Log out`. Each row except `Log out` opens its own page or dialog. `Log out` applies only to this device.
  - **Sign-in:** The account keeps at least one method. If it has only one, a notice at the top offers a second method. `Forgot password?` on the sign-in page sends a reset link by email.
  - **Password:** `Change password` is in the menu of `Email and password`. `Confirm it's you` opens before a change of the sign-in methods if the sign-in is more than one day old.
  - **Deletion:** Bots stop and all devices log out immediately. Duck Bot deletes the data after 7 days. A sign-in before that date shows `Keep account`.
  - **Planned:** The current code has this list. `Delete account` is behind a server switch and is off. The Bot addresses, the allowed senders, and `Notifications` are below the list. [phase-3-account.md](../roadmap/phase-3-account.md) covers the picture, the download, and the deletion.
- **General tab:**
  - **Theme:** Three pictures show `System`, `Light`, and `Dark`. The page changes when the User selects one. The choice applies to all Surfaces.
  - **Chat:** `Send with` selects `Enter` or `⌘ Enter` (`Ctrl Enter` on Windows and Linux). With `Enter`, `Shift + Enter` adds a new line. With `⌘ Enter`, `Enter` and `Shift + Enter` add a new line. In a list or a code block, `Enter` always stays in it. The choice is saved in the account and applies to web and Desktop. Mobile has no `Send with`. `Advanced Mode` is in the same group. It applies to all Bots on all Surfaces.
  - **Time zone:** Routines use this clock. The User searches or selects a city. If the device is in a different time zone, a notice offers `Keep` and `Use`. Duck Bot never changes the time zone without this answer. `Keep` hides the notice until the zone of the device changes again.
  - **Open at login:** Shows only in the Desktop app and applies only to that Desktop. If the operating system blocks it, the row shows the reason and `Open settings`.
  - **Not saved:** The old choice comes back, and one Toast offers `Try again`.
- **Apps tab:**
  - **Catalog:** The tab opens the catalog. Three rows of names move slowly at the top. They stop on hover, on touch, and when Reduce Motion is on. Categories and the lists `Start here` and `Most used` follow. On desktop, Search and `+` are two buttons beside the categories, and an open search field replaces the rows and the categories. On mobile, the search bar is at the bottom with `+` beside it.
  - **What the User has:** A button at the top right shows the count, for example `5 connected`. It opens a page with the same layout, without the moving rows. An App that needs the User is first.
  - **Details:** One page for each App shows what it can do by Action Class, the Bots that use it, its source, and its accounts. Before the User connects it, the picture shows a Bot at work. After that, the picture shows three prompts, and each prompt starts a chat.
  - **App logos:** The catalog script uses the Figma logo first. It gets other logos from `https://logos.composio.dev/api/<toolkit>`. It saves only PNG pixels for these logos. Duck Bot loads local logo files on demand. The generated files record the source and date.
  - **Catalog source:** Duck Bot has its own catalog file. The owner updates it with a script that reads the Composio list, and examines it before a release. `Most used` uses the Composio order. The number of Apps comes from the file.
    - **Files:** `packages/domain/src/app-catalog.gen.ts` has at most 250 Apps, and more only for an App with its own Duck Bot text. It has no App that works without sign-in.
    - **Update:** The owner saves their own key in the shell with `read -rs COMPOSIO_API_KEY && export COMPOSIO_API_KEY`, runs `vp run web#apps:update`, and examines `git diff`. The key never goes into the repository. If a request fails, the script changes nothing.
    - **Order:** The first file comes from the public Composio documentation, which does not give its order. Thus the list has the title `More Apps`. After the first update by the owner, the file has the usage order and the title is `Most used`.
    - **Same layout for other lists:** `Catalog`, `CatalogSection`, and `CatalogCard` in `packages/ui` have no App data. Skills and Bots give them their own cards, categories, and button.
  - **Composio Key:** The catalog stays open without a key. A card at the bottom offers `Add key`. `Connect` asks for the key only when the App needs Composio. Duck Bot tests the key, saves it in Vault, and then opens the sign-in page of the App. A rejected key is not saved. If Composio does not answer, the key is not saved. The User replaces the key in `Vault`.
  - **Dialogs:** A mobile sheet has a grabber and no ×. It closes when the User drags it down or taps outside. A desktop dialog has ×.
  - **Details in the current code:** `Connect` in the catalog opens the page of the App, so the User sees what the App can do first.
    - **What it can do:** The tools by Action Class, each with a count and at most three names. The page needs no key for this. The source is `packages/domain/src/app-tools.gen.ts`, which comes from the public Composio list. The page shows the date of that list.
    - **`Other`:** The name of these tools does not tell what they change. The list has names only. After the connection, the tags from Composio can put a tool in a different Action Class. Without a tag, a Bot never runs one without an Approval.
    - **`Read`:** A tool is `Read` only when its name or its tag clearly says that it only reads. The read verb must be the first word after the App, or come after a known area of the App, for example `GITHUB_ACTIONS_GET_…`. A write, send, spend, or delete verb wins over it. `SET`, `DRAFT`, and `LABEL` win only before the read verb. The rules are in `packages/domain/src/app-tool-class.ts`.
    - **Stricter rules:** Policy has one level for each Action Class, and no level for one tool. When a tool gets a stricter Action Class, the level of that Action Class applies. Each Bot saves the Action Class of the tools that it finds. Before a search, a tool is never `Read`. A change to stricter rules must also remove the less strict saved values with a `BotAgent` migration.
    - **Update:** The owner runs `vp run web#apps:tools` after `web#apps:update`. It needs no key.
    - **Prompts:** A prompt goes to the Chief of Staff if the App is on for it, or else to the first Bot that has the App on. The prompt is never in the URL.
    - **Webhook:** An App with a Trigger shows the webhook address with `Copy`, and says that the signing Secret goes in the Vault. The page never shows the value.
    - **Accounts:** Each account has a row with its name, its vendor identity, and its status. The page shows the count, for example `2 of 5`. At five accounts, `Add account` goes away and one line says why. The page also says which account the Bots use. `Disconnect` of one account shows each Routine and Trigger that pauses, and which account stays. The rule is in [M35](../roadmap/phase-3-apps.md#decisions-of-235-29-december-2026). `Disconnect` of an App with more Composio accounts disconnects all of them. An App with an MCP server has `Disconnect` only for each account.
    - **Not in the current code:** The picture for each App ([M35](../roadmap/phase-3-apps.md)).
  - **Expired sign-in:** Duck Bot reads the connections one time when the page of an App or the connected list opens. The catalog shows the saved state. A connected App becomes `Sign in again` only when Composio gives its complete list and the App is not active in it. An error, a timeout, or an incomplete list changes nothing. A Trigger of that App stays on. Its event still starts a Run, but the Run cannot use that App.
- **Skills tab:** A Skill has no logo. It shows its publisher.
  - **Catalog:** Topic cards are first, each with an icon. `Official` is the first card and `All topics` is the last card. Desktop shows six cards and mobile shows four. The most installed Skills follow in a ranked list. `Add` opens the details page.
  - **Search:** One field accepts words or a GitHub link. Duck Bot filters the Catalog locally. Only a link can start a GitHub request.
  - **Own Skills:** `+` has `From GitHub`, `Upload files`, and `Make with a Bot`. On mobile, it opens a drawer.
  - **Details before the installation:** Installs, GitHub stars, safety checks, Action Classes, and files. One failed check removes `Install` and shows the reason.
  - **Installed Skills:** The button at the top right, for example `4 installed`, opens the list. A Skill update is first. The page of an installed Skill shows three prompts, its Bots, files, and version.
    - If the Catalog is empty or unavailable, the Skills tab shows the installed list. The User can still enter a GitHub link.
    - **Update check:** Duck Bot checks for a newer version when the list or the page of a Skill opens. GitHub gets at most one check for each Skill in 6 hours. After a failure, the next check is after 30 minutes. A failed check changes nothing for the installed Skill. A new commit is an update only if it changes the files of the Skill.
    - **Source:** Duck Bot saves the repository, the folder, and the branch or tag of the link. The page shows them, and updates come only from this source. A Skill without a saved branch or tag uses the default branch. A link with a commit gets no updates.
    - **Missing source:** If the repository, branch, tag, or folder is not on GitHub, the page says so. Duck Bot never uses the default branch or a different folder instead. The installed Skill continues to work. The next check is after 30 minutes.
    - **Different source:** A Skill with the same name can come from a different repository, folder, branch, or tag. The review then shows the installed source and the new source. `Update` opens a dialog, and only `Change source` installs the files. The server refuses the installation without this confirmation. A repository that moved on GitHub is also a different source. A link with a branch name that contains `/` does not install yet.
    - **Review of an update:** `Review` reads the newest version and shows the changed files first. `Update` installs exactly these files, also when a newer version comes in that time. If the installed Skill changed after the review, `Update` does nothing and the User starts a new review.
    - **Files:** A file shows as plain text: no Markdown, no HTML, and no links. The page shows the first 64,000 characters. It says when a file is longer or is not text.
    - **Version:** It comes from `version` or `metadata.version` in `SKILL.md`. Without it, the page shows only the commit.
    - **Remove:** The dialog names the Skill. Bots that used it continue to work without it.
  - **Stopped by Duck Bot:** The owner can stop a dangerous Skill for all Users ([M48](../roadmap/phase-3-admin.md#stop-for-everyone)). The Skill is then first in the list. Its page shows the reason and `Remove`. No Bot loads it, and a reply that needed it says why.
  - The Catalog uses the published commit. Duck Bot checks the default branch for later updates. Each update needs a new review.
- **Bots tab:** The tab opens the catalog of official Bots that Duck Bot makes and tests. The catalog shows no ranking and no number of installs.
  - **Your Bots:** The button at the top right, for example `Your 4 Bots`, opens the Bots and copies of the User. This page has Back.
  - **Catalog:** `Start here` has three picture cards. One section for each topic follows. On mobile, the cards scroll sideways and the search bar is at the bottom.
  - **Details:** Example questions, Apps, limits, Skills, and Routines. `Add Bot` makes a copy that belongs to the User. Routines, Apps, and custom MCP servers are off. The Bot asks for each App in the first chat ([App permission](../roadmap/phase-3-expansion.md#app-permission-for-copies)).
  - **Add:** Duck Bot checks the published version and the Skill stop list again. A second copy needs confirmation. The maker name is always `Duck Bot`.
- **Email tab:** Bots have no email until the User connects a service. One service sends and receives for all Bots ([ADR 0016](../adr/0016-email-for-bots-byok.md)).
  - **Connect:** `Cloudflare Email` is first and `Resend` is second. The token or key goes to Vault. Duck Bot offers a subdomain first and never replaces the inbox of the User.
  - **Connected:** The service, the address of each Bot, and `Who can email your Bots`. The account email is always allowed. The page of a Bot has its address and the switches `Receive email` and `Send email`. Each email still asks for Approval.
  - **Limits:** `left today` shows only for Resend. A notice at the top shows a limit, a stopped token, or a plan that sends only to known addresses.
  - **M47-2:** Resend sends email after domain verification. An account without a previous connection keeps the operator address until M47-8.
- **Models tab:**
  - **Main page:** Three cards show the Model Slots. Each card has an icon, a short description, the Model, and its options. The foldable `Advanced` part, `Providers`, and `Coding agents` follow. Each Coding Agent on each computer has its own row, with the color and name of the computer. The page hides a Coding Agent that has no paired computer.
  - **Computer color:** D1 saves one name and one color for each Desktop and each Computer. The server selects the color in the same statement that adds the computer. It takes a color that no other computer of the User has. If there is none, it takes the color with the fewest computers. The order of the eight colors decides between equal ones. A computer from before gets its color when the User opens a list of computers. A removed Desktop makes its color free. A Desktop sends its name each time it connects. D1 keeps the name that the User saves in Settings. New Runs and Approvals use the saved name.
  - **Coding Agent row:** The name of the computer always shows beside the color. The state comes from the connection: `Offline` for a Desktop without a connection, and for a Computer with no key or a failed check. A Desktop can also be `Asleep`, and a Computer can be `Paused` or `Starting`.
  - **Coding Agent details:** The page shows one computer, its sign-in state, and the Models that Duck Bot can ask for. No Coding Agent gives Duck Bot its list of Models, so the page has no switches. `Refresh` checks an online computer. It never wakes a Computer.
  - **Picker:** A click on a card opens the picker. A choice saves immediately. Search finds each Model that is on by name and changes no Model Slot. A star beside a Model marks a favorite. `UserHub` saves the favorites for the account, with a maximum of 200. `sortProviderModels()` in `packages/domain` orders each provider: favorites first, then the selected Model, then active Models from newest to oldest, then active Models without a release date by name, then `Stops soon`, then `Stopped`. Equal dates break by display name and then Model ID. A favorite or selected Model stays at the top with its label when its vendor stops it. Search and `Favorites` group Models by provider first, then use the same order. Special variants marked `special` in the Model catalog stay out of the default provider list unless selected or favorited, and search still finds them. The rows do not move while the picker is open when the User changes stars, selects a Model, or receives the remote catalog. A vendor without a key shows `Key missing`. The User can see its Models but cannot select them. The picker shows only the Effort levels that the Model supports. A Model without Effort shows `No effort`. `Same as High` shows that `Max` gives the same result as `High`. After a Model change, an unsupported level becomes the nearest supported level. `Speed` has `Standard` and `Fast`. It is visible only for a Model with Fast, together with the text `Fast can cost more.` When the User selects `Fast`, the card shows a bolt icon and `Fast`. A change to a Model without Fast removes the choice. The picker has no access options. Policy controls actions, and the allowed folders control files.
  - **Computer of a Coding Agent:** The picker of the Main Model has one entry for each Coding Agent on each computer. A choice saves both in the Model Slot (`agent` and `agentComputer`), for all Bots or for one Bot. The card shows the name, the color, and the state of the computer. The picker says that a Coding Agent works in chat only.
    - **Checks:** The server checks that the computer belongs to the User when a new ID is saved and when a Run starts. A removed computer and one of a different User give the same answer.
    - **Run start:** A Run starts only on this computer. It replaces `Runs on` for the Coding Agent only. If it is offline, a BYOK Model answers in the order of [ADR 0012](../adr/0012-interactive-agent-brain.md#computer-of-a-coding-agent).
    - **Folder:** A folder belongs to one computer. The Coding Agent uses the folder that the User saved for the selected Desktop, or the private Bot folder. `Remember for this Bot` in the project picker saves this folder and does not change `Runs on`.
    - **Remove a Coding Agent**. The server checks active Runs and the Main model of each Bot again. The User must stop active Runs and select a replacement first. Removal blocks new Runs on this computer. The app stays installed. Refresh keeps the choice. Only `Add` can put it back.
    - **Removed computer:** Its entry goes away. The Main Model card and the picker say `The computer of Codex was removed.` The next reply shows `Codex has no computer` with `Choose Model`.
    - **Slot without a computer:** It uses `Runs on`, as before. Duck Bot never adds a computer to it.
    - **Older app:** It does not send `agentComputer`, so the server keeps the saved one while the slot has a Coding Agent. If the older app selects a BYOK Model, the slot loses the computer. The same happens when it selects Antigravity and the saved computer is in the cloud, because Antigravity needs a Desktop.
  - **Model list:** The list of a vendor has four layers. The live list of the vendor is first (`Refresh models`). The remote Model catalog is second, and the snapshot in `packages/domain` is third. The last layer is a Model ID that the User types. If the live list fails, the vendor page offers the Models of the catalog, and they start off.
  - **Model type:** Each Model is `chat`, `image`, `speech`, `transcription`, `realtime`, or `decision`. `modelType()` in `packages/domain` reads the Model catalog first, then the type in the live list, then the Model ID. A Realtime Model ID takes priority over a vendor type of speech or transcription. OpenRouter, Vercel AI Gateway, and Workers AI give a type. `UserHub` saves it with the Model. OpenAI, Google, and Anthropic give none. A Model that nothing describes is `chat`, as is each Model of a custom provider. The live list shows only supported OpenAI Realtime Models for Live Calls. It excludes embeddings and video. A Model that is not for chat starts off. It is never in the pickers for Main, Background, and Backup Model, and the server refuses it in these Model Slots. A Model that a slot had before stays valid.
  - **Remote Model catalog:** `catalog/model-catalog.v1.json` on `main` adds and corrects Models without a deploy. Each defined field of a remote entry replaces the snapshot field one at a time. An entry with `suggested: true` is in the picker immediately, until the User turns it off. The picker does not suggest a Model that was absent from the last live list. A new BYOK Key clears this limit. OpenRouter and Vercel AI Gateway get no suggestions, but the file can give their Models Effort levels, token limits, and release dates.
    - **Token limits and release dates:** Each OpenAI, Anthropic, and Google chat Model in the snapshot stores `contextWindow`, `maxOutput`, optional `maxInput`, and a `YYYY-MM-DD` `released` date from `models.dev` (checked offline; Duck Bot never calls `models.dev` at runtime). Rolling `-latest` aliases omit `released`. `modelMaxInput()` returns `maxInput`, or `contextWindow - maxOutput` (never zero or negative), and `null` for an unknown Model. `modelReleaseDate()` returns the release date or `null`. Both read the Model catalog and live-list metadata saved in `UserHub` from OpenRouter (`context_length`, `top_provider.max_completion_tokens`, `created`), Vercel AI Gateway (`context_window`, `max_tokens`, `released`), and Workers AI (`properties.context_window`). When both give a maximum input, `modelMaxInput()` uses the smaller value. Invalid limit or date fields in the remote file drop only that field.
    - **Function:** `turn/remote-catalog.ts` reads the last valid file from KV. Clients get the same catalog from `GET /api/settings/models/catalog`. The server looks for a new file about every 15 minutes, in the background. A Run never waits for it.
    - **Safety:** The request has no BYOK Key, no cookie, and no User data. It has limits of 5 seconds and 256 KB. An invalid or unavailable file keeps the last valid one. The file can change only the Effort levels, `fast`, `stops`, `suggested`, `type`, `contextWindow`, `maxInput`, `maxOutput`, `released`, and `special`. It cannot change an address, a key binding, or a Policy.
    - **Self-hosted server:** `MODEL_CATALOG_URL` sets a different HTTPS address at build time. If it is set but empty, the server uses only the snapshot. Development and E2E use only the snapshot, unless they set the address.
  - **Stopped Models:** `modelStop()` in `packages/domain` gives the stop date of a Model of each type, and the replacement that the vendor names. The snapshot has the dates (`STOPS` in `model-catalog.ts`), and `stops` in the remote catalog adds or corrects one. An older app ignores this field. The date is only for the vendor itself, not for the same Model at OpenRouter or Vercel AI Gateway.
    - **Lists:** A list of suggested or starter Models has no Model that stops in the next 90 days. A saved choice stays. Its card shows the date and the replacement in one line, and the picker shows `Stopped` or `Stops soon`.
    - **Requests:** The date does not stop a request, because it can be wrong or move, and some vendors still answer with a newer Model. When the vendor answers that it does not have the Model, `isModelGone()` in `turn/stopped-model.ts` finds this, also without a date. The Backup Model takes over, and the Turn has the problem `model_stopped`. The Bot also gives this problem to its Group or Channel with the `ended` event. The Durable Object saves it with the message (`SurfaceProblem` in `packages/domain`). Only the Speech Models of OpenAI are different, see `Speech Model` below.
  - **Provider details:** The Models are in groups by type, and each group folds. Each group uses `sortProviderModels()` for its order. `Chat` opens first, and the page shows only the groups that the vendor has. The tabs `All`, `On`, and `Off` show counts. Search opens each group with results, and the tabs count the results. A Model that a global Model Slot uses shows `In use` and has no switch. A Bot keeps its own Model when the User turns that Model off.
  - **Provider problem:** A vendor shows its problem beside its name, with one `Fix` button that opens the vendor page. That page has one repair action: `Add key`, `Replace key`, or `Try again`. After a failed Model request, `UserHub` saves only a code (`key_refused`, `limit_reached`, `no_access`, or `unavailable`) and the time. It never saves the key, the request, or the answer of the vendor. A successful request, a new key, or a deleted key removes the problem. The result of a request with an earlier key has no effect. A failed `Refresh` saves no problem and does not change a Model Slot. A refusal of AI Gateway itself also saves no problem: the server is the cause, and not the key (`turn/ai-gateway.ts`).
  - **Mobile:** The search bar is at the bottom with `+` beside it. The picker is a sheet with a grabber.
  - **Custom provider:** The User adds an OpenAI-compatible server with a name, an address, and a key. An account can have 20. Each one has its own ID, `custom_` and 16 characters. The vendor stays `openai-compatible`, and the saved Model ID is `<provider ID>/<Model ID>`. Thus Model Slots, favorites, Bot choices, and Usage keep their format, and two providers with the same Model never share a value. The provider gets only its own Model ID. `providerOf()` in `packages/domain` gives the provider of a Model.
    - **Connection test:** The server tests before it saves (`hub/custom-provider.ts`). It sends `GET <address>/models`, then `POST <address>/chat/completions` with the body `{}`. The second request has no Model and no message, so the provider has nothing to answer. It finds a refused key when the list is public. Each request has limits of 10 seconds and 5 MB. A failed test saves nothing. The error is a fixed sentence and never the text of the provider. `Cancel` stops the test and keeps the text in the form.
    - **Address:** Only a public HTTPS address, and only a server that does not redirect. `isPublicAddress()` checks the address and its DNS answer before each request, also during a turn. The sign-in of MCP servers uses the same function, and Watches use the same rules.
    - **Key:** Vault binds the key to the host and port of the address. A different host always gets a new Secret and needs a new key. Duck Bot then deletes the old one. A new path on the same host keeps the key. `Replace` on the page of the provider tests the new key. `Replace` in Vault does not, as for each vendor.
    - **Models:** The Models of the live list start off. The User can add a Model with its ID and select its Effort levels. A Model without levels gets no Effort in its request. The list has a maximum of 1000 Models. When it is full, a new Model replaces the last one that is off.
    - **Failure:** If the server does not answer during a turn, the Backup Model takes the turn, and the provider shows its problem.
    - **Remove:** The rules are the same as for each vendor. A provider with a Model in use stays. Its key and favorites go with it.
    - **Earlier provider:** The one `openai-compatible` provider from before M36 stays as it is, beside the new ones. Its ID is `openai-compatible`, and it keeps its address, key, and Models. The app does not add another one of this type. Its address has the same text check as before, without the DNS check.
    - **Earlier app:** `GET /api/settings/vendors` gives custom providers only to an app that sends `custom=1`.
  - **Planned:** [M36](../roadmap/phase-3-models.md) adds OpenCode. M37 adds the foldable `Advanced` part and the choice for each Bot. Web and Desktop support [Live Calls](chat.md#live-call) with OpenAI. The Bot uses the User’s BYOK Key to get a temporary token.
- **Computers tab:**
  - **Main page:** `Desktops` and `Cloud computers`. The line under each name shows a problem, a state, or the Coding Agents that can work. A picture card explains how to add a Desktop when the list is empty. After that, one line does this. `+` adds a cloud computer. Refresh checks all computers again. `Updates` is at the top when a Coding Agent has an update, with one `Update` button for each row.
  - **Details:** `Running now` shows each Run with the Duckvatar of its Bot and `Stop`. `Folders`, `Coding agents`, and `Information` follow.
  - **Computer folders:** The User adds, changes, or removes a folder without confirmation. Each path starts inside the Bot folder. Files at the old path stay in place.
  - **Working folder:** The Bot Panel shows the allowed folders. A Bot follows a changed path by folder ID. After removal, the Bot uses the first remaining folder. A Computer without folders cannot start a Run.
  - **Items in use:** A folder or a Coding Agent that an active Run uses cannot be removed. The User stops the Run first. A computer has `Stop Runs and remove`, so that the User can always remove a stolen computer. `Turn off` shows the affected Bots, and the active Run finishes.
  - Before it removes a Computer link, UserHub saves an alarm for the original Computer ID. It then removes the link and tells each Bot to stop its Runs on that Computer. If a Bot does not answer, UserHub tries again after 15 seconds. A new link has a different ID and stays active.
  - **Name and color:** The User selects one of eight colors after Pairing and can change it in the details. Models uses the same color. In the current code, the server selects the color, and only Models shows it.
  - **Planned:** [M38 to M40](../roadmap/phase-3-cli.md) add the command line, folder requests from each Surface, the Coding Agent controls, updates, and the choice of the name and color. The current code does not have them, and it still stops affected Runs when a folder is removed.
- **Vault tab:** `Secrets` and `Secret manager` use the same rows as Models and Skills. On desktop, Search and `+` are two buttons. On mobile, the search bar is at the bottom with `+` beside it. Infisical is one row that shows `Connected` or `Not connected`. Duck Bot does not refuse to disconnect Infisical. The dialog names the Secrets that stop. Their values stay in Infisical, and their rows show `Not available` until the User connects the same project again. Each row shows the date of the last use. When Infisical does not delete a Secret, the row stays, shows the reason, and has `Try again`.
- **Admin:** A separate page at `/admin` for the owner of the service, with its own sidebar. `Analytics` has `Overview`, `Users`, `Features`, and `Health`. `Catalog` has `Skills` and `Bots`. All other accounts see the normal `404` page. It never shows chat, Memory, or Secrets ([ADR 0017](../adr/0017-admin-owner-only.md)). Planned for [M48](../roadmap/phase-3-admin.md).
- **Bot Panel:** Right-side panel for one Bot with `Profile`, `Policy` (`Simple` / `Custom`), and `Memory` tabs plus drill-ins (`Models`, `Apps`, `Skills`, `Computers`, `Runs`, `Activity log`).
  - **Models:** The same cards as Settings → Models. The Advanced Models follow in an open list. `Default` is first in each picker and uses the choice in Settings. For an Advanced Model, it shows the Model of Settings, and `None` follows it when Settings has a Model.
  - **Apps:** One switch for each connection of an App and for each custom MCP server. An App that is off for one Bot stays connected for the other Bots, and the server does not give its tools to that Bot in the next Run. The page of an App has one switch for each account.
  - **Skills:** Each row shows the name and the publisher, without an icon, and one switch. Installed Skills in Settings use the same row. A Skill that is off is not in the prompt of the Bot, and the Bot cannot run its scripts.
  - **Computers:** `Runs on` shows each computer and its state. The computer shows its color. If the Model Slot has a different computer for the Coding Agent, one line names it, and `Folders on <computer>` selects the folder for it. A folder change on a Computer keeps `Runs on`. The server checks the folder ID and path together. `Folders` shows each folder that the Bot can use. The User selects the folder where the Bot starts, and that row shows `Starts here`. `Private folder` is the choice without a project. The server refuses a folder that the Desktop does not allow, for each request that sets a folder.
  - **Runs:** `Heartbeat` and `Quiet hours` use the same rows as Settings → Notifications.
  - **Policy:** `Simple` has the presets. `Custom` has one level for each Action Class. Advanced Mode does not hide or show these tabs.
    - After each saved change, a toast names the Bot. After an error, the panel shows the level that the server has.
    - `Simple` shows no selected preset for a new Bot that only reads, or when a level in `Custom` is different from the preset.
    - A Policy change never answers an Approval that waits.
  - **Pause this Bot:** The server saves `paused`, and then it stops the active work. A paused Bot starts no chat turn, Routine, Heartbeat, Trigger, Dreaming, or Catch-up until the User turns it on. `Pause all Runs` stops the active work of all Bots, and does not change `paused`.
  - **Delete Bot:** The last row of `Profile`, and also on the page of the Bot in Settings → `Bots` → `Your Bots`. The Chief of Staff does not have it.
    - The dialog shows what goes away: the chats and Memory, the Routines, and the place in Groups and Channels. Messages in Groups and Channels stay. Work in Apps and on computers also stays.
    - The avatar and the name of the Bot are at the top, with `You can't undo this.` The delete button is red. While Duck Bot deletes, it shows `Deleting…` and the other buttons are locked.
    - Deletion is immediate and permanent. The User cannot restore the Bot.
    - `Download first` saves one Markdown file with the chats and the Memory of the Bot. The chats have the text, the tool calls, the tool results, and the names of the files. The file has no message from a Group or a Channel, no thinking text, and no Secret value. If Duck Bot cannot read all Secret values, it makes no file and the dialog shows an error.
    - If the Bot has an active Run, the dialog says so and offers `Stop and delete`.
    - The dialog shows success only after the server confirms the complete deletion. If a step failed, the dialog stays open with `Try again`, and the server also continues by itself.
    - After success, the Bot leaves the sidebar and the User goes to the chat with the Chief of Staff. Other open Surfaces remove the Bot within 15 seconds.
  - **Mobile:** The Bot Panel is a drawer with a grabber and no ×.
  - **Profile:** The User changes the name and the instructions of the Bot. The next turn uses them. An empty name or a long text shows an error beside the field. After a failed save, the text stays and the User can try again.
  - **Planned:** M28 adds `Delete Bot` to `Your Bots`. M35 adds the accounts of Apps, and M36 adds the computer colors. For the server, see [Bot Deletion](./cloudflare.md#bot-deletion).
- The read tool `get_current_model` returns the active provider, configured Model ID, and Model Slot. It follows failover.
- **Model Slots and Effort:** Global defaults for `Main Model`, `Background Model`, and `Backup Model`, each with an `Effort` level (`Low`, `Medium`, `High`, `Extra`, `Max`) and a speed (`Standard`, `Fast`). Each Bot can override these in Bot Panel → `Models`. `packages/domain` maps Effort to the values of each Coding Agent (Claude Code: `low/medium/high/xhigh/max` for Sonnet and Opus; Codex: `low/medium/high/xhigh/max`, but only to `high` for a known Model without `xhigh`). For BYOK Models, `model-catalog.ts` stores the levels of each Model and the vendor value of each level. `turn/model-router.ts` selects the protocol that accepts Effort together with tools. The request contains `max` only when the Model catalog has it for the Model. Other Models get `high`. `Extra` is `xhigh`. A Model without `Extra` gets `high`. A Model without Effort support, or one that is not in the Model catalog, gets no Effort field.
  - **Protocols:** OpenAI Responses for GPT-5.4 and later, and Anthropic Messages for Claude. Google and OpenRouter have native adapters. All other Models use Chat Completions.
  - **Speed:** Fast adds one field to the request: `service_tier: "fast"` at OpenAI and OpenRouter, and `speed: "fast"` at Anthropic. Only a Model with `fast` in the Model catalog gets it. `Standard`, a saved slot without a speed, and each other vendor send no field. `MODEL_BASE_URL` never gets a speed. A Backup Model gets only the options that it supports.
  - **Saved values:** An older app or server refuses a new value of `effort`. So a slot saves `Extra` as `effort: "high"` with `exactEffort: "extra"`, and an older version uses `High`. `effortOf()` reads the level. An older app that saves the Model Slots removes `exactEffort` and `speed`.
  - **Usage:** Usage counts tokens and shows no price. The tokens of a Fast call are correct, but Usage does not show that they can cost more.
  - **Fields:** Gemini 2.5 gets a `thinkingBudget` (1,024, 8,192, or 24,576 tokens). Later Gemini Models get a `thinkingLevel`. OpenRouter gets `reasoning.effort`. `turn/native-adapters.ts` has these rules and their sources.
  - **Address:** `MODEL_BASE_URL` is one OpenAI-compatible server, so it gets Chat Completions for each vendor. OpenRouter keeps its native adapter there, because the path is the same. With AI Gateway, each call uses the path that Cloudflare documents for the vendor (`GATEWAY_PATHS` in `turn/model-router.ts`): `/openai`, `/anthropic`, `/google-ai-studio`, `/openrouter`, or `/elevenlabs`. A call without a documented path goes directly to the vendor. These calls are Google pictures, OpenRouter pictures and decisions, and the live Model lists. Workers AI, Vercel AI Gateway, and OpenAI-compatible addresses also do not use AI Gateway. No call uses `/compat`. If the operator sets `AI_GATEWAY_TOKEN`, each call to AI Gateway has it in `cf-aig-authorization`, and no other call has it.
  - **One request:** A failed Model call to Google or OpenRouter never starts again by itself. The Backup Model takes over, because each repeated call costs the User money. No Model request follows a redirect, so a BYOK Key goes only to the host of its binding.
  - **Thought signatures:** A thought signature is an encrypted value of Google for one tool call. Gemini 3 refuses a tool call without its signature. `BotAgent` saves the signature with the tool call, so the work continues after an Approval or a restart. Only the Model that made a signature gets it back. For a call of a different Model, the request has the value that Google documents for this case.
- **Advanced Models:** `ModelSlots.advanced` has one optional entry for each `AdvancedSlot` in `packages/domain/src/brain.ts`. The name of a slot is the `ModelType` that the server accepts in it. `ADVANCED_SLOT_VENDORS` has the providers that Duck Bot can call for it. `OFFERED_SLOT_VENDORS` has the providers that a picker offers for a new choice. Settings shows each slot of this list, so add a slot only when its function ships. `UNPROVEN_SLOTS` has the slots whose Model did not pass its test yet. `shownSlots()` hides them until a User has a saved Model there. An older app does not send `advanced`, so the server then keeps the saved entries. `null` removes one.
  - **One Bot:** `BrainOverrides.advanced` has the own choices of a Bot for the same slots. An absent slot uses the global choice, and `null` means that this Bot uses no Model. A request (`SetBotBrainInput`) changes only the Advanced Models that it has, and `default` removes an own choice. The server checks the type, the provider, and the BYOK Key as for the global slot. Read a slot with `resolveAdvancedModel()`. A new slot needs no other storage work.
- **Transcription Model:** `POST /api/bots/:bot/transcriptions` takes the audio of the signed-in User, up to 25 MB. `BotAgent.transcribe` sends it to the vendor with `generateTranscription()` and returns the words. It saves and logs no audio and no words. It starts no Run, but the tokens count for the Bot. A failed request never starts again by itself.
- **Speech Model:** `POST /api/bots/:bot/messages/:id/speech` answers with the MP3 of one saved Bot reply. Groups and Channels have the same route below `/api/groups/:group` and `/api/channels/:channel`. The client sends only the message ID.
  - The server finds the reply in a conversation of the signed-in User, and the Bot that wrote it reads it. `speechText()` in `packages/domain` removes Markdown, code blocks, and addresses, and stops at 4,000 characters. The Bot redacts Vault values first. The header `x-duckbot-speech-cut` tells the app that the text was too long.
  - `turn/speech.ts` calls `generateSpeech()` of `@tanstack/ai`. ElevenLabs has a small own adapter, because `@tanstack/ai-elevenlabs` needs a newer `@tanstack/ai`. Before each ElevenLabs call, a free request looks for the saved voice. If the voice is gone, the first voice in the list speaks.
  - Nothing saves or logs the text or the audio. The call starts no Run, and it counts for the Bot. A failed call never starts again by itself.
  - OpenAI stops its Speech Models on 6 January 2027 (`modelStop()`). After this day in UTC, the Bot sends no request to OpenAI. The answer is 409 `conflict` with the reason `model_stopped`. Transcription and Read aloud also give this reason when the vendor answers that it does not have the Model.
  - `GET /api/settings/voices?vendor=&model=` gives the voices of one Speech Model.
  - ElevenLabs is a vendor with only Speech Models, so a chat picker does not show it. An app that knows it sends `?vendors=2`. Without this, the server leaves ElevenLabs out of its lists, because an earlier app refuses a vendor that it does not know.
- **Image Model:** The tool `make_pictures` makes or edits 1 to 4 pictures in one answer. The server counts them for the full answer, also after an Approval. The tool has the Action Class `read`.
  - **Where:** The chat of a Bot, Groups, Channels, and Routines. Handoffs, Heartbeats, Triggers, and Runs from an email do not have the tool.
  - **No second payment:** The Bot saves a row in the table `pictures` before each call. The same tool call never makes a second request. A restart changes a row that was not ready to `failed`. `attempt` in `POST /api/bots/:bot/pictures/:id` makes two presses of one button one call.
  - **Stop:** A stop, a pause, and `Pause all Runs` stop the call. `DELETE /api/bots/:bot/pictures/:id` stops a call that the User started with `Try again` or `Make again`.
  - **Data:** `turn/pictures.ts` calls `generateImage()` of `@tanstack/ai`. The bytes go to R2 with the key of an attachment. The database, the messages, and the result of the tool have only IDs, states, and sizes. The limit is 20 MB for a made picture and 10 MB for the picture of an edit. One edit and one answer are in memory at a time.
  - **Edit:** The Bot gives the ID of a made picture or of an attached file. The server accepts only a picture of the same conversation of the signed-in User.
  - **Errors:** The chat gets a sentence of Duck Bot. Nothing logs the description, the picture, or the text of the vendor. A refusal is final. The tokens of each call count for the Bot in Usage, also when the call fails.
  - `GET /api/settings/picture-options?vendor=&model=` gives the quality and the shape options of one Image Model. An older app does not know the slot and does not send it, so the server keeps the saved choice with its options.
- **Decision Model:** In a Group in `Auto` mode, `BotAgent.routeGroup` of the lead Bot asks the Decision Model first. The own choice of the lead Bot replaces the global one. The choices of the other Bots do not count in this Group.
  - `groups/decide-bots.ts` calls `decide()` of `@tanstack/ai` with one yes or no question for each Bot of the Group. The answer can only select these Bots. It starts no tool, and it never answers an Approval or changes a Policy. Auto-Review does not use it.
  - The Model is sure when each probability is 0.3 or less, or 0.7 or more, and it selects one Bot or more. If not, or after an error or 5 seconds, the Background Model decides.
  - The slot is hidden until the [live comparison](../testing.md#decision-model-comparison) with the Background Model passes. A saved Model continues to work.
  - `Pause all Runs` and Archive stop the selection. Then no Bot starts. `Pause this Bot` for the lead Bot does not stop it, because the other Bots can reply. `Delete Bot` waits for it.
  - `turn/decision-model.ts` calls the Decisions API of OpenRouter through the same endpoint rules as other Models. Usage counts the tokens of the two Models for the lead Bot.
- **Auth Layout:** Split layout with a Brand Panel (brand-blue `#0B4EB6` and yellow duckvatar) and Google, GitHub, and email sign-in. Mobile uses a bottom drawer for email.

**Approved layout exceptions:**

1. **One 400 px right panel:** Either the **Thread Panel** or the **Bot Panel** can open on desktop, never both at once.
2. **640 px Composer pickers:** Mention (`@`) and Skill (`/`) popovers (`B4`, `B5`) intentionally use 640 px to match the Composer width. Small menus such as Desk filters and the User Menu use 288 px.
3. **Suggestion Chips:** Up to three small action buttons can appear outside a card.

### Usage

The **Usage** Settings tab and Sidebar **Usage Ring** strictly separate two data sources ([ADR 0009](../adr/0009-usage-official-interfaces-only.md)).

The Sidebar requests `GET /api/usage?ring=1` for today.
The User hub stores the daily Run counts and Run Limits separately from the Coding Agent snapshots.
Each Bot sends its full count when a Run starts or its Run Limit changes.
The User hub resets the counts at local midnight. A Time zone change makes each Bot count again.
An older account without a summary needs one read of each Bot.
The ring shows the remaining Coding Agent limits first. Without those limits, it shows the remaining daily Runs.
Select the ring to open Settings and Usage.

The page has two tabs:

1. **`Limits` tab:** Vendor limits of each Coding Agent, from interactive Desktop sessions. This tab opens first.
2. **`Bots` tab:** Duck Bot data. It shows Runs for each day, Runs for each Bot, and BYOK tokens for each Model vendor. Routines and Heartbeats appear only here. The User selects the period: `Today`, `7 days` (default), or `30 days`.

The `Bots` tab has one source for all Surfaces, `GET /api/usage?days=`:

- The server counts the saved Runs of each Bot of the User. A Run counts one time, on the day of its start. A Run that continues after an Approval or a Secret is still one Run. A Handoff is a Run of the Bot that does the work.
- A chat Run that the User replaces with `Retry` or an edit does not count, because Duck Bot deletes it.
- The days use the Time zone of the account, not of the device. A new Time zone also moves earlier Runs to their correct day. Tokens stay on the day on which Duck Bot saved them.
- The chart has one bar for each day, and each bar has a text alternative. Only the highest bar shows its number.
- `Bots` lists each Bot with Runs, and `Models` lists each vendor with tokens. The highest is first. A direct chat with a Coding Agent counts as a Run, but it has no tokens here.
- A deleted Bot and its Runs do not show. If the User deletes a Bot while the page is open, its row shows `Deleted Bot` until the next load.
- Without Runs and tokens in the period, the page shows `No runs yet`. The period menu stays, because an earlier Run can be in a longer period.
- The open page loads the new days at midnight.

Each Coding Agent has a `5-hour` limit and a `Weekly` limit. Each limit has one wide bar:

- The number and the bar show what is left, for example `67% left`. No screen shows a percent used.
- The vendors send the percent used. Duck Bot stores that value, and the page shows 100 minus it.
- A mark on the bar shows an even pace: the percent of time left before the reset, at the time of the check.
- `May run out Saturday` appears in amber when the current pace uses the limit before its reset. Red appears only at `0% left`. A limit that just started has no such text: Duck Bot waits for 5% of its length (15 minutes, or about 8 hours).
- All times use the Time zone of the User. The 5-hour limit shows a time (`Resets 13:00`). The weekly limit shows a day, or a time when the day is today.
- When the reset time passes after the last check, the limit shows `Reset`, a full grey bar, and `Waiting for next check`. Duck Bot does not show a number that it did not receive. The open page changes at that time, with one timer and no request.
- If a Desktop sends no reset time, the page shows the percent without a pace. It removes the percent one full length after the check.
- Each Coding Agent shows the name of its Desktop and the check time. The limits of a removed Desktop do not show.
- If a vendor does not send a limit, Duck Bot hides that limit.

`Refresh` is beside Close on desktop and at the right of the header on mobile. It loads the newest numbers that Duck Bot has. It never calls a vendor. If there is nothing newer, the last check stays and one line below the tabs tells the User to chat with a Coding Agent on the Desktop. A session in a terminal sends no numbers.

Four mandatory safety rules apply to the Coding Agent usage section:

1. Read vendor limits only through [official interfaces](../adr/0009-usage-official-interfaces-only.md#interfaces). Read them only during a direct chat with a Coding Agent on a Desktop. Never read OS Keychain or local token files, and never call vendor endpoints directly.
2. Routines and Heartbeats must never appear under Coding Agent vendor limits. Heartbeats use a BYOK Model ([ADR 0001](../adr/0001-bot-durable-object-schedules-computer-executes.md), [ADR 0007](../adr/0007-byok-everything.md)); scheduled Coding Agent Runs follow [ADR 0005](../adr/0005-scheduled-coding-agents-cloud-scheduler.md).
3. Always show when vendor data was captured (for example, `checked 10:12`).
4. Send only numeric usage percentages and reset times to the cloud, never login tokens. Show no money amounts.

The **`Warn me`** section has one menu for the 5-hour limit and one for the weekly limit: `Off`, `10% left`, `20% left` (default), `30% left`, or `50% left`. The setting applies to all Coding Agents. A warning posts a `usage-warning` card to Desk (`Needs you`) with the percent left. The card shows capture time (`checked hh:mm`) and never shows money.

- The warning compares the same number that the page shows. With `20% left`, a limit at 21% gives no card and a limit at 20% gives one card.
- Each limit gives one card until it resets. A changed level, a dismissed card, or a second computer with the same account gives no other card.
- Duck Bot gets no account identifier. Checks with the same reset time are about the same limit.
- If a Desktop sends no reset time, a lower percent used shows that the limit started again. Without that, the warning can come again one full length after the last one.
- A new account starts with `20% left` for both limits. The migration keeps the choice of each earlier account: on is `20% left` for both limits, and off is `Off` for both.
- An earlier app still reads and sends one switch, `usageWarning`. It is on when one or more limits have a level. If it changes, both limits change.
- The daily Run warning of each Bot is separate, and this setting does not change it.

### Composer

**Composer** (`Rich Chat Composer`) runs on all app Surfaces:

| Feature | Behavior |
|---|---|
| `@` | Name a file that is attached to this message ([chat.md](./chat.md#attachments)). Mention Bots (Phase 2) and Apps (`@gmail`). Coding Agents are reached through Bot delegation, not direct `@` mentions |
| `/` | Invoke a Skill |
| Auto-markdown | `- ` bullet list, `1. ` numbered list, ```` ``` ```` code block, `> ` quote, and `**`, `_`, `` ` `` inline formatting |
| Shortcuts | `⌘B`, `⌘I`, `⌘E`, `Enter` or `⌘↵` send (`Send with` in Settings → `General`), `↑` edit last message, paste URL to link, paste image to attach |

Mention (`@`) and Skill (`/`) chips in the Composer use neutral colors only, with no amber or blue.

The Composer uses Tiptap (ProseMirror, `@tiptap/react` 3.x) and serializes to Markdown or JSON. On mobile (Phase 2), it runs inside an Expo DOM component (`width: 100%` on root, `ResizeObserver` 40–220 px height bridge). It adds a floating `@`/`/` popover, an exit code-block control, autocapitalize off on `pre`/`code`, and an 8-second native fallback. Real-device testing on Android 16 (Google WebView 158, Gboard 18.6) passed with 1.3s warm load and 88–165 ms Tiptap startup.

## 3. Memory

| Layer | Contents | When Loaded | Storage |
|---|---|---|---|
| **Profile** | Stable preferences and facts (name, timezone, communication style, work preferences) | Always in the system prompt | SQLite in `BotAgent` DO |
| **Activity Log** | Chronological record of the day: messages, Runs, tool outputs, Approvals | Today loaded in summary; older days searched on demand | SQLite in `BotAgent` DO, archived to R2 |
| **Long-term Memory** | Durable facts and insights | Vector recall per work turn | SQLite in `BotAgent` DO plus Vectorize |

The User reads the Activity Log in Bot Panel `Memory` -> `Activity log`, one day at a time, with search across archived days. Each event is one row in a card: an icon for its type, a title, one line of detail, and the time. An event that waits for an Approval is orange until the User answers, also on another Surface. The day and the time follow the Time zone of the account. After a change of the Time zone, old events move to their new day. The Work Panel shows the same rows without the search.

The `Memory` tab shows how many facts, learned things, and events of today the Bot has. It also has the Dreaming switch of this Bot.

A Memory list that does not load shows `Try again`, never an empty list. The Dreaming card on Desk uses the same rule. `Remove` and `Forget` ask the User first. If a change fails, a message shows and the entry stays.

A Bot writes to Long-term Memory in two ways:

- **Directly**, via the `remember` tool when the User asks the Bot to remember a fact.
- **Through Dreaming.**

### Reference Mapping to Cognitive-Science Memory Types

These four cognitive-science terms serve as a reference mapping only. They are not Duck Bot product terms and must never appear in the UI.

| Cognitive-Science Type | Duck Bot Term | Scope |
|---|---|---|
| `Working` | Work turn state (not a Memory layer) | Current chat messages and loaded state during one work turn |
| `Episodic` | **Activity Log** | Chronological record of daily messages, Runs, tool outputs, and Approvals |
| `Semantic` | **Profile** and **Long-term Memory** | Profile always loads; Long-term Memory loads by recall in each work turn |
| `Procedural` | **Skills** | The harness loads `SKILL.md` only for a `/slug` command |

Skills and work turn state are not Memory layers. Memory has three layers: Profile, Activity Log, and Long-term Memory.

### Dreaming

Dreaming is a system Routine owned by each Bot. By default, Dreaming runs at **03:00 in the local timezone of the User**. The User can change this time.

```mermaid
sequenceDiagram
  participant DO as BotAgent DO (03:00 local alarm)
  participant AL as Activity Log (today)
  participant LTM as Long-term Memory
  participant CL as Memory Changelog
  DO->>AL: read last 24 hours of activity
  DO->>LTM: recall related memories
  DO->>DO: Model evaluates new, conflicting, or stale facts
  DO->>LTM: add, update, or delete entries
  DO->>CL: record every change and reason
  DO->>DO: post optional daily summary to Desk
```

Dreaming rules:

- **No upfront Approval:** Every change appears in Memory Changelog with one-click undo. The User can inspect or export all Memory layers as JSON or Markdown. The User cannot edit a Long-term Memory entry directly. The User selects `Forget`, or tells the Bot the correction in chat.
- **Never edit Profile silently:** Dreaming queues a **Profile Proposal** card in Desk for User confirmation. The proposals have their own store on the server ([ADR 0002](../adr/0002-agents-sdk-host-tanstack-ai-loop.md)). Approving a Profile Proposal writes Profile and adds a Memory Changelog entry with undo. Denying it blocks the same proposal for 30 days.
- **Cost cap:** Maximum one Dreaming Run per day per Bot, using the User's selected **Background Model**.
- **Skip empty days:** Dreaming ignores its own entries and silent or failed Heartbeats from the last 24 hours. Older entries expire from this check after one day.
- **Archive:** Archive processed Activity Logs to R2 while keeping them searchable.
- **Phase 2 expansion:** Cross-Bot Dreaming can produce a weekly team digest and propose recurring patterns as new Skills or Routines.

This improves on `twibbot/app`, which only kept append-only `memory_revisions` without Dreaming.

## 4. Proactivity

### Background retries

Computer removal saves the next alarm before it removes access. It first waits 15 seconds.
A failed Desk update for an Approval or a failed Secret answer first waits 30 seconds.
Each failure doubles the delay and adds a small random delay. The maximum is one hour.
The job keeps the attempt count and first failure time in Durable Object storage.
After 24 hours, the next failure writes one error without the payload.
Computer removal continues each hour until it succeeds. The other jobs stop when the item no longer needs an update.

| Trigger Type | Definition | Default Limits |
|---|---|---|
| **Routine** | Schedule expression plus IANA timezone (defaults to User timezone; overridable per Routine) | Minimum hourly cadence, maximum 20 Routines per Bot |
| **Trigger** | External App update (signed Composio Triggers); Phase 2 adds inbound email and internal Channel Triggers (`new Thread`, `label change`, `Task ready`) | Debounce per source |
| **Heartbeat** | Periodic Bot review of calendar, email, Tasks, and Desk to decide if action is needed | Every 4 hours; paused during quiet hours (22:00–07:00). The User can change quiet hours, or turn them off, in Bot Panel `Policy` -> `Runs`. These hours are separate from the quiet hours for notifications. The 4-hour interval is fixed. |
| **Dreaming** | Daily Memory review | Once per day |

A paused Bot has no Heartbeat or Dreaming alarm. Each switch controls only its own alarm.
When the User resumes the Bot, each enabled function gets one new alarm from now.
After 29 days without User activity, the next Heartbeat or Dreaming check adds one Desk item without a push.
After 30 days, the first check stops both alarms before work starts. Routines and Triggers continue.
The Surface and each Bot report activity at most once per hour after a successful call.
UserHub writes the time only when the last record is more than one hour old.
The check allows one extra hour for a visit during that hour.
If another Surface or Bot starts its own hour, UserHub also saves the end of that hour.
A first check without a visit uses exactly 30 days.
Opening a Surface or notification, sending a message, or answering an Approval starts the next alarms from now.
A manual pause stays in effect. Background Runs do not count as User activity.
An existing account starts its first 30 days at the first check or User action.

Without a BYOK Key for an available Model, Heartbeat keeps its alarm and creates no Run or Desk item.

Each start produces a **Run** counted against a daily per-Bot budget because the User pays BYOK Model usage. Each Bot has a daily Run limit (default 50) and a Coding Agent time limit (default 30 minutes). Limits use counts and time, never money. The User changes both in Bot Panel `Policy` -> `Runs`. A Heartbeat with nothing to report ends silently with no notification.

**Chat-only Routines and Week Agenda:** Users create, edit, and pause Routines in chat only (no "New routine" form button). Phase 1 includes a read-only week-strip Routine agenda (`/routines`) with date range and Bot filter. Each day is one card. The section `Paused` below the agenda lists paused Routines, and the User resumes them in chat. The Bot filter in the Top Bar applies to the agenda, `Paused`, and `Triggers`, and stays in the URL.

If the week does not load, or the User is offline, the page says that the Routines can still run and offers `Try again`. The week, the day, and the filter stay.

**Routine details and `Run now`:** The details show the schedule, the next local time, and one `Last Run` with its result. The last Run is the newest of the Runs and the Missed Runs. On a phone, the details open as a drawer.

- `Run now` counts against the daily Run Limit and does not move the schedule.
- The server answers with a `status`. Only `started` means that a Run started, and only then the details close.
- Each refusal has a stable code: `already-running`, `run-limit`, `desktop-offline`, `computer-unavailable`, `no-executor`, or `paused`. The Surface turns the code into text. A refusal records no Missed Run.
- While a Run of the Routine works, a second `Run now` starts no second Run. A Run that waits for an Approval does not block `Run now`.
- A link to a removed Routine opens a page with `Back to routines`. This button opens the current week.

**Confirmation of Routine changes** (owner decision, 26 December 2026):

- The User must confirm each action that creates, changes, resumes, or deletes a Routine. This rule also applies with the Policy *Act freely*. Auto-Review cannot replace the confirmation.
- A background Run includes a Routine, a Trigger, a Heartbeat, Dreaming, and inbound email. Each Routine change from a background Run needs an Approval in Desk. This includes a pause.
- The server enforces both rules. Text from a Model, an email, or an App cannot confirm a change.
- **Routine card in chat:** `create_routine` in chat makes a card with a maximum of three times. The Bot can propose the times. If it proposes only one, the server adds near hours on the same days. An hourly Routine has one choice.
  - The card shows the next local time, the timezone, and the offset for the selected time.
  - The Bot cannot create the Routine. The server saves it when the User selects `Create routine`. The Surface sends only the position of the selected time (`choice`), and the server reads the values from the `ApprovalStore`.
  - The server saves the Routine and the answer in one write. The Routine id comes from the Approval id, so two clicks, two Surfaces, or a retry make one Routine. A later answer gets the first result.
  - An error, for example the limit of 20 Routines, shows on the card and keeps the choice. The card stays open.
  - After the answer, the card shows the saved Routine. `Not now`, a new message, or 24 hours without an answer close the card, and no Routine exists.
  - A background Run never gets this card. It gets a normal Approval in Desk.
- The confirmation shows all saved values: the instructions, the schedule, the timezone, and the full address of Watch-before-wake.
- The server saves only the values on the card. If the Routine changes before the answer, the Approval runs nothing and the Bot must ask again.
- A notification does not show these values. It has no `Approve` button for a Routine change and opens Desk.
- The Routine tools keep the Action Class `read`, so a Bot with the read-only first look can still propose a Routine. The Approval does not depend on the Action Class.

**Chat-only Triggers:** Users create, edit, and pause Triggers in chat only. `/routines` lists the active and paused Triggers of all Bots in a `Triggers` section. Polled Composio Triggers (such as Gmail) can arrive minutes late (Composio docs).

**Events of Triggers (#303):**

- The UserHub indexes each Bot by App, event type, App Account, and Trigger status. It keeps no prompt or event data in this index.
- The Worker checks matching Bots in parallel. Each Bot checks the Trigger and account access before it gets data and before it starts a Run.
- On the first event, the Worker also asks each Bot without an index entry. Each Bot saves its routes, including an empty list.
- Before a Trigger change, the Bot marks its entry incomplete. After the change, it saves the new routes. The UserHub ignores older versions.
- If the Bot stops or cannot save the routes, the next event checks that Bot again. Bot deletion and Disconnect remove the applicable routes.
- An event starts a maximum of one Run for each Trigger. The ID of the Run comes from the ID of the Trigger and the ID of the event. The shortest time between two starts is a separate rule.
- Composio waits 3 seconds for the answer. After an answer that is not `2xx`, it sends the event again, a maximum of 3 times.
- If one Bot fails, the webhook answers `500`. The next delivery starts only the Triggers that did not start.
- A wrong signature gets `401`. An event that Duck Bot cannot read gets `400`, and an event that it cannot accept gets `409`. The log has the reason and no data of the event.

**Approval of Trigger changes** (owner decision, 27 December 2026): the rule for Routines applies.

- `create_trigger` and `resume_trigger` always ask the User, with each Policy. Auto-Review cannot replace the answer. `pause_trigger` asks only in a background Run, or when the Policy asks for `read`.
- Each Trigger belongs to one App Account. If the account is not clear, the Bot first asks `Which account?`. An event wakes a Trigger only when it is from its account and that account is on for the Bot.
- The card shows all saved values: the name, the App, the account, the event, the Bot, what the Bot does, and the shortest time between two starts. It is a normal Approval card, in chat and in Desk.
- A notification and the docked card have no `Approve`. The User opens the full card.
- The server checks each `Approve` before it saves the answer. The App must be connected and on for this Bot, and the Trigger must have the status that the card shows. An error shows on the card, and the card stays open.
- The server uses only the values in the `ApprovalStore`. It ignores changed values from a Surface. One Approval changes the Trigger one time, and a second answer gets `409`.
- A request from a version before this rule does not have all values. Its `Approve` shows an error and changes nothing. The User selects `Deny` and asks again.
- The Trigger tools have the Action Class `read`, like the Routine tools. They change only the records of Duck Bot, and the Approval does not depend on the Action Class.

**Correct timezone handling:** `twibbot/app` ran Routines in UTC only. In Duck Bot:

1. Each Routine stores `{schedule, timezone, catchUp}`.
2. The harness computes the next Run time in that IANA timezone and schedules an absolute timestamp in `BotAgent` DO.
3. After each Run, or whenever the User changes timezone, Duck Bot recomputes the next timestamp. DST transitions adjust automatically.

**Watch-before-wake and anti-spam:** A Routine can run a lightweight deterministic check (such as a URL or App state hash) before waking the Model. Each Bot saves `mark_reported` keys for 90 days. On the first save each UTC day, it deletes older keys with the report time index. A cleanup failure does not stop the report. Activity Milestone Timelines log notable outcomes only.

**Watch-before-wake address:** The server requests this address, so it must be public.

- It must use `https://` and a public host name. The server refuses IP addresses in each notation, private names such as `localhost` and `*.internal`, and a user name or password in the address.
- Before each request, the server checks all A and AAAA records of the host. Each IP address must be public. The server follows a maximum of 5 redirects and does the same checks for each one.
- One time limit of 10 seconds covers DNS, redirects, and the page. The maximum page size is 2 MB.
- If a check or the request fails, the server does not read the page. The Routine wakes the Model on each Run. This also applies to a Routine saved earlier with an address that is not public HTTPS.
- **Remaining risk:** Workers has `resolve4` and `resolve6` from `node:dns` (DNS over HTTPS to 1.1.1.1), but no `lookup`. `fetch` resolves the name again, and a Worker cannot select the IP address of a request. A host that changes its DNS answer between the two steps can pass the check (DNS rebinding). In production, the request starts from the Cloudflare network, not from the network of the User.

**Desk** is the single proactive view on desktop and mobile (`/desk`). Desk shows two sections in one list and no tabs. One menu in the Top Bar has the Bot and Type filters. **Needs you** holds all pending Approvals, from background work and from chat, `request_secret` cards, Missed Runs, Profile Proposals, and Usage warnings. **Done while you were away** holds answered and expired Approvals, Routine results, Channel replies, and Dreaming summaries. Important `Needs you` items trigger notifications.

- **Filters:** They are in the URL. The page shows each active filter as a pill that the User can close. When the User comes back to Desk from the sidebar, the last filters are active again. A new start of the application shows all of Desk.
- **Failed answer:** The item stays, and the card shows why the answer failed. Duck Bot never sends an answer again by itself, also not when the device is online again. After each error, Desk loads again. If another Surface was first, the card shows the saved result.
- **Missed Run:** One Missed Run starts at most one Run. The server saves the answer and the Run in one step. A second `Run now`, a `Skip`, or a Catch-up at the same time starts nothing.

### Notifications

Duck Bot sends six notification kinds: **Approval needed**, **Secret needed**, **Missed Run**, **Run started**, **Routine result**, and **Channel reply**. The last two need `Everything`.

**Results (#228):**

- One rule (`deskNotification` in `packages/domain`) selects the kind and the text for Web Push, Android push, and Desktop alerts.
- The text is `Finished something.` with the Bot name. It has no chat text, Memory, or Secret value.
- A Routine result is the result of each background Run that goes to Desk: a Routine, a Trigger, a Heartbeat, or an email.
- Web Push and Android push keep a result for one day for a device that is off.
- One Desk item gives one notification on each device. A Thread has one item for all its replies.
- A result gives no notification and no Toast while a Surface has the chat of the Bot or the Channel open. The first later reply in that Thread, with the Channel closed, gives the notification.
- A Run that the User stopped gives no notification.
- A Routine that posts its result to a Channel gives only the notification of the Channel reply.
- A usage warning and a Dreaming summary give no push. The Toast of a usage warning is `A usage limit is close.`

Notifications deliver through four Surfaces: **Mobile push** (Phase 2 FCM), **Web Push**, **Desktop native notification**, and **in-app toast**. Ask for browser notification permission only when the first `Needs you` item arrives, never at sign-up. If notifications are blocked, Settings names the place to allow them: the site settings of the browser, or the phone settings. The Desktop app cannot read a refusal of the operating system, so its row always names the notification settings of the system.

Android uses Firebase Cloud Messaging (FCM) for the items of the selected card.
The production Worker gets an OIDC token from `FCM_OIDC`.
Google Security Token Service exchanges the token through Workload Identity Federation.
The Worker requests a short-lived FCM access token for the `duckbot-fcm` service account.
The Worker keeps only the FCM access token in memory. It requests a new token before expiry.
See [Android push](../../apps/web/AGENTS.md#android-push) for deployment steps.
A push does not go to a device whose session was ended. A log out of a device, a change of the password that logs it out, and a password reset thus also stop its notifications ([details](../roadmap/phase-3-account.md#devices-and-sessions-on-the-server)).
The mobile app must use the same Firebase project.
The Worker sends a fixed message and identifiers. A Routine result and a Channel reply also have the Bot name as the title. The other kinds have the title `Duck Bot`. The server checks each Approval answer.
An unregistered device loses its subscription. A temporary delivery error keeps the subscription.

The User can turn on a warning for Coding Agent limits in Usage. M23 adds one choice for each limit.
A new Coding Agent limit warning appears in Desk when a Desktop report crosses the selected percent.
The daily Run warning for each Bot stays separate.

**A click only opens the item.** It opens `/desk?item=<id>` on web, Desktop, and mobile. It never answers. Only `Approve`, `Deny`, or an action on the card answers. The Toast in the app has the button `Open` for the same address.

**Desktop alerts (#223):**

- The Desktop app looks for new Desk items each 30 seconds, on every page and with a hidden window. An open chat makes it faster.
- One item gives one alert on each Desktop, also with more than one chat or window open. An item from before the start of the app gives no alert. It waits in Desk.
- Before each alert, the app reads the selected card and the switch of this Desktop from the server. If one of them does not load, the app tries again and shows no alert until then. An alert that the choice stopped does not come later.
- A chat Approval gives no alert if a Surface had the chat open when the Bot asked, as for a push. A result uses the rule in **Results**. Usage warnings and Dreaming summaries give no alert.
- On macOS, an eligible Approval alert has only `Approve`. A click on the alert opens the card in Desk. The User can select `Deny` there. Dismissal and timeout leave the Approval pending. All other alerts have no buttons.
- The notification plugin reports the click on macOS, Windows, and Linux, so the click opens the card. Windows reports it only while the notification is on the screen, not from the Action Center. On Linux, the notification service of the system must report clicks. If a system reports no click, the User opens the app and finds the item in Desk.
- `backgroundThrottling` is off, so macOS 14 and later do not stop the alerts of a hidden window. An earlier macOS can stop them until the User opens the window.

Users manage notifications in Settings -> `Notifications`. This tab is in the `You` group. Web, Desktop, and mobile show the same page:

- **Tell me about:** Three picture cards. The choice applies to all devices.
  - **`Needs you` (default):** Approvals, Secret requests, and Missed Runs.
  - **`Everything`:** Also Routine results and Channel replies.
  - **`Nothing`:** No notifications. New items still wait in Desk.
- **Devices:** One switch for each browser, Desktop, and phone of the User. The current device is first (`This browser`, `This Desktop`, or `This phone`). The User can turn off a phone from the web (#232).
  - **One record:** The `UserHub` keeps one record for each session: the push address, the switch, and if the device is blocked. The list has the name, the type, and the state. It never has a push address, a token, or a session ID.
  - **Off:** The record stays, so another device can turn it on again. A new start of the app or a new push address does not turn it on, also in an earlier app. The switch of an earlier app can turn it on. After a log out and a new sign-in, the device uses its last known state. An earlier app starts on.
  - **In the list:** A browser or a phone is in the list after it was on one time, or if it blocks notifications. A Desktop is there after its first start with this version. The current device always shows.
  - **Out of the list:** A log out, a session that ended, or an answer of the push service that the address does not exist removes the device.
  - **Blocked:** The device itself reports it. Another device shows `Blocked` and cannot change it.
  - **Desktop:** The first start of this version sends the choice that was saved on the Desktop, one time. After that, the server has the choice.
  - **Which devices are on:** `devicesOn()` in the `UserHub` is the one place for each send.
- **Send a test (#237):** Sends one notification to each device that is on. A test also arrives during quiet hours. The button is hidden with `Nothing`.
  - **Path:** The server uses `devicesOn()` and the same send path as for a real notification.
  - **Desktop:** A Desktop has no push address. An open Desktop app asks for Desk each 30 seconds, and the answer has the test. So a test from another device can take 30 seconds. The Desktop that sends the test shows it at once.
  - **Number of devices:** The Toast counts a browser or a phone when its push service takes the test. It counts a Desktop when its app asked for Desk in the last 45 seconds. A Desktop that is not open is not in the number, and the Toast says so. The number does not show that the system displayed the notification.
  - **Limit:** 5 tests in 10 minutes for each User.
- **Quiet hours:** One time range for all Bots, in the Time zone from General. New items wait in Desk, and Duck Bot sends no notification. Approvals wait too, and so does the Bot that asked. Heartbeat has its own quiet hours in Bot Panel `Policy` -> `Runs`.
  - **Start:** They are off for each account, with 22:00 to 07:00 as the times. `Edit` changes the times and not the switch.
  - **One check:** `isQuietNow()` in the `UserHub` uses the clock of the server and the saved Time zone. It runs for each new item, and again before each push. The Desktop app asks the server before each alert.
  - **After the range:** An item from quiet hours never gets a notification, also on a Desktop that starts or wakes later. It has no Toast. In a Channel Thread, the first later reply gives the notification.
  - **Change of the clock:** The times are times on the local clock. A time that comes two times is quiet two times. The same start and end is no range, and the page does not save it.
- **Run started on a Desktop:** That Desktop always shows it, also with `Nothing`, with its switch off, and during quiet hours. Every remote-started Run must announce itself on that Desktop.
- **States:** A notice is first if this device is off for the first time or if the browser or OS blocks notifications. The first-time notice does not show with `Nothing`. `Turn on` asks for the permission. If the User closes that question, the device stays off without an error. A failed device update shows on its row with `Try again`, also for another device. A failed save shows one Toast, and the last choice comes back.
- **Two states:** The choice belongs to the account. The permission, the registration, and the support belong to this device. If one of them does not load or fails, the User can still change the other.
- **Saved values:** The server saves `needsYou` and `doneWhileAway`. `Needs you` = on and off. `Everything` = on and on. `Nothing` = off and off. The pair off and on is `Everything` at each read (`NotificationSettings` in `packages/domain`), so no saved data changes. An earlier app has two switches. There, `Needs you` goes on again if the User turns it off while `Done while you were away` is on. The User must turn off `Done while you were away` first.
- **Current code:** It has the tab, the three cards, and the device list (#232). It also has the Desktop alerts (#223), the push of results (#228), quiet hours, and `Send a test` (#237). The `Run started` alert of a server comes with [M38](../roadmap/phase-3-cli.md). It must use `devicesOn()` for the switches and `pushTo()` for quiet hours, both in the `UserHub`.

**Task** is a work unit with status `todo -> in_progress -> blocked -> done`, one assigned Bot, an origin, and optional dependencies.

- **Phase 1:** The Chief of Staff manages Tasks in a List view (`/tasks`).
- **Phase 2:** Tasks gain a Kanban board view (`/tasks?view=board`) and time-limited multi-Bot Leases.
- **Lease (M7):** A Bot (chat tools `claim_task`, `release_task`) or an MCP Control Plane agent claims a Task. The Durable Object of the Bot that owns the Task applies the rule in one step, so only one claim wins. The holder can claim again to renew. A Lease lasts 1 to 240 minutes (30 by default). An alarm at the expiry time sends the Task back to `todo`. A Bot or an agent cannot claim a Task while its dependencies are not `done`. A dependency that was deleted with its Bot blocks nothing. The User can always move or release a Task. A released Task goes back to `todo`, also when it was `blocked`. The Task detail shows `Claimed by` with the holder and the end time.
- **Task and Channel Thread (M7):** A Task can link to one Channel Thread. `Discuss` in the Task detail opens a dialog. The User selects a Channel and confirms. Duck Bot then starts a Thread with a Task card and opens it. A Task becomes ready when it goes back to `todo`. It also becomes ready when its last dependency becomes `done` or is deleted with its Bot. The Thread of a ready Task gets a `Task ready` post. The `task-ready` Channel Trigger then wakes the subscribed Bots.
- **Task that needs an Approval (M22):** Duck Bot records the Task that a Run works on when the Bot claims it or moves it to `in_progress`. While an Approval of this Run is open, the Task shows `Needs your Approval` in the List, in the Board, and in the Task detail. The line comes only from `ApprovalStore`, never from Bot text. It goes away after the decision and at the expiry. `Open Approval` in the Task detail opens Desk for a background Run, or the chat of the Bot. An Approval of a Run without a Task changes no Task. `/tasks` refreshes every 10 seconds.
- **MCP Control Plane (M7):** External Coding Agents connect to `/mcp` with OAuth 2.1 (Dynamic Client Registration, PKCE, consent). Each tool needs one scope (`tasks:read`, `tasks:write`, `channels:post`, `bots:message`). No tool resolves Approvals, reads Secrets, changes Policy, or deletes Bots or Memory. Coding Agents stay tools: a `message_bot` call starts a normal Bot run under the Bot's own Policy and Run limit.

## 5. Permissions

### Action Classes and Policy

| Action Class | Examples | Default | Permanent `Allow` Permitted? |
|---|---|---|---|
| `read` | Read email, search files | `Allow` | Yes |
| `write` | Create draft, edit document | `Ask` | Yes |
| `send` | Send email or message on behalf of the User | `Ask` | Yes |
| `execute` | Skill script, terminal, Coding Agent | `Ask` | Yes, scoped per directory or Routine |
| `spend` | Purchase, billing top-up | `Ask` (default) or `Deny` | **No** |
| `destructive` | Delete data, force-push, cancel subscription | `Ask` | **No** |

- The UI labels are `Read`, `Write`, `Send`, `Run code` (`execute`), `Spend`, and `Delete` (`destructive`). All screens use `ACTION_CLASS_LABELS` from `packages/domain`. No screen has its own copy.
- Every tool must register an Action Class. Unregistered tools fail closed by default (the `twibbot/app` allowlist rule).
- Policy (UI tab label `Policy`) offers three presets: *Ask for changes* (default), *Act freely* (with optional Background Model Auto-Review for `write`, `send`, and `execute`; a tool that always asks, for example `send_email`, goes to the User), and *Ask everything*. Each Bot can also override individual Action Classes. Every new Bot starts in read-only first look until the User connects an App or elevates Policy.
- When any tool fails during a work turn, the harness adds a deterministic error badge to the `Worked` trace row. The badge shows the number of failed steps, for example `1 failed`. Bot prose never masks tool failures, and the Bot reply must name the failure.

### Approval

- **Server source of truth (mandatory):** Risky Approval cards must render deterministically from server `ApprovalStore`, and Profile Proposal cards from their own server store, never from model-generated OpenUI Lang output.
- **TanStack AI interrupt narrowing:** Use `useChat` (`threadId` required) with `interrupts` and `resolveInterrupts`, and call per-item `resolveInterrupt(approved, { editedArgs? })`. Server-only tools without `approvalSchema` emit `kind: 'server-tool-approval'`. Server tools with `approvalSchema` emit `kind: 'generic'`. Client-registered tools emit `kind: 'tool-approval'`. Model-generated Generative UI events count as ordinary User input and must pass server Zod validation.
- **When the User is online:** Approval appears as an inline chat card. Approving authorizes exactly one call with the exact same inputs. When the inline Approval card is out of view, a docked Approval card shows above the Composer.
- **During a background Run:** Approval enters Desk (`Needs you`) and sends a push notification. The Bot can continue other work while the Run stays in `waiting` state until resolved.
- **Desk copy:** `ApprovalDesk` (`permissions/approval-desk.ts`) copies the saved status of each Approval to Desk. It never decides. If Desk does not answer, chat continues and an alarm uses the background retry delays. The store keeps the last status that Desk got, so the next start of the Bot finishes a copy that a restart stopped.
  - Android removes a notification when Desk or chat loads a resolved or expired Approval from the server.
    Chat matches the Bot and Approval IDs. An alert without these IDs needs the matching Desk item.
    A missing item gives no proof. The phone keeps newer notifications and makes no extra request.
  - An Approval from chat sends no push while a Surface has the chat of this Bot open. On web and Desktop, a hidden tab or window still counts as open. A phone has no open chat when the app is in the background or the phone is locked. An Approval from background work always sends one.
  - A Bot or Channel chat counts as open only with an open socket and a connection or ping in the last 150 seconds.
    The server saves the connection time in the socket attachment. A closing socket stops counting immediately.
    The server advertises `presence: true` in `duckbot.hello`. Only then does the client send `duckbot.ping` every 30 seconds.
    Cloudflare answers `duckbot.pong` without waking the Durable Object. The server reads the last automatic response time when it makes the decision.
    The limit allows two one-minute timer intervals in a hidden tab and 30 seconds of delay.
    A lost connection can still suppress an alert during this interval. An older client can receive extra alerts after the interval.
    A socket that predates this change has no connection time. It cannot suppress alerts without a recent ping.
    Routine and Channel results use the same test. Group Approvals and background Secret Requests keep their background rules.
    Desktop alerts use the notification decision on the Desk item.
  - Chat and Desk use one presenter (`approvalRows` and `approvalResult`). It shows every field with the same labels, and the same result text for each Action Class. Vault values stay redacted.
  - An App tool shows its account, for example `From Work · alex@example.com`, its App, its action, and each value. Known fields have clear labels, for example `To`. All other fields show their own name.
  - Groups and Channels use the same card. They look for an answer from a different Surface each 10 seconds.
  - A waiting card shows `Needs your Approval` in orange. After an error, the card stays open and shows a message.
  - The Approval saves why it closed without an answer: a new message, Stop, or the end of the Run. `You denied` shows only after the User selects `Deny`.
  - The User can approve an action that then does not run. For example, Stop closes the turn while a second Approval waits. The Approval stays approved and saves the reason, and the card shows it: `You approved, but you stopped the work · Nothing was sent`.
  - Desk loads again every 10 seconds while the page is visible, and after each answer.
- Unresolved Approvals expire after 24 hours. An expired Approval counts as Deny, and Desk moves it to `Done while you were away` (Cloudflare Agents HITL docs).
  - A read reports an Approval past its time as expired, and writes nothing. The server refuses a late answer from this time.
  - Only `BotAgent.finishExpiry` saves an expiry. First it sends Deny to the Coding Agent and changes the Desk item. Then it saves the expiry and continues the Run in one write. The alarm starts this work one second after the expiry time, because the scheduler drops the milliseconds. Each start of the Bot also starts it, so a restart loses nothing. If a step fails, a new alarm tries it again after five minutes.
  - On its first start with this version, a Bot closes each Run that still waits only because of an expired Approval. It does not continue this Run, so no old action runs. A Run with another open Approval continues to wait for it.
- **Restart after an answer:** The server saves the answer first, and then the Run continues. If the Bot restarts between these steps, its next start continues the Run one time.
  - The claim of the continuation and the new turn are one write. A restart after this write fails the new turn, because it is not known whether the action ran. The action does not run again, and the User sees that the work stopped.
  - If the Approval is past its 24 hours at this start, the Run closes as failed and no action runs.
  - If a restart or a connection failure stops the answer to a Coding Agent, the server sends it again. An alarm tries again each 30 seconds until it arrives or the Run ends. The Desktop takes one answer for each request.
  - An `Approve` past its 24 hours arrives as Deny. The card then shows `You approved, but the work could not continue in 24 hours · Nothing ran`. If the Coding Agent does not confirm the answer, the card says so.
  - If two Approvals of one Run wait, and one expires, the Run continues without the approved action of the other one. That `Approve` is also older than 24 hours.
- **One-call Coding Agent Approvals:** Duck Bot never offers Coding Agent "approve for session" choices. `Approve` always authorizes one call.
- **Values of a Coding Agent Approval:** The card shows the full command or task, each other value of the tool call, the computer, the folder, the branch, and the account.
  - The values come from the server and the Desktop, never from the text of a Coding Agent or a Model. A value that is not known shows `Not known`.
  - The account is one of four fixed texts, for example `Your API key`. It never contains a token, a key, or an account name.
  - A notification and the docked card have no `Approve` button. The User answers on the full card, in chat or on Desk. The same rule applies to a Routine change, a Trigger change, and `send_email`.
  - A notification also has no `Approve` and no `Deny` for an App tool, an MCP tool, a terminal command, a Skill script, and a Report, which gets a public link. The owner decided this on 29 December 2026. A click opens the Approval in Desk. The cards in chat and in Desk keep their buttons.
  - An earlier notification can still show `Approve` for these actions. The server refuses that answer from the web service worker, which it knows by the `Referer`. The Desktop and mobile apps read the Desk item first, and open Desk.
  - If the computer, the folder, the branch, or the account changes before the answer, the Run does not start.
  - `Run folder` is the folder where the Run started. If the Desktop knows that the command uses another folder, the card shows that folder too.
- **Task length:** A task for a Coding Agent has a maximum of 64,000 characters. The computer can set a lower limit, because it counts bytes. In a direct chat, the Bot replies that a longer message is too long, and no Run starts.
- **Computer of a Run:** The server saves the name of the computer and the folder with each Run. An old Run keeps them after the User renames or removes the computer.
- **Policy for Coding Agent prompts:** The server applies the Bot Policy to each prompt of a Coding Agent. `Deny` refuses it. `Ask` creates an Approval. `Allow` runs it only when the Desktop reports that the action stays in the Run folder. These prompts always ask the User:
  - a shell command that deletes data, for example `rm` (Action Class `destructive`)
  - a request to leave the vendor sandbox, or to change a file outside the Run folder
  - each shell command on a Desktop that is not macOS, because Claude Code can run there without its sandbox
  - each prompt from Codex or Antigravity
- **Auto-Review (`Double-check risky steps`):** With *Act freely*, the Background Model checks each `write`, `send`, and `execute` call that would run with no Approval. This includes App tools and Coding Agent prompts.
  - `ALLOW` runs the call. Any other answer, an error, or no answer in 30 seconds opens a normal Approval.
  - Auto-Review only adds a check. A call that the Policy asks about always goes to the User.
  - Each checked call uses the Background Model one time.
  - The chat message of the User to a Coding Agent is not checked. The prompts of that Coding Agent are checked.

### Execution Isolation

- Skill scripts run only on a Computer. Coding Agents can also run on a Desktop. Both use a separate working directory for each Bot and clean environment variables.
- Coding Agents run in native sandbox mode. Output is always a branch or pull request, never a push to the default branch.
- The Desktop tray always provides a local kill switch to stop all running processes within 5 seconds.

### Vault

See [ADR 0008](../adr/0008-vault-secrets-never-in-context.md) for full details.

- **Last use:** `UserHub` opens each Secret value for a use in one place and records the date there. It saves only the date, one time each day, in the time zone of the User. If the date cannot be saved, the use continues.
- **Infisical project:** `UserHub` keeps the address, project, environment, and folder with each Infisical Secret. A Secret works only while the same project is connected. A different project never gives the value of a different Secret with the same name, and a new value never overwrites that Secret.
- **Delete:** When Infisical refuses or does not answer in 10 seconds, the Secret stays in the list. Duck Bot does not try again by itself.
- **Disconnect:** `UserHub` deletes the sign-in data of Infisical and does not call Infisical. A row that is not available can be removed without a change in Infisical. Duck Bot cannot read these values, so it cannot redact them by value. Redaction by pattern continues.

- A Bot sees only Secret names. The system injects Secret values at runtime (Worker REST calls or Infisical Agent Vault proxy) and redacts all Secret values from tool outputs.
- Vault supports two backends. Built-in Vault encrypts BYOK Keys in `UserHub` DO with a master key in Cloudflare Secrets Store. User-owned Infisical uses REST v4 plus Agent Vault proxy with per-Run session tokens. Keep HTTP session logs enabled because they record metadata only. Never route Database or SSH through Agent Vault.
- If a Bot needs a missing Secret, it sends a host-plus-header bound masked `request_secret` card. The User writes the Secret directly into Vault without sending it through chat. The name, the host, and the status on the card come only from the server record. Model text cannot change them.
- `Not now` cancels the request in chat and on Desk. The card then shows `Not added`. `UserHub` handles one answer at a time for each card, so the first answer wins. A later answer from another Surface shows the first result. An open chat updates through its socket. An open Desk looks for the answer each 10 seconds.
- After `Save` or `Not now`, `UserHub` tells the Bot the name and the status, never the value. If the Bot does not answer, an alarm uses the background retry delays. After a restart, `UserHub` keeps each existing alarm and sends only missing answers without an alarm. The harness changes the stored tool result to `saved` or `not_added`. A chat Bot then starts one new turn: it continues with the Secret or without it. A repeated report starts nothing. If a turn already works in the thread, that turn reads the result. This is also true for a background Run that still works. A background Run that ended starts nothing, because a second Run could repeat its completed actions. A paused Bot and a turn that the User stopped also start nothing: the next turn reads the stored result. The system prompt of each Routine, Trigger, and Heartbeat Run gives the names that the User did not add, so the Bot does not ask again.
- In a Group and a Channel, the card shows below the message of the Bot when its Run ends or waits for an Approval. The message has only the id of the request. The card and Desk read the same record in `UserHub`, and look for an answer each 10 seconds. The Run does not wait for the answer, and the answer starts no second Run. The next reply of this Bot there reads the stored result.
- Workers AI needs a Cloudflare account ID and an API token. During onboarding, one card on `A3` asks for both, in chat. `UserHub` checks both values before it saves them. Built-in Vault saves both or none. With Infisical, the token goes there first. If Infisical refuses it, `UserHub` saves nothing. The token goes to Vault. The account ID goes to the settings of the provider. If one value has a wrong format, the other value stays in its field. If the save fails, the account ID stays, and the User pastes the token again.
- `Not now` during onboarding goes back one step: from `A3` to `A2`, and from `A5` to the chips of `A4`.
- M1 builds the masked `request_secret` card for the Model BYOK Key on `A3` only. In the flowchart, the "Connect email & calendar" Suggestion Chip on `A4` appears from M2 (hidden in M1). It opens an inline masked `request_secret` card in chat (`A5`) for the Composio BYOK Key. The value goes directly to Vault and never enters chat messages. After the key is saved, `A6` asks the User to sign in to Google. The App sign-in link expires in 10 minutes (Composio docs). Settings `Apps` manages Apps later.


## Tests of ready-made Bots

Only the owner can start a test in Admin. The harness uses the main BYOK Model of the owner.
Each question starts a new conversation with the draft instructions, checked Skill text and sample data from the owner.
The Model receives no chat history, Memory, Profile or App credentials.
The harness supplies no tools and rejects tool calls. It cannot send, spend or delete through an App.
The Model call can incur the usual BYOK cost. Each answer must contain the expected phrase, independent of letter case.
The harness checks the text for Secrets before the call and before it returns the answer.
A new test clears the previous result before the first Model call.
Only the current draft revision can receive the result. Each edit clears the result.

Publication requires a passed test for each question. Each Skill must be live and have at least one check.
All recorded checks must pass. The server checks the stop list and the pinned files again before publication.
The server stores a fixed Shared Bot snapshot with the public card. The card excludes sample data, expected phrases and answers.
A later edit creates a new draft. The catalog continues to read the last published version.
