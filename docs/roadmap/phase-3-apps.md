# Phase 3 proposal: Direct Apps and App Accounts

[Development Plan board 14](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2371-753592) · Code and vendor check 23 December 2026

**Status:** Proposal. The owner accepted the connection order in [ADR 0015](../adr/0015-direct-mcp-first.md). M34 starts before M10. The owner approved the M35 screens on 24 December 2026. M34 started with [#195](https://github.com/AdamAbd/duckbot/issues/195).

**Goal:** The User connects Apps such as Notion and Linear without a Composio Key. A Bot uses the correct account when an App has more than one.

## Milestone summary

| Item | Result for the User | Depends on |
|---|---|---|
| M34 | The User signs in to Notion and Linear without Composio. | EG-01, EG-02, EG-06 |
| M35 | The User connects a work account and a personal account of one App. | M34 |

## Decisions

The owner made these decisions on 23 December 2026:

- **OD-14.1:** M34 starts before M10. Users of a self-hosted server can then connect Notion and Linear without a Composio Key.
- **OD-14.2 and OD-14.3:** Deferred with direct MCP for Google.
- **OD-14.4:** One App can have a maximum of 5 accounts. This is the Composio default.
- **OD-14.5:** When the account is not clear, the Bot asks the User. It never selects a default account.

---

## M34: MCP sign-in

**Result for the User:** The User selects an App, signs in on the vendor page, and returns to Duck Bot. These calls do not use the Composio quota.

**Depends on:** EG-01, EG-02, and EG-06. Start M34 before M10. The M10 release contains M34.

### Current state

- `McpClient` uses the official client (#195). It sends static headers and an empty `capabilities` object (`packages/harness/src/mcp/client.ts`).
- A User signs in to a custom MCP server with OAuth on web, Desktop, and mobile (#199). See [Harness](../architecture/harness.md).
- A connection continues to work after its access token expires (#205). The next section has the rules.
- Notion and Linear connect from the catalog without a Composio Key (#224). The live sign-in with test accounts is an open owner step.
- Exa, Context7, and Hugging Face connect from the catalog with a key of the User (#283). The test with real keys is an open owner step. The other servers wait for a test with an account of the owner.
- The User can enter a client ID and an optional secret for a vendor without automatic registration (#229).
- Each turn gets one search tool and one run tool for all MCP servers (#198), and no tool schemas (`packages/harness/src/tools/builtin.ts`).
- Each server has its own tool prefix (#195), so two servers with one name have different tool names (`packages/harness/src/mcp/tool-names.ts`).
- The harness uses `@modelcontextprotocol/client` 2.5.0. Duck Bot uses its OAuth functions (`packages/harness/src/mcp/oauth.ts`). It offers no elicitation, so it refuses each form of a server.

### Decisions of #205 (28 December 2026)

These are defaults. The owner can change them.

| Subject | Decision |
|---|---|
| Failed connection | The reply shows `<App> did not connect` with one action: `Try again`, or `Reconnect <App>` when the sign-in expired. The Bot gets the same result and does not repeat the call |
| Vendor limit | The reply shows `<App> reached its limit`, and the time when it works again if the vendor supplies it. Duck Bot does not retry on its own |
| Longest pause after a limit | 24 hours. Without a time from the vendor, 15 minutes |
| Unknown result of a refresh | The User signs in again. Duck Bot sends the same refresh token again only when the server says that it did not use it |
| Changed tool | A different description, input schema, or annotation needs a new confirmation. A different order does not |

### Decisions of #224 (29 December 2026)

The owner decided on 28 December 2026 that Duck Bot has its own catalog file, and that Notion and Linear use MCP. The other rows are defaults. The owner can change them.

| Subject | Decision |
|---|---|
| Catalog | `packages/domain/src/app-mcp.ts` lists the Apps that use MCP, with the address, the source, and the check date. A new server needs only a new entry |
| Connection | An App of the catalog is an MCP server with a catalog ID. The User cannot change its address |
| Composio connection from before | It stays until the User disconnects it. The page of the App shows it in `Through Composio`. Each list and each Bot shows the source. Nothing moves automatically |
| Custom server with the same address | It stays a custom server. Only a connection from the catalog has a catalog ID |
| Bot access | An App that is off for a Bot stays off for the new connection. After that, each connection has its own switch |
| New Bots | The first confirmed tool moves a new Bot from the `read-only` Policy to `ask-for-changes`, as with Composio. An own Policy stays |
| Two sign-ins at the same time | The first one counts. Duck Bot does not revoke the second one, because this can also end the first one |
| Triggers | The page offers Composio only for Triggers, because the MCP server sends no events |
| Page before the sign-in | It shows what the vendor documentation says. The server gives its tool list only after the sign-in |
| Number of accounts | One MCP account for each App. #238 replaces this: up to five |
| Old tool list | A confirmation contains the version of each tool that the User saw. Duck Bot refuses it when a tool changed |

### Decisions of #229 (29 December 2026)

These are defaults. The owner can change them.

| Subject | Decision |
|---|---|
| Servers in the catalog | Only the servers without a sign-in that passed the live check. #283 replaces this: a server needs a sign-in or a key of the User. [ADR 0015](../adr/0015-direct-mcp-first.md#server-tests-29-december-2026) has each result and the test steps |
| Firecrawl | It stays on Composio, because it refused a read without a key |
| Exa | It moves from Composio to MCP. A Composio connection from before stays until the User disconnects it |
| App that Composio does not have | Its page does not offer Composio for Triggers |
| Change of the client ID | The old connection works until the new sign-in finishes, so `Back` loses nothing. Then Duck Bot revokes the old tokens |
| Link for the client ID | Only a fixed link of Duck Bot. A server that Duck Bot does not know gets a text without a link |

### Decisions of #283 (29 December 2026)

The owner decided the first two rows. The other rows are defaults that the owner can change.

| Subject | Decision |
|---|---|
| Limit of a vendor | An App of the catalog uses a sign-in or a key of the User, and never a shared limit |
| Exa | It stays in the catalog, with the key of each User |
| DeepWiki | It has no key and no sign-in, so it is not in the catalog. A User can add it as a custom MCP server |
| Test of a key | One small read for Exa and Context7, because they list their tools for a wrong key also. It uses a small part of the quota of the User |
| Old Secret of the User | The page offers a Secret for the same host. Duck Bot never uses or changes it without a selection |
| `Disconnect` | The key stays in Vault, as for a custom MCP server. The User can delete it there |

### Delivery order

1. Done in #224: Notion and Linear. Their servers advertise automatic client registration.
2. Other servers from the table in [ADR 0015](../adr/0015-direct-mcp-first.md). Test each one before it enters the catalog. Exa, Context7, and Hugging Face are done in #229 and #283.

### Scope

| Area | Work |
|---|---|
| Client | Done in #195: the official client replaces the custom one, tested in `workerd` |
| Discovery | Done in #199. Read the sign-in metadata of the server. Apply the existing URL safety checks to each discovered URL |
| Registration | Done in #199, and in #229 for the client ID from the User. Try a hosted client metadata document, then automatic registration, then a client ID from the User |
| Callback | Done in #199. Add one callback route. Connect the one-time `state` value to the User, the server, and the browser session |
| PKCE | Done in #199. Require `S256`. Stop the sign-in when the server does not support it |
| Tokens | The encryption is done in #199. Encrypt tokens and client secrets in `UserHub`. Done in #205: only one refresh runs at a time for each connection |
| Disconnect | Done in #205. Delete the local copy, and revoke the token when the vendor supports it |
| Quota | Done in #205. Show a clear message when a vendor reports a daily limit. Do not retry until the limit resets |
| Catalog | Done in #224 for Notion and Linear: they connect without a key. Duck Bot asks for the Composio Key only when the App needs it. Done in #283 for three servers with a key of the User. Add the other servers after their tests ([layout](../architecture/harness.md), lane `11.07`) |
| Tool search | Done in #198: the Model gets a search tool and a run tool for MCP. The Policy Gate checks each call |
| Tests | Use fake OAuth and MCP servers in CI. Test live vendors manually |

Direct MCP does not replace Composio Triggers. A User who needs an App Trigger still needs a Composio Key.

### Exit criteria

- Notion and Linear complete sign-in, one read, one approved write, and Disconnect on web and Desktop.
- A connection continues to work after its first access token expires.
- A callback with an incorrect, expired, or used `state` value creates no connection.
- A test token appears zero times in chat, Model requests, logs, traces, and plain Durable Object storage.
- A server with 100 confirmed tools adds only the search and run schemas to a turn.
- An unconfirmed tool never runs.

---

## M35: App Accounts

**Result for the User:** The User connects more than one account to an App. Each Approval card shows the account that the Bot will use.

**Depends on:** M34.

### Current state

- Done in #225: `app_accounts` has one record for each connection (`packages/db/src/user-hub/schema.ts`). It can hold more than one account for each App.
- Done in #225: The App page shows the vendor identity of a Composio account.
- Done in #225: Multi-account mode is on, and each search and tool call names its account.
- Done in #230: The User connects up to five accounts of one App, gives each one a name, and signs in again to one of them.
- Done in #230: Each account after the first one is off for every Bot. A Bot with more than one account gets no result for a call that names no account.
- Done in #233: The Bot asks which account to use when the request is not clear. The Approval stores and shows the account.
- Done in #234 and M28: The User selects the accounts of each Bot in Bot Panel, and on the App page in Settings. A Bot Copy starts with all accounts off and asks in the first chat. Ready-made Bots (M46) reuse this flow.
- Done in #235: `Disconnect` is available for one account. It pauses the Routines and Triggers of that account.
- Done in #235: Each Trigger stores its account. An event of a different account does not wake it.
- Done in #238: An App can have more than one account through its MCP server. Both paths use one list, one limit, and the same names, switches, question, Approval card, and `Disconnect`. The live check with two real accounts of one MCP App is an open owner step.

**Defect before #225:** Composio uses the most recent account when multi-account mode is off. A second sign-in to a connected App could thus change the account without a notice. This result comes from the code and the Composio documentation. The test with two real accounts is an open owner step.

### Decisions of #225 (29 December 2026)

These are defaults. The owner can change them.

| Subject | Decision |
|---|---|
| Connection without a known Composio account | It keeps its data and its Bot switches, and asks for a new sign-in. Duck Bot never selects an account for it |
| Account that Duck Bot did not start | An account from a sign-in at Composio itself does not enter Duck Bot |
| Two connection paths | An App with an MCP server can still have a Composio account for Triggers |
| Account at Composio after a new sign-in | The expired one stays until `Disconnect`, because its deletion can also delete its Triggers. No call uses it |
| Old table | `apps` stays for a rollback. A later release can remove it. A change of a Composio connection during a rollback does not come to `app_accounts`: the User signs in again |

### Decisions of #230 (29 December 2026)

These are defaults. The owner can change them.

| Subject | Decision |
|---|---|
| First account | It stays on for the Bots, as before. Each account after it is off for every Bot, also for a new Bot |
| Limit | An expired account counts. A sign-in that did not finish does not count. A sign-in that ends after the limit does not enter Duck Bot, and the page says so |
| New sign-in with a different vendor identity | It becomes a new account that is off. It never gets the Bots of the old account |
| New sign-in when a vendor identity is unknown | It repairs the old account, because Duck Bot cannot compare the two |
| Two accounts with the same vendor identity | Duck Bot permits this. One address can have more than one workspace at a vendor, so the identity does not show that the accounts are the same |
| Expired account of a Bot with more accounts | It counts as a possible account. Duck Bot refuses the call and does not use the other account |
| Text for the Model | The number of accounts and the App. #233 adds the names |
| Name | At most 40 characters in one line, and different for each account of an App. `Skip`, or an empty name in `Rename`, shows the vendor identity |
| Name of an MCP account | The same as for a Composio account, since #238 |
| Line at five accounts | `You have 5 accounts, the most for one App. Disconnect one to add another.` |
| Rollback | After a User adds a second account, do not go back to a version before #230: that version can use a different account |

### Decisions of #233 (29 December 2026)

These are defaults. The owner can change them.

| Subject | Decision |
|---|---|
| Clear request | The Model names the account, and it is the only account name in the text of the User. A vendor identity does not count. Else the Bot asks |
| How long an answer applies | For the same answer of the Bot. The next request asks again |
| Routine | Its saved instructions can name the account. Else each Run asks in Desk |
| Trigger, Heartbeat, email, Group, Channel, Handoff | The Bot always asks, because the text is not only from the User |
| Question | It is an Approval of its own type. The write then needs its own Approval |
| New name | It makes an open Approval invalid, because the card shows the old name |
| Open App Approvals at the release | They have no account, so they do not run. The User asks the Bot again |
| Permanent `Allow` | There is no rule for one tool. `Allow` for an Action Class applies only to accounts that are on for the Bot |
| Text on the card | The question of the Bot is on the card, because the Model does not always write it |
| An App with a Composio account and an MCP account | Both count, so each request asks. The User can turn off one of them for the Bot. An MCP account has a name since #238 |

### Decisions of #234 (29 December 2026)

The owner decided the start of a copy. The other rows are defaults. The owner can change them.

| Subject | Decision |
|---|---|
| Bot that the User made | It keeps its current behavior: the first account of an App is on |
| Copied or ready-made Bot (owner) | All Apps and custom MCP servers are off, also those that the User connects later |
| Permission | It turns on the App and one account. It does not change the Policy |
| App off | The account switches show off and cannot change. Their values stay and come back with the App |
| Bots on the App page | The list shows each Bot, also one with `Off`, so the User can turn it on there. The design shows only the Bots that can use the App |
| No account on | The App switch can stay on. The page says that the Bot cannot use the App |
| Change during a Run | It applies to the next call of this Run |
| `Disconnect` | A Bot that had the App, or each of its accounts, off keeps `Off` after a new connection |
| Address of the page in Bot Panel | `botApp=<id>` and not `app=<id>` as in the design, because Settings clears `app` when it closes |
| MCP account | One switch for each Bot. Since #238, each MCP account has its own switch below the App switch |

### Decisions of #235 (29 December 2026)

These are defaults. The owner can change them.

| Subject | Decision |
|---|---|
| Order of `Disconnect` | Composio deletes the account, then its Routines and Triggers pause, then Duck Bot deletes the record. The User can repeat each step after a stop |
| Routine that names an account | It pauses when its instructions name this account. When they name only a different one, it does not pause |
| Routine that names no account | It pauses when one of its last 20 Runs used this account. It also pauses when its instructions name the App and the Bot can use no other account of the App |
| Run without a saved account | It counts as a Run of this account if the account was there at that time. So the list can have a Routine that used a different account |
| Bot that cannot use the account | None of its Routines pause |
| Trigger | It pauses with its account. The dialog shows it below the Routines |
| List in the dialog | The dialog and `Disconnect` use the same rule on the server. If something else needs the account at the click, nothing changes and the dialog shows the new list. If a Bot adds a Routine during `Disconnect`, the record stays and the dialog shows that Routine |
| Time of the list | It loads before the dialog opens, so no button moves under the pointer |
| Bots after `Disconnect` | No switch changes, and no other account takes the place. A Bot without an account cannot use the App until the User turns one on |
| `Disconnect` of the App | With one account, it opens the same dialog. With more accounts, it disconnects all of them and pauses their Triggers, because a new connection has a new account. The dialog says this. It pauses no Routine, as before |
| Account of a new or resumed Trigger | The Bot asks `Which account?` when it is not clear. The Approval shows the account. If the App has no account when the Bot asks, the User connects it and then approves: the Trigger gets that account if it is the only one |
| Event | It wakes a Trigger only when its account is known, is the account of the Trigger, and is on for the Bot. After a new sign-in, an event of the older account at Composio wakes nothing |
| Trigger from before #235 | It gets the account of the migrated connection when no other account was there at its start. Else Duck Bot does not know the account, and the Trigger pauses at the first event or `Disconnect` |
| Open Trigger Approvals at the release | They have no account, so they do not run. The User asks the Bot again |

### Decisions of #238 (29 December 2026)

These are defaults. The owner can change them.

| Subject | Decision |
|---|---|
| Data of an MCP account | Each account has its own row in `mcp_servers`: sealed tokens, refresh lock, error, pause after a limit, and tool list |
| Action Classes | They are for each account, not for each App. Two accounts can have different plans or rights, so the same name can be a different tool. A new account starts with no confirmed tool, and Duck Bot copies none from another account |
| First account | It stays on for the Bots, as in #230. The count includes both paths, so an account beside an older one is off for every Bot |
| Same vendor account two times | Duck Bot refuses the second sign-in when the vendor gives an ID token with a stable identity. Without one, the second sign-in becomes a second account. Duck Bot never gets the identity from the result of a tool |
| Vendor with more than one workspace for one person | The stable identity is the person, so a second workspace of the same person is refused if the vendor gives an ID token |
| Second account without a name and an identity | It gets the name `<App> 2`. The User can change it |
| New sign-in while an Approval waits | The Approval becomes invalid, and the User asks the Bot again. The same person can select a different workspace |
| Request for an identity | Duck Bot does not add the `openid` scope, because a vendor can refuse a scope that it does not know |
| New sign-in with a different vendor account | It becomes a new account that is off, and the page says so. The old account still needs a sign-in |
| Same key two times | Duck Bot refuses a key that another account of the App uses |
| App without a sign-in and without a key | It has one account, because a second one would be the same |
| Call for a different account | The name of an MCP tool contains its account. When the answer of the User is a different account, the call does not run, and the Bot must use the tool of that account. When a request needs both accounts, the Bot asks for each one |
| Triggers | They come only from Composio. The page offers Composio for them |
| Connection from before #238 | It becomes the first account, with its sign-in, its switches, and its Action Classes |
| Rollback | After a User adds a second MCP account, do not go back to a version before #238: that version has one switch and one row for each App |

### Scope

| Area | Work |
|---|---|
| Data model | Store one App Account record with its App, connection path, name, vendor identity, and status |
| Migration | Move each current connection to one App Account. Keep its connection and each `disabledApps` choice |
| Limit | Permit a maximum of 5 accounts for each App, through Composio and MCP together |
| Composio | Turn on multi-account mode. Require an explicit account for each call |
| MCP | Store separate tokens and tool names for each account |
| Tools | Add an account field to App tools. Return the available accounts from `find_app_tools` |
| Account choice | Ask the User when the account is not clear. Apply this rule to read actions also |
| Approval | Show the account on the card. Connect the Approval and each permanent allow rule to that account |
| Bot access | Keep one switch for each App. Add one switch for each account on the page of the App in Bot Panel. Keep new accounts off for existing Bots. Keep all accounts off for a new copy until the User gives [permission](./phase-3-expansion.md#app-permission-for-copies) |
| Triggers | Store the account with each Trigger. Ignore an event from a different account |
| Settings | Show the accounts on the App details page, for example `2 of 5`. Show the name, identity, and status of each account. Rename or disconnect one account at a time |

### Design

Lanes 11.12 to 11.14 of the [Apps flowchart](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180821) show the screens. The components are in the library section `App accounts`.

- Bot Panel → `Apps` → one App shows its accounts, each with a switch ([lanes 12.11 and 12.14](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180828)). An account that is off for one Bot stays connected. When the App is off, the account switches have no effect. `Manage accounts` opens the App in Settings.
- After the vendor sign-in, the User can name the account, for example `Work`. `Skip` keeps the address as its name.
- Each list shows the name first and the address below it.
- When the account is not clear, a card in chat shows the accounts. The User taps one.
- The Approval card shows the account, for example `From Work · alex@example.com`.
- `Disconnect` names the Routines that will pause. The other accounts stay connected.
- At 5 accounts, `Add account` goes away and one line says why.
- An account with an expired sign-in shows `Sign in` in its row.

This milestone covers Apps only. It does not add a second login for a Coding Agent, because the vendor terms can prohibit it ([ADR 0006](../adr/0006-single-user-accounts.md)).

### Exit criteria

- One App works with two accounts through Composio, and one App works with two accounts through MCP.
- Each of 20 test writes uses the account on its Approval card.
- With two accounts and an unclear request, the Bot asks the User before each test call.
- A changed account makes an open Approval invalid.
- Duck Bot rejects a sixth account for one App and shows a clear message.
- Disconnect removes one account. The second account continues to work.
- A Bot cannot use an account that is off for that Bot.
- An event from account A does not wake a Trigger for account B.
- The migration keeps 100% of the test connections and Bot switches.

## Deferred: direct MCP for Google

On 23 December 2026, the owner deferred this work. Google Apps continue to use Composio. M35 still supports more than one Google account through Composio.

Two questions stay open until this work starts:

- Is direct MCP the default path for Google, or an option next to Composio?
- Does Duck Bot show Google approval forms on the Approval card? The endpoint without forms cannot send email.

**Google limits (checked on 23 December 2026):**

- Google counts the quota for each Cloud project, not for each User. All Users of one shared OAuth client share 5,000 requests each day for each product.
- One Gmail `search_threads` call [counts as 10 requests](https://developers.google.com/workspace/gmail/api/guides/quotas#gmail-mcp-toolsets). One project can thus make a maximum of 500 searches each day.
- The OAuth client must have the setting `Use this client for an AI-powered agent`. Google rejects MCP calls from other clients.
- Google tells developers to use [a separate client](https://developers.google.com/workspace/guides/configure-mcp-servers#rejected-requests) for agents. Never use the Duck Bot sign-in client for MCP.
- A shared client for the public needs Google verification. Before verification, the limit is [100 users](https://support.google.com/cloud/answer/15549945). Restricted Gmail data also needs a yearly security assessment.
- A Personal project needs no verification. It accepts only the Google Account that created it.

## Evidence limits

- The server probe read public metadata and public tool lists. It did not complete a real sign-in.
- The multi-account facts come from the Composio documentation. We did not test them with real accounts.
- Vendor limits and prices can change. Check them again before each milestone starts.
