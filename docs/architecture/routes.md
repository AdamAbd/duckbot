# Canonical Routes

Duck Bot uses one canonical route map across web, Desktop (Tauri), and mobile (Expo). Mobile uses the exact same routes as desktop. Parameter syntax always uses `<name>`.

## Error pages

Web and Desktop share the [404 and 500 screens](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2238-235796).
An unknown page keeps its address and shows `404`. Select `Go home` to open the Chief of Staff or sign in.
A server failure shows `500`. Select `Try again` to check the page again. The button shows `Loading…` and starts no second check. After an error, the button comes back.
If the session check gets no answer from the server, the page shows `Could not load Duck Bot` and `Try again`. It is not a `404` or a `500`. The page opens when the connection returns.
No page shows technical error details.
The web Worker returns HTML for page errors. These documents have no client script. They use the theme of the cookie `duckbot-theme`: the theme (`light` or `dark`) that the web application showed last in this browser. Without the cookie, they are light.
Unknown API routes return JSON.
A failed part of Desk, Tasks, or Routines shows one shared recovery part with `Try again`, and the page stays. A removed Task or Routine shows the same part with `Back to tasks` or `Back to routines`. `Back to tasks` keeps the view and the filters.
A Group or Channel address that returns `404` from the API shows the same `404` screen, without `Retry`.
All other load errors of a Group or a Channel keep the page and show `Retry`. An error or a lost connection is not a `404`.
Use `/404` and `/500` to check the pages.

## Top-Level Routes

| Route | Surface / View | Phase |
|---|---|---|
| `/` | The [last conversation](#start-of-the-application) of a signed-in User. A guest goes to `/sign-in`; on mobile, to the Welcome entry screen | 1 (M1) |
| `/desktop/signed-in` | The browser opens Desktop after social sign-in. This page does not count as a web device. Select `Open Duck Bot` to retry. | 1 (M1) |
| `/mcp/signed-in` | The browser returns here after the sign-in to an MCP server. It opens Desktop or mobile, or shows that the sign-in did not finish. | 3 (M34) |
| `/sign-up` | Sign up with Google, GitHub, or email | 1 (M1) |
| `/share/<id>` | A guest signs in first. The link opens the fixed version of a Bot. | 3 (M28) |
| `/sign-in` | Sign in with Google, GitHub, or email. During the request, all buttons are locked. A wrong password keeps the email. | 1 (M1) |
| `/reset-password` | Ask for a reset link by email. With `#token=`, set a new password. `Forgot password?` on `/sign-in` opens this page if the server can send email. | 3 (M41) |
| `/setup` | On a self-hosted server, use the terminal code to create the owner or reset the password. The hosted server returns 404. | 3 (M10) |
| `/keep-account` | `Keep your account?`, during the 7 days after `Delete account`. A signed-in User sees this page at each address, and the address does not change. After `Keep account`, the page of the address opens; `/keep-account` opens the start page. `Log out` changes nothing. | 3 (M42) |
| `/chat` | Chats: the list of conversations (mobile). `?search=1` shows the search field | 2 (M4) |
| `/chat/<bot>` | 1:1 conversation with one Bot (for example, `/chat/chief-of-staff`) | 1 (M1) |
| `/desk` | Proactive Desk (`Needs you` and `Done while you were away`) | 1 (M2) |
| `/desk?bot=<bot>` | Desk filtered by one Bot | 1 (M2) |
| `/desk?type=<type>` | Desk filtered by canonical item type (see Desk Type Filters below) | 1 (M2) |
| `/tasks` | Task List view | 1 (M2) |
| `/tasks?view=board` | Task Kanban board view | 2 (M7) |
| `/tasks?view=board&bot=<bot>&status=<status>&label=<label>` | Kanban filtered by Bot, status, and label (each filter is optional; the List view uses the same filters) | 2 (M7) |
| `/tasks?task=<id>` | Tasks with the 400 px Task detail panel open (works with `view=board` and the filters) | 2 (M7) |
| `/oauth/consent` | Consent screen for an external Coding Agent (MCP Control Plane, OAuth 2.1). Better Auth adds a signed query. `Allow` and `Deny` send the browser back to the registered address of the agent (`Deny` with `access_denied`). `Access denied` shows only when no safe address exists. An old or changed link shows `This link has expired` | 2 (M7) |
| `/routines` | Read-only week-strip Routine agenda with one card for each day, and the sections `Paused` and `Triggers` | 1 (M2) |
| `/routines?bot=<bot>` | Agenda, paused Routines, and Triggers of one Bot. The filter shows as a pill that the User can close | 1 (M2) |
| `/routines?week=<date>&day=<date>` | The week of a date (`YYYY-MM-DD`), and one selected day. `day` without `week` shows its week. An invalid date shows the current week | 1 (M2) |
| `/routines?routine=<id>&rbot=<bot>` | Routine details above the agenda. The User must approve a copied prompt before activation or `Run now`. A removed Routine shows its own page | 3 (M22) |
| `/groups/<id>` | Synchronous Group conversation with multiple Bots | 2 (M6) |
| `/channels/<slug>` | Asynchronous Channel view. The path uses the Channel slug (the name without `#`) | 2 (M6) |
| `/channels/<slug>?thread=<id>` | Channel with 400 px Thread Panel open (full-screen on mobile) | 2 (M6) |

### Admin

Desktop sends a CORS preflight before a GET with a bearer token. The Worker answers this preflight with an empty `204` for all API paths, including unknown paths. The GET still requires authorization.

The Worker compares the signed-in User ID with `ADMIN_OWNER_ID` before it serves an Admin page or API response. This check includes all child routes. An empty setting disables Admin. Each other visitor gets the standard `404` response ([ADR 0017](../adr/0017-admin-owner-only.md)).

Only the owner sees `Admin` in the User Menu and the Settings list on narrow screens. Web and Desktop have the sidebar and the six main pages. [M48](../roadmap/phase-3-admin.md) adds the data and catalog actions below.

| Route | View |
|---|---|
| `/admin` | Overview. On mobile, the list of Admin pages |
| `/admin?view=overview` | Overview on mobile |
| `/api/admin/analytics/<period>` | Counts for 7, 30 or 90 UTC days. Only the owner can read the counts. |
| `PATCH /api/admin/skills` | Only the owner can select one install count source for all Skills. |
| `/admin/users` | User growth and returning Users |
| `/admin/features` | Feature use, what starts a Run, and Apps |
| `/admin/health` | Failed Runs and the state of each service |
| `/admin/skills` | The Skill catalog. `?add=1` opens the dialog for a GitHub link |
| `/admin/skills/<skill>` | One Skill, live or draft. `?publish=1` publishes it, and `?off=1` opens `Turn off` and `Stop for everyone` |
| `/admin/skills/<skill>?version=<sha>` | The changes in a new version |
| `/admin/bots` | The ready-made Bots. Select `+` to open `/admin/bots/new`. |
| `/api/admin/bots` | The owner reads the latest versions with GET. POST creates, saves, tests or publishes a version. |
| `/admin/bots/<bot>` | One ready-made Bot. `?publish=1` opens the publication dialog. M48 adds `?off=1` later. |
| `/admin/bots/<bot>/test` | The result of the example questions |

### Desk Type Filters

`/desk?type=<type>` accepts these lower-case kebab-case values:

| Value | Desk Section | Item Kind | Phase |
|---|---|---|---|
| `approval` | Needs you (pending); Done while you were away (answered or expired) | Approvals from chat and background work, with every field | 1 (M2) |
| `secret-request` | Needs you (pending); Done while you were away (answered) | `request_secret` cards, with Save and `Not now` | 1 (M2) |
| `missed-run` | Needs you | Missed Runs | 1 (M3) |
| `profile-proposal` | Needs you | Profile Proposals | 1 (M2) |
| `usage-warning` | Needs you | Usage warning (percent left of a limit, with `checked hh:mm`, never money) | 1 (M2) |
| `routine` | Done while you were away | Routine results | 1 (M2) |
| `channel-reply` | Done while you were away | Channel replies | 2 (M6) |
| `dreaming` | Done while you were away | Dreaming summaries | 1 (M2) |
| `data-download` | Done while you were away | The file of `Download your data` is ready, or it failed | 3 (M42) |

`/desk?item=<id>` opens Desk at one item. The id is a Desk item id, or the id of an Approval from the Task detail. Notifications use this route.

- Desk scrolls to the card and shows an outline for four seconds. The address alone never answers the request.
- An answered item shows its result, also after `Got it`. If the result is not saved, the card shows `This was already answered.`
- An item that does not exist, or that is from a different account, shows `Item no longer available` and `Show all of Desk`. The other items stay below.

`?bot=` and `?type=` can be active together. A value that is not in the table shows all types. The `Desk` button of the sidebar and of the mobile Tab Bar adds the last filters that the User selected since the application started.

Trigger and Heartbeat results and Policy Gate skip notices use the `routine` type. Dreaming summaries use `dreaming`, never `routine`.

## Start of the application

`/` is the start address of web and Desktop, and the page after sign-in. On web and Desktop, `/chat` opens the same page.

- It opens the last conversation of the User on this device: a Bot, a Group, or a Channel. It keeps the query, for example `/?settings=account`.
- If no conversation is saved, or if it is archived or no longer exists, `/chat/chief-of-staff` opens. Thus the first run opens the Chief of Staff.
- If the list of Groups or Channels cannot load, the saved address opens. Its page shows the error and `Retry`.
- `/` shows only a loading indicator until it knows the address. It never shows a different conversation first. The Worker does not render this route, because only the device has the saved address.
- A link to a different page opens that page. `/sign-in?redirect=<path>` opens `<path>` after sign-in. The path keeps its query and its hash. Duck Bot ignores an address outside the application.
- The device saves one address for each User, with the drafts. Sign-out deletes it. If a session ends without sign-out, the same User gets it back. A different User never gets it.
- `Go home` on the `404` and `500` screens opens the Chief of Staff, not `/`. The last conversation can be the page that failed. A guest goes to `/`. When the application itself cannot start, `Go home` links to `/`.
- Mobile keeps the saved address in memory only. After a restart, `/` opens the Chief of Staff.

## Sidebar

Web and Desktop keep one 300 px Sidebar when the User changes main pages. Each page owns its Top Bar and panels.
A press on a conversation starts its main read. On web and Desktop, hover or keyboard focus starts it after 200 ms.
A press on Tasks, Routines, or Desk starts the list for that page.
The page shares the request. Navigation does not wait for it.
An early read does not open a socket, mark messages as read, or change Recent.
Duck Bot skips early reads when the device reports data saving.

The Sidebar and the mobile Chats page show a 60 px skeleton row while a list loads.
If a refresh fails, the saved rows stay visible.
If a list fails before its first answer, select `Try again` to load only that list.

| Item | Opens |
|---|---|
| `Chat` | The same conversation as the [start of the application](#start-of-the-application) |
| `Desk` | `/desk`, with the last [filters](#desk-type-filters). A neutral badge shows the number of items under `Needs you`. At zero, there is no badge |
| `Tasks` | `/tasks` |
| `Routines` | `/routines` |
| `Search or ask` | Nothing yet |
| `+` | A menu with `New Bot`, `New Group`, and `New Channel`. Each item opens its own dialog on the current route: `?new=bot`, `?new=group`, or `?new=channel` |
| `Pinned` | `/chat/chief-of-staff`. Only the Chief of Staff is pinned |
| `Recent` | All other Bots, Groups, and Channels, with the newest last message first |
| `Connect apps` | `?settings=apps` on the current route |
| User Menu, Usage Ring, and Settings | See [User Menu](#user-menu). The Usage Ring opens `?settings=usage`, and Settings opens `?settings=account` |

- The User can hide the Sidebar. The device remembers the choice.
- In a window below 768 px, the Sidebar starts hidden and opens over the page. A choice, `Esc`, or a click on the page closes it. This does not change the remembered choice.

## Mobile Tab Bar

The mobile app has no Sidebar. The pages Desk, Chats, Tasks, and Routines have a raised Tab Bar at the bottom, in this order. Only the active tab shows its name.

| Item | Opens |
|---|---|
| `Desk` | `/desk`, with the last filters, but never Approvals. The badge shows the same number as the Sidebar |
| `Chats` | `/chat`, with the lists `Pinned` and `Recent` |
| `Tasks`, `Routines` | `/tasks`, `/routines` |
| Search button beside the tabs | `/chat?search=1`. The field filters the conversations |
| `+` on Chats | A menu with `New Bot`, `New group`, `New channel`, and `Connect apps`. They open `?new=bot`, `?new=group`, `?new=channel`, and `?settings=apps` |
| Avatar at the left of the Top Bar | `?settings`: the Settings list with `Account`, `Usage`, all other tabs, and `Log out` |

- **No Tab Bar:** Conversations and Approvals show Back in place of the avatar. Approvals are `/desk?type=approval` and `/desk?item=<id>`, which a notification or a Task opens.
- **Back on Approvals:** From `?type=approval`, Back shows all of Desk. From `?item=<id>`, it opens the previous page.
- **Android Back:** It closes an open menu first, then the search field, and then goes to the previous page.
- **Safe areas:** The Tab Bar is above the system bar. The page scrolls behind the Tab Bar, and its last item stops above it. The keyboard covers the Tab Bar and does not lift it.
- **Text that is not saved:** A tab, the `+` menu, and the avatar ask first. See [Changes that are not saved](#changes-that-are-not-saved).

## Mobile Kanban

On a phone, `/tasks?view=board` shows one Kanban column at a time. The URL does not hold the visible column.

- **Column:** Its name, its number of Tasks, and its position show above the cards, for example `In progress`, `3`, and `2 / 4`.
- **Change the column:** The User swipes, or presses `Previous column` or `Next column`. This never moves a Task.
- **Move a Task:** The User opens the Task, presses its status, and selects a status in a drawer. The Task stays open.
- **After the move:** The board shows the new column of the Task. After a refused move, the column does not change, and the message is the same as on web.
- **Status filter:** The board has only the column of the filter. A Task that moves to a different status leaves the board, as on web.

## Overlays and Panels

Overlays and right-side panels attach as query parameters on the current route so navigation preserves context.
In a window below 1024 px, the right panel covers the page until the User closes it.

### Global Settings Modal

Open the Settings Modal on any route using `?settings=<tab>` (full-screen on mobile; `?settings` opens the mobile settings list). The text in `Search settings` is not in the URL.

The current code reads only `settings`, `provider`, `add=provider`, `add=custom`, `add=model` (one custom provider), `add=mcp`, `add=skill`, `add=catalog`, `add=upload`, `add=cloud`, `slot`, `q` (Bots, Apps, Skills, one vendor, and Models on a phone), `ready` (Bots), `show` (Account, Bots, Apps, Skills, Usage, Models, and one vendor), `edit` (Account and Ways to sign in), `linkFailed`, `confirmed`, `confirmFailed`, `error`, and `error_description` (Ways to sign in and Where you're logged in), `app` (Apps), `skill`, `mcp`, `review`, `pair`, and `agent` with `computer` (Models). Computers also reads `desktop`, `computer`, and `edit=name`. An unknown value of `settings` opens Account, and an unknown parameter opens the first page of the tab. The other parameters below are planned for M11, M23, M27, M28, and M35 to M47:

- `?settings` — The list of tabs, on mobile and in a web window below 768 px. A wider window shows Account beside the list
- `?settings=account` — Account: name, picture, and email, then one row for each part, and log out
- `?settings=account&edit=name` — Name and picture ([M41](../roadmap/phase-3-account.md))
- `?settings=account&show=sign-in` — Ways to sign in: link, unlink, and `Change password`. `&edit=password` sets the first password. The dialog `Change password` has no address. The name is `show`, because `view` belongs to Tasks and to the Bot Panel. After a link that failed, the provider sends the browser here with `&linkFailed=<provider>&error=<code>`. The page shows the reason one time and removes these parameters. After `Confirm it's you` with a linked method, it opens with `&confirmed=1` or `&confirmFailed=<provider>&error=<code>`. The action continues only if this browser started it in the last 10 minutes. The mobile app and the Desktop open this address in the browser, without a session token
- `?settings=account&show=devices` — Where the User is logged in: this device, then the other devices with `Log out` and `Log out all`. After `Confirm it's you` with a linked method, it opens with `&confirmed=1` or `&confirmFailed=<provider>`, as for `show=sign-in`
- `?settings=account&show=agents` — Coding Agents with access through the MCP Control Plane. Before #217, this list was in `?settings=apps`, and that address opens the App catalog
- `?settings=account&data=download` — Download the User data (#227). It opens the state of now: the form, the progress, or the ready file. After `Confirm it's you` with a linked method, it opens with `&confirmed=1` or `&confirmFailed=<provider>`. Desktop and mobile open this address in the browser for the download. `&data=delete` deletes the account in two steps (#231), if the server has it on. It uses the same `&confirmed=1` and `&confirmFailed=<provider>`. After the deletion, `/sign-in` shows the final date. Each API request then gets `403` with the reason `account_stopped`
- `?settings=account&view=server` — The User's own server: version, backups, and commands. Hidden on the Duck Bot server ([M11](../roadmap/phase-3.md))
- `?settings=general` — General (Theme, Send with, Advanced Mode, Time zone, and Open at login)
- `?settings=notifications` — Notifications: what to hear about, devices, and quiet hours. `&edit=quiet-hours` opens the time range ([M43](../roadmap/phase-3-notifications.md)). The old address `?settings=account#notifications` opens this tab too. The dialog closes with Back
- `?settings=notifications&view=telegram` — Telegram: account, Bot, and what it sends ([M27](../roadmap/phase-3-expansion.md))
- `?settings=bots` opens the Catalog. Use `&q=<query>` to search locally by name, topic, or App. Select `+` to open `/chat?new=bot`.
- `?settings=bots&show=mine` opens `Your Bots`. Use `&q=<query>` to search by name.
- `?settings=bots&ready=<bot>` — One ready-made Bot. `&add=1` opens the dialog that adds it
- `?settings=bots&sharedBot=<id>` shows a Shared Bot after sign-in. A link to `/share/<id>` opens this page.
- `?settings=bots&view=yours` opens the same list. [M28](../roadmap/phase-3-expansion.md#m28-shared-bots) adds copies from other people.
- `?settings=bots&bot=<bot>` shows the description and the counts of enabled Skills and Routines for one Bot. Select `Models` or `Skills` to open that page in the Bot Panel. Select `Routines` to see the Routines of this Bot. Select `Open chat` to start a chat. Add `&delete=1` to open the Delete Bot dialog for a specialist. The parameter `filterBot` keeps the Bot filter of the page under Settings. Add `&share=1` to check the Bot or stop sharing.
- `?settings=models` — Three Model Slot cards (`Main Model`, `Background Model`, `Backup Model`), vendors, and one row for each Coding Agent on each computer
- `?settings=models&q=<query>` — Search in all vendors and their Models, on a phone only. It does not change a Model Slot
- `?settings=models&slot=<slot>` — Model picker for one slot: `main`, `background`, `backup`, `decision`, `image`, `speech`, or `transcription`. [M44](../roadmap/phase-3-models.md) adds `realtime`
- `?settings=models&show=advanced` — Models with the `Advanced` part open. Not `view`, because the Bot Panel uses that parameter
- `?settings=models&provider=<id>` — One vendor: BYOK Key and its Models in foldable groups
- `?settings=models&provider=<id>&show=<list>` — The same page with the `on` or `off` list selected
- `?settings=models&provider=<id>&q=<query>` — Search results in the Models of one vendor
- `?settings=models&provider=<id>&add=model` — Add a Model with its ID and its Effort levels. Only for a custom provider
- `?settings=models&agent=<agent>&computer=<id>` — One Coding Agent on one computer: its computer, its sign-in state, and its Models. Without a Coding Agent of the User at this address, the page shows `Coding agent not found` and `Back to Models`. The text is the same for each reason
- `?settings=models&add=provider` — Add a new Model vendor and save its BYOK Key
- `?settings=models&add=custom` — Add a custom provider: name, address, and key. Not `type=custom`, because `type` belongs to the Desk
- `?settings=apps` — App catalog. The button at the top opens connected Apps
- `?settings=apps&show=connected` — Connected Apps and custom MCP servers. An App that needs the User is first. The name is `show`, because `view` belongs to Tasks and to the Bot Panel
- `?settings=apps&app=<id>` — One App: its accounts, tools by Action Class, Bots, and source. With `&show=connected`, Back returns to the connected list
- `?settings=apps&add=key` — Add the Composio BYOK Key (dialog on desktop, bottom sheet on mobile). Planned. In the current code, the dialog has no URL
- `?settings=apps&q=<query>` — Filtered App catalog search results
- `?settings=apps&add=mcp` — Add a custom HTTPS MCP server, with a Vault Secret or an OAuth sign-in if it needs one
- `?settings=apps&mcp=<id>` — One MCP server, custom or from the catalog: status and per-tool Action Class review
- `?settings=skills` opens the Skill Catalog. The button at the top opens installed Skills.
- `?settings=skills&show=All%20topics` shows all 12 topics. The `show` parameter keeps the `view` of the page under Settings.
- `?settings=skills&show=Writing` shows the ranked list for one topic.
- `?settings=skills&q=<query>` filters the Catalog. A GitHub link can open a repository.
- `?settings=skills&show=installed` opens installed Skills. Skills with an update come first.
- `?settings=skills&add=catalog&review=<skill>` opens the review of a fixed version from the Catalog.
- `?settings=skills&skill=<skill>` shows the Action Classes, files, Bots, source, and version of one installed Skill.
- `?settings=skills&skill=<skill>&review=update` — The changes of an update before it installs. Back opens the Skill
- `?settings=skills&add=skill` — The `+` menu: `From GitHub`, `Upload files`, and `Make with a Bot`. The current page accepts a GitHub link and includes `Upload files`
- `?settings=skills&add=upload` — Upload a Skill. `&review=<skill>` opens its review
- `?settings=skills&add=skill&review=<skill>` — Skill source and Action Class review before install
- `?settings=email` — Email: choose a service, or the service, the Bot addresses, and the allowed senders. [M47](../roadmap/phase-3-email.md) adds each service in steps.
- `?settings=email&add=cloudflare` — Connect Cloudflare Email with an API token. `&step=domain` selects the domain
- `?settings=email&add=resend` — Enter a domain and a Full access key.
- `?settings=email&show=setup` — The DNS records for Resend. The page below Settings keeps `view`.
- `?settings=email&view=service` — The connected service: test, domain, and token or key. `&remove=1` disconnects it
- `?settings=email&bot=<bot>` — The address and the switches of one Bot
- `?settings=email&add=sender` — Add an allowed sender
- `?settings=vault` — Built-in Vault Secrets and Infisical connection
- `?settings=computers` — Two groups: `Desktops` (paired local machines) and `Cloud computers` (Instabox)
- `?settings=computers&add=desktop` — Add a Desktop: the app or the command line (M38). `&type=app` waits for the Desktop to sign in
- `?settings=computers&pair=desktop` — Desktop Pairing code entry dialog
- `?settings=computers&add=cloud` — Connect Instabox with a BYOK Key. The page itself links an existing Computer
- `?settings=computers&desktop=<id>` opens one Desktop. The User can stop a Run and see folders, Coding Agents, and information.
- `?settings=computers&computer=<id>` opens one Computer. The page has power and key controls. The User can add, change, or remove a folder here.
- `?settings=computers&desktop=<id>&edit=name` — Name and color. It opens after Pairing or a cloud connection. The User can open it again from the details. A Computer uses `&computer=<id>` ([M40](../roadmap/phase-3-cli.md))
- `?settings=computers&desktop=<id>&remove=1` — Remove a computer. With active Runs, the button is `Stop Runs and remove`. A Computer uses `&computer=<id>`
- `?settings=computers&desktop=<id>&add=folder` — Request a folder. Only the paired Desktop can allow it ([M39](../roadmap/phase-3-cli.md))
- `?settings=computers&desktop=<id>&add=agent` — Add a Coding Agent. `&agent=<agent>` shows its details, and `&remove=1` removes it ([M40](../roadmap/phase-3-cli.md))
- `?settings=usage` — Two tabs: `Limits` (official vendor snapshots for each Coding Agent, opens first) and `Bots` (Duck Bot data: Runs for each day and Bot, and BYOK tokens). `&show=bots` opens the `Bots` tab

#### Add a Settings tab

[`tabs.tsx`](../../packages/features/src/screens/settings/tabs.tsx) has the one list of tabs, and [`settings-tab.ts`](../../packages/features/src/screens/settings/settings-tab.ts) has its type. The address, the header, Back, the desktop tabs, and the mobile list all read this list. To add a tab, add one entry. Do not change `settings-host.tsx`, `settings-route.ts`, or `SettingsModal`.

- **Tab:** `id` (the value of `?settings=`), `group`, `label`, `icon`, and `description` for a screen reader. The order in the list is the order on the screen.
- **`pages`:** the first page, then the detail pages. `when` has the parameters that open a detail page, and the first match opens. `reads` has more parameters, for example `q`. A page gets them in `params` and opens another page with `open({ provider: "openai" })`. `back` is necessary only when Back does not go to the first page.
- **Header action:** the page calls `useHeaderAction`.
- **`BottomBar`:** controls below a page on a phone, for example the search and `+` of Models. It gets `params` and `open`, so it keeps the search in `q`.
- **Header action:** the page calls `useHeaderAction`. `media` shows logos before the label. Keep its value with `useMemo`.
- **`fill`:** the page fills the height, and scrolls its own content. The catalog uses it to keep the mobile search bar at the bottom.
- **`useStatus`:** the short value and the text of the amber dot. Read data that the app has already, with `useCached`. `Apps` and `Models` read their list one time when Settings opens, because their dot must show before the User opens the tab. Do not add a poll. The text says what the User must do, because a color alone is not sufficient.
- **`settings`:** the names that `Search settings` finds. Use the same name as on the page. `words` has related words, and `params` opens a detail page. `desktopOnly` and `notOnMobile` hide a setting on a Surface that does not have it. This search is separate from `q`, the search in one page.
- **Errors:** follow [Changes that are not saved](#changes-that-are-not-saved).
- **Parameter names:** Settings clears each parameter of its pages when it opens or closes. Names such as `view` and `bot` also belong to the Bot Panel and to Tasks. The first ticket that adds one of them must keep the value of the page below.

### Changes that are not saved

These rules are for each page of Settings and of the Bot Panel:

- **Typed text:** `×`, Back, `Esc`, a click outside, another page, and Back of the browser or of Android ask `Discard your changes?` first. `Keep editing` changes nothing. `Cancel` does not ask. A reload does not ask.
- **Drafts:** The name and the instructions of a Bot stay as a draft, so they need no question. A Secret is never a draft.
- **Log out:** It deletes the typed text and the drafts of the Bots, so it asks `Log out and discard your changes?`. It does not ask for a message in the Composer ([chat.md](./chat.md#drafts-and-sign-out)).
- **Field error:** It shows below its field, and the text stays. A Secret field is empty after a save, also after a failed save.
- **First load:** Without the data, the page shows one error with `Try again`. After a failed refresh, the page keeps its last data.
- **Failed save:** The saved choice comes back, and one message says so. Offline, a save fails immediately and does not go out later.

In code: a dialog with fields is a `FormDialog`, a page with fields calls `useUnsaved`, and a sign-out control calls `useLogOut` (`packages/features/src/screens/settings/unsaved.tsx`). `TextField`, `NotReady`, and `SaveError` are in `parts.tsx` beside it.

### New Bot, Group, or Channel

The menu of the `+` button next to the search field in the Sidebar opens these dialogs on any route (Phase 2, M5/M6). On mobile, the `+` button is on Chats:

- `?new=bot` — New Bot: name, description, and duck. A new Bot starts read-only
- `?new=group` — New Group: name and two or more Bots
- `?new=channel` — New Channel: name, optional description, and one or more Bots

These are three dialogs. A dialog has no control that changes it to a different type.

### User Menu

Select the User avatar and name at the bottom of the Sidebar. This opens the **User Menu** on any route. Mobile has no User Menu: the avatar opens the Settings list.

- Header — User name and email
- `Account` — Opens `?settings=account` (uses `Account` because [GLOSSARY.md](../../GLOSSARY.md#memory) reserves `Profile` for Memory)
- `Notifications` — Opens `?settings=notifications`
- `Log out` — Ends the session and shows `/sign-in`

### Top Bar

- **Bot chat:** The Bot Identity shows the avatar, the name, and the active Model. It opens `?panel=profile`. The avatar shows when the Bot thinks, works, or waits.
- **Active Model:** The Main Model of the Bot, or its Coding Agent. If a different Model answers, the pill shows that Model and its role, for example `Gemini 3 Pro · Backup`. The server records this Model in the steps of the turn.
- **Actions in a Bot chat:** `Work` opens and closes the Work Panel (`?panel=work`). `More` opens `?panel=profile`. On mobile, the two buttons share one pill.
- **Group:** The pill shows two avatars, the name, and the number of Bots. The menu of the Group is at the right: `Rename`, `Who replies`, `Archive`, and `Delete`. The menu of a Channel has no `Who replies`. After `Delete`, the User goes to `/chat`.
- **Channel:** The pill shows `#` and the name. The menu of the Channel is at the right.
- **Other pages:** A centered title and the actions of the page. Tasks also shows `List` and `Board` at the left.
- **Mobile:** Back is at the left of the pill and opens `/chat`. Pages with the [Tab Bar](#mobile-tab-bar) show the avatar there.
- **Small width:** The pill shortens a long name. It does not cover an action.

### Work Panel

The 400 px Work Panel is beside the chat on web and Desktop. In a narrow window, it covers the chat. On mobile, it is a drawer. The Work Panel and the Bot Panel use the same `panel` parameter, so only one of them is open. The Composer keeps its draft and its files.

- `/chat/<bot>?panel=work` — The current step, the time, the name of the computer, `Stop`, and the activity of one day
- `/chat/<bot>?panel=work&view=computer` — The computer settings of the Bot, with Back

The panel gets the work of all threads of the Bot from `GET /api/bots/:bot/work`. `Stop` shows "Stopped" only after the server confirms and the work is gone from this list.
The search of the Activity Log is in Bot Panel `Memory`. The Computer screen and `Take control` come with [M15](../roadmap/phase-3-computers.md).

### Bot Panel

Open `Models` and select a Coding Agent under Main model for direct chat.
Use `Computers` to select a paired Desktop or Instabox.
[ADR 0012](../adr/0012-interactive-agent-brain.md) defines failover and Approval requirements.

The 400 px Bot Panel is beside the chat on web and Desktop. The chat stays active, without blur. In a window below 1024 px, the panel covers the chat. On a phone, it is a drawer with a grabber and no ×.
Use `?panel=<tab>` on `/chat/<bot>` to open the panel. Escape goes back from a page, then closes the panel.
The User changes the name and the instructions in `Profile`. `Save` and `Cancel` show when there is a change. Text that is not saved stays until the User closes the app, reloads, or signs out. `Log out` asks first. The other pages follow [Changes that are not saved](#changes-that-are-not-saved).
To add a page, add its name to `bot-route.ts` and an entry to `panel-pages.tsx` in `packages/features/src/screens/bot`.

The earlier names `view=brain` and `view=computer` open `Models` and `Computers`. The earlier name `mode=advanced` opens `Custom`. `botApp` is not `app`, because Settings clears `app` when it closes. The page of the App then stays.

- `/chat/<bot>?panel=profile` — Name, instructions, the links `Models`, `Apps`, `Skills`, `Computers`, and `Routines`, and `Delete Bot`
- `/chat/<bot>?panel=policy` — Policy (`Simple` presets, `Runs` link for Heartbeat and limits, Pause this Bot)
- `/chat/<bot>?panel=policy&mode=custom` — Policy `Custom` tab (per-Action-Class controls)
- `/chat/<bot>?panel=memory` — Counts of facts, learned things, and events of today, Memory Changelog, the Dreaming switch, and JSON/Markdown export

Bot Panel drill-ins add `&view=<name>` (or `&export=memory` for export). On a phone, each Memory page is a drawer over the `Memory` tab, and Back returns to that tab. The other pages open in the drawer of the panel:

- `/chat/<bot>?panel=profile&view=models` — Per-Bot Model Slots (`Main Model`, `Background Model`, `Backup Model`), Effort overrides, and the Advanced Models. These are `Decision Model`, `Image Model`, `Speech Model`, and `Transcription Model`. `Decision Model` shows only when a Model is saved for it, until its [comparison](../testing.md#decision-model-comparison) passes
- `/chat/<bot>?panel=profile&view=apps` — Per-Bot App toggles
- `/chat/<bot>?panel=profile&view=apps&botApp=<id>` — One App: its switch, and one switch for each account ([M35](../roadmap/phase-3-apps.md)). Back returns to the list of Apps
- `/chat/<bot>?panel=profile&view=skills` — Per-Bot Skill toggles
- `/chat/<bot>?panel=profile&view=computers` — Execution target (`Desktop` or `Computer`) and `Folders`: each allowed folder, and the one where the Bot starts
- `/chat/<bot>?panel=profile&delete=1` — Delete Bot dialog. The Chief of Staff does not have it
- `/chat/<bot>?panel=policy&view=runs` — Heartbeat (switch and quiet hours) and Run limits (Runs per day, Coding Agent time limit)
- `/chat/<bot>?panel=memory&view=profile` — Profile facts with `Remove`, and Profile Proposals
- `/chat/<bot>?panel=memory&view=long-term` — Long-term Memory with search and `Forget`
- `/chat/<bot>?panel=memory&view=changes` — Memory Changelog with `Undo`
- `/chat/<bot>?panel=memory&view=activity` — Activity Log for one day, with search across archived days
- `/chat/<bot>?panel=memory&export=memory` — Export Memory dialog (Markdown or JSON)

### Run output

Select `See output` in chat or in Settings → Computers → Running now.
On Android, the output opens in landscape. Close it to return to portrait.
The dialog shows redacted text for a Coding Agent, a terminal command, or a Skill script.
It shows the Run status, the exit code when available, and the time of the last update.
Select `Stop` to stop the Run. Closing the dialog keeps the Run active.
Duck Bot checks all available Secret values in Vault before it starts a Run.
If the check fails, Duck Bot does not start the Run.
For older Runs without verified redaction, Duck Bot hides the title, summary and output.
The server keeps the last 2,000 output rows. The dialog shows the number of removed rows.
The server records gaps between received Desktop events, including the final event.
Permission requests and Run metadata do not cause gaps when the server receives them.
The BotAgent migration `0015_run_output_gaps` records this information for new events only.

### Computer screen

In Settings → Computers, select a Computer without a screen. Select `View screen` to open the Computer window.
Select `See output` to view an active Run. If no Run is active, the window offers the latest Run on that Computer.
The server filters by Computer before it limits the list of Runs.

`/chat/<bot>?view=screen` opens the Computer in View only on web and Desktop.
Only the synthetic Computer in the [M13](../roadmap/phase-3-computers.md) test supports this view.
Select `Open` in Settings → Computers or in the Bot Panel.
The link includes `&target=<id>`. A different Computer cannot replace the selected Computer.
The Bot must use the Computer. Its Policy must allow Read.
A grant expires after 30 seconds. A session ends after 15 minutes or after four seconds without a frame request.
`Disconnect` ends the session. If the Surface goes into the background, it clears the picture and ends the session.

## Desktop-Only Screens

Settings can request a folder on each Surface. Only the paired Desktop can grant access.

### Desktop folders

`PATCH /api/desktops/:desktopId` accepts `{ action: "remove", path, updatedAt }` from the signed-in User.
Use the timestamp from `foldersUpdatedAt`. A changed list, active Run or unsupported Desktop returns 409.
Removal keeps all files and takes effect even when Desktop is offline.

`PATCH /api/desktops/:desktopId` also accepts `{ action: "request", path, surface }` and `{ action: "cancel", id }`.
Settings shows `Cancel` during the 24 hours and `Ask again` after expiry.
There is no HTTP route to allow a folder. The paired Desktop shows the question after it connects.
