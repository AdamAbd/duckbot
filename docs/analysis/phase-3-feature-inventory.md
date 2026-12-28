# Phase 3 Feature Inventory

Inventory date 27 December 2026. It describes the application before the visual change.
`Today` always means commit `462677d`. The state of each pull request is from the inventory date.

Use the list of your feature group before you change a screen. Keep each route, action, and recovery path in the list.
The [Figma feature pages](../roadmap/phase-3-ui.md#feature-groups) stay the reference for content, fields, and order.

## How to read the lists

- **Routes** has the routes from the [canonical route table](../architecture/routes.md). `Planned` routes do not exist in the code. They show the default page of the overlay, or the 404 page.
- **Actions** has what the User can do today.
- **Recovery today** marks four paths: `Retry`, `Offline`, `Expired`, and `Denied`. `Denied` means that the User, a Policy, or the device refuses permission. A path that is not in the line does not exist.
- **Missing states** names the ticket or the milestone that adds each state, or its new design. If a state has no Figma screen, build it from the shared components ([decision](../roadmap/phase-3-ui.md#design-reference)).
- The code supplies each line. [Checks on the running application](#checks-on-the-running-application) names the points that a test also confirmed.

These rules apply to all groups today:

- A failed read shows its error after three automatic retries on web and Desktop, about 7 seconds. Mobile retries one time. The account request does not retry.
- A page that needs an account sends a guest to `/sign-in?redirect=<path>`. The User returns to the path and the query. The redirect loses the hash ([#36]).
- Web, Desktop, and mobile use the same routes and screens. The lists name each exception.

## Lists

### 01 · Account access

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2255-421545)

- **Routes:** `/`, `/sign-in`, `/sign-up`, `/desktop/signed-in` (web only). Mobile also has `/auth/callback`.
- **Planned routes:** `/reset-password` with `?token=` (M41), `/setup` (M10), `/keep-account` (M42).
- **Actions:** Sign up or sign in with Google, GitHub, or email and password. Open Desktop from the browser with `Open Duck Bot`. In the first chat, add a BYOK Key and connect email and calendar.
- **Recovery today:**
  - `Retry`: a wrong password keeps the form and the email. Desktop has one action for each startup, server, session, and Keychain problem.
  - `Offline`: Desktop keeps the session and offers `Try again`. Web and mobile show the error page of group 14.
  - `Expired`: an old Desktop link says `This sign-in link expired` and starts sign-in again.
  - `Denied`: a cancelled browser sign-in returns to a Desktop page with one action.
- **Missing states:**
  - Loading that locks all buttons: [#35].
  - Workers AI account ID and API token on one card: [#37].
  - Setup with a wrong or used code: M10. Wrong address, no answer, or old version of a server: M25.
  - Password reset, with an expired or used link: M41. `Keep account` during the 7 days after deletion: M42.
  - Sign in with Apple: M26.

### 02 · Chat and replies

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2255-421577)

- **Routes:** `/chat` (list on mobile, opens the default chat on web and Desktop), `/chat/<bot>`.
- **Actions:**
  - Send, add instructions during work, Stop, and select a Suggestion Chip.
  - Copy and Retry the last Bot reply. Edit and Copy the last User message. Open the Worked Trace.
  - Attach up to four files of 5 MB each, and Retry or Remove each file. Drop files on the chat. Use `@`, `/`, and `/project`.
  - Select a project folder, `Read only`, `Remember for this Bot`, and `Continue without a project`.
  - Answer a question card or a docked Approval. Pause or Reassign a handoff from the `…` menu of its progress row. Jump to the newest message.
  - [PR #97](https://github.com/AdamAbd/duckbot/pull/97) (merged later) removes `Approve` from the docked Approval of a Routine change.
  - Open Work (Work Panel) and More (Bot Panel). The Work Panel shows the current step, the time, and the computer. It stops work, and it shows the activity of one day ([#64]). The Bot Identity shows the active Model and also opens the Bot Panel. Each Bot keeps its own draft.
- **Recovery today:**
  - `Retry`: chat history, a failed reply, a file upload. A BYOK Key error also has `Update key`. Failover shows a card.
  - `Offline`: a notice shows above the Composer after 1.5 seconds. Unsent messages wait and go out one time.
  - `Denied`: a folder without access says `Check folder access and try again.`
- **Missing states:**
  - Waiting, percent, and preview for a file: [#43], [#44]. One file that is `Not available` or `Read in part`: [#42].
  - A send during an upload that goes out later: [#44].
  - `Reconnect` for an App with an expired sign-in: [#53].
  - New design for `Couldn't load this chat`: [#53].
  - Draft and scroll position that stay in each state: [#53].

### 03 · Approvals and Secrets

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2255-421609)

- **Routes:** No own route. The cards show in `/chat/<bot>`, Groups, Channels, Threads, and Desk.
- **Actions:** Approve, Deny. For an email: read, Edit, Save, and Send. For a Secret: enter the value and save it to the Vault, or select `Not now`, also on Desk. PR #97 shows all values of a Routine change, also on Desk, and says `Nothing changed` after Deny.
- **Recovery today:**
  - `Retry`: a failed answer shows a Toast in chat and keeps the card. A Secret that does not save keeps its form and shows the error. A Secret request that does not load shows `Try again` ([#47]).
  - `Expired`: after 24 hours, the card shows `Expired` without buttons.
  - `Denied`: Deny shows a result row. A second answer shows `This was already answered.` The daily email limit disables Send.
- **Missing states:**
  - Full request, status label, result of the first answer, correct result text for each Action Class, and closure without `Deny`: [#46].
  - Error on the card instead of only a Toast: [#46]. The busy text `Denying...` exists.

### 04 · Desk and Memory

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2255-421641)

- **Routes (Desk):** `/desk`, `/desk?bot=<bot>`, `/desk?type=<type>`, `/desk?item=<id>`. Types today: `approval`, `secret-request`, `missed-run`, `profile-proposal`, `usage-warning`, `routine`, `channel-reply`, `dreaming`.
- **Routes (Memory):** `/chat/<bot>?panel=memory`, `/chat/<bot>?panel=memory&view=activity`, `/chat/<bot>?panel=memory&export=memory`. The code also has `view=profile`, `view=long-term`, and `view=changes`.
- **Actions (Desk):** Approve, Deny, Run now, Skip, `Got it`, Open chat, View usage, Change limit, See changes, Undo. Filter by Bot and type in one menu ([#54]).
- **Actions (Memory):** Remove a Profile entry and answer a Profile Proposal. Search Long-term Memory and Forget an entry. Undo a change. Select a day and search the Activity Log. Export as Markdown or JSON.
- **Recovery today:**
  - `Retry`: Desk load, the email preview on Desk, and Memory export. An Undo in Changes shows its error.
  - `Failed`: a failed Approve, Deny, Run now, Skip, or `Got it` shows its error on the card, and the item stays ([#54]).
  - `Offline`: Desk keeps the last result below the error. The error tells the User to check the connection.
  - `Expired`: an expired Approval is in `Done while you were away`.
  - `Answered`: after an answer from another session, Desk loads again and shows the first result ([#55]).
  - `Denied`: the User can deny a Profile Proposal.
- **Missing states:**
  - Load error for the Profile, Long-term Memory, Changes, Activity Log, and the Dreaming card. Today they look empty: [#56].
  - Error after a failed Remove, Forget, or Dreaming Undo: [#56].
  - Memory counts, the Dreaming row, and the Activity Log timeline: [#84].
  - Web and Desktop alerts that open one item: M43. The route already works.

### 05 · Routines

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2255-421673)

- **Routes:** `/routines`, `/routines?bot=<bot>`. The code also has `week`, `day`, `routine`, and `rbot`.
- **Actions:** Change the week and the day, filter by Bot, open a Routine, Run now, Open chat. Create, change, pause, resume, and delete are in chat only. A card in chat lets the User select a time and create the Routine ([#59]).
- **Recovery today:**
  - `Retry`: the week and the details of one Routine.
  - `Offline`: `Could not load routines` with `Try again`. The last result stays when it exists.
  - `Denied`: at `462677d`, a Bot saves a Routine without a question. PR #97 makes the User approve each create, change, resume, and delete.
  - A removed Routine shows `This Routine is no longer available.` and Close.
- **Missing states:**
  - Result of Run now, for example the Run Limit or no available Desktop. Last Run result, and the page of a removed Routine: [#58]. Today a failed request keeps the dialog without a message.
  - Loading, offline, `Paused`, and day cards: [#57].

### 06 · Computers and Coding Agents

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2255-421705)

- **Routes:** `?settings=computers`, `?settings=computers&pair=desktop`, `?settings=computers&add=cloud`. The folder allowlist is a Desktop-only screen without a web route.
- **Planned routes:**
  - M38: `?settings=computers&add=desktop` with `&type=app`.
  - M39: `?settings=computers&desktop=<id>`, `?settings=computers&computer=<id>` with `&edit=folder`, `?settings=computers&desktop=<id>&remove=1` or `&computer=<id>`, `?settings=computers&desktop=<id>&add=folder` with `&allow=folder` and `&remove=folder`.
  - M40: `?settings=computers&desktop=<id>&edit=name` or `&computer=<id>`, `?settings=computers&desktop=<id>&add=agent` with `&agent=<agent>` and `&remove=1`.
- **Actions:**
  - Pair, Pair again, and Remove for a Desktop. `Pause all Runs` on each Surface. Check a Coding Agent again with `Sign in`.
  - Connect Instabox, then Create, Wake, Pause, or link a cloud Computer. Change its folder and key. Add accounts.
  - In chat: read the steps, the diff, and the output of a Coding Agent Run. `Review changes` and Stop. Run now or Skip a Missed Run.
  - On Desktop: Pair, Use a code, and Remove. Add or remove a folder, and select its access. The tray has `Open Duck Bot`, `Pause all Runs`, and `Quit`.
- **Recovery today:**
  - `Retry`: `Try again` for the Computers list and for a cloud Computer that does not answer, and `Check now`.
  - `Offline`: a Desktop shows since when it is offline. A Missed Run names one of four reasons.
  - `Expired`: `That code expired. Get a new one in the Desktop app.` After too many tries, the page shows the wait time.
  - `Denied`: a folder shows `No access`. A rejected Instabox key shows `Fix`. A Desktop that the User removed shows `Pair again`.
- **Missing states:**
  - Screen of the Computer and `Take control` in the Work Panel: M15. Mobile check of the computer name and the complete Coding Agent Approval: [#65].
  - The Run list before Remove, a page for each computer, a folder request, and its expiry: M39.
  - Waiting for a new Desktop, and a server without the Desktop app: M38. Name, color, and agent control: M40.
  - Correct platform of a Windows or Linux Desktop: M13.

### 07 · Groups and Channels

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2255-421737)

- **Routes:** `/groups/<id>`, `/channels/<slug>`, `/channels/<slug>?thread=<id>`, `?new=bot`, `?new=group`, `?new=channel`.
- **Actions:**
  - Group: send, set `Who replies` (Lead, Auto, All, Mention) and the Round Limit in one dialog, Continue 3 rounds, Request summary.
  - Channel: start a Thread, reply, Continue 3 rounds, Request summary, add labels with `key=value`, open the Reply Summary, a Report, or a Task.
  - Both: Rename, Archive, Unarchive, Delete, answer an Approval.
  - Create a Bot, a Group, or a Channel in three separate dialogs. The menu of `+` opens them ([#50]).
- **Recovery today:**
  - `Retry`: a Group or a Channel that does not load.
  - `Offline`: none. In the code, a first load without a network opens the 404 page, and a Thread says that it is gone.
  - `Denied`: an archived conversation has no Composer, and the server adds no new messages. Its menu has `Unarchive`. The create dialog shows a refused request beside the form.
- **Missing states:**
  - Failed message that keeps the text, load error above saved messages, Not found page, loading, and offline: [#48].
  - Thread load error. Today each error shows `This thread is gone.`: [#48].
  - Bot Tint and handoff progress: done in [#49]. Attached files: [#51]. Message actions: [#52].

### 08 · Tasks

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2255-421769)

- **Routes:** `/tasks`, `/tasks?view=board`, `/tasks?view=board&bot=<bot>&status=<status>&label=<label>`, `/tasks?task=<id>`.
- **Actions:** Select List or Board, filter, create a Task, drag a card on web and Desktop. In the panel: change the status and the labels, Release, open the link, Discuss, open or unlink the Thread, open the Approval of the Task ([#61]). `Waits on` and notes are text only.
- **Recovery today:**
  - `Try again`: the Task list and one Task. A failed change shows a Toast. After a refused move, the card returns, and the Toast says that the Task stays in its original column.
  - A failed Release shows a Toast. A failed Discuss shows its message in the dialog, and `Discuss` tries again. The Task keeps its state ([#62]).
  - `Offline`: `Could not load tasks` with `Try again`. The last result stays when it exists.
  - A removed Task opens the page `Task no longer available`. `Back to tasks` keeps the view and the filters.
- **Missing states:**
  - Move without a drag on a phone: [#63].

### 09 · Account settings

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2255-421801)

- **Routes:** `?settings` (list on mobile), `?settings=account`, `/oauth/consent`.
- **Planned routes:**
  - M23: `?settings=general` ([#70], [#71]). Today it shows Account.
  - M41: `?settings=account&edit=name`, `?settings=account&view=sign-in` with `&edit=password`, `?settings=account&view=devices` with `&confirm=others`, `?settings=account&view=agents`.
  - M42: `?settings=account&data=download` with `&data=delete`. M11: `?settings=account&view=server`.
- **Actions:** Change the name, Time zone, and Theme. Link or unlink a sign-in method, and set a first password. Log out. Allow or Deny a Coding Agent on the consent screen, and remove its access in the Apps tab.
- **Recovery today:**
  - `Retry`: the account and the sign-in methods. A failed log out in the User Menu shows a Toast.
  - `Expired`: an old consent link says `This link has expired`.
  - `Denied`: Deny on the consent screen gives no access. `Delete account` is disabled with `Account delete is not available yet.`
- **Missing states:**
  - Message after a failed Theme or Time zone save, and the old value: [#70]. Error and offline pattern of all Settings pages: [#87].
  - Notice for a different device time zone: [#70]. Settings search with no result: [#69].
  - Load error of `Agents with access`. Today the section disappears: M41.
  - Failed log out that names the device, and the notice for one sign-in method: M41.
  - Download and deletion states: M42. State of an own server: M11.

### 10 · Models and providers

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2255-421833)

- **Routes:** `?settings=models`, `?settings=models&slot=<slot>`, `?settings=models&q=<query>` (phone), `?settings=models&provider=<id>`, `?settings=models&add=provider`.
- **Planned routes:**
  - M37 and M44 add more slots to `?settings=models&slot=<slot>`.
  - M36: `?settings=models&agent=<agent>&computer=<id>`, `?settings=models&add=provider&type=custom`.
  - M37: `?settings=models&view=advanced`, `?settings=models&provider=<id>&show=<list>`, `?settings=models&provider=<id>&q=<query>`, `?settings=models&provider=<id>&add=model`. Search and `Add model` exist today without a route.
- **Actions:** Select a Model and Effort for three slots. Select a Coding Agent as Main Model. Add, replace, or remove a BYOK Key of a provider. Refresh, search, switch, and add Models by ID. Open Computers.
- **Recovery today:**
  - `Retry`: the Models tab and one provider. A failed live list shows suggested Models.
  - `Denied`: a provider without a key shows `Key missing`. A rejected key stays in the form with its reason.
  - A refused key, a reached provider limit, and a provider that does not answer show beside the provider with `Fix`. The provider page has one repair action.
  - An unknown provider offers `Back to Models`.
- **Missing states:**
  - Search with no result, and Model groups: M37.
  - Custom address error, and an offline Coding Agent: M36. Realtime Model: M44.

### 11 · Apps and Vault

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2255-421865)

- **Routes:** `?settings=apps`, `?settings=apps&show=connected`, `?settings=apps&app=<id>`, `?settings=apps&q=<query>`, `?settings=apps&add=mcp`, `?settings=apps&mcp=<id>`, `?settings=vault`.
- **Planned routes:** `?settings=apps&add=key`. The dialog has no URL now.
- **Actions:**
  - Apps: save the Composio Key, search, filter by category, Connect, Sign in again, start a prompt, copy the webhook address, Disconnect.
  - Custom MCP: add a server, confirm the Action Class of each tool, Save, Disconnect.
  - Vault: search, add, replace, or delete a Secret. Connect or disconnect Infisical, and select where new Secrets go.
- **Recovery today:**
  - `Retry`: Apps, one MCP server, and the Vault.
  - `Expired`: an App shows `Sign in again` or `Not working` with `Sign in`. A new connection waits for up to 10 minutes.
  - `Denied`: an MCP server shows `Needs a key`. When Infisical does not delete a Secret, the row stays with the reason and `Try again` ([#80]).
  - `Not available`: a Secret of an Infisical project that is not connected. The same project makes it available again.
  - A removed MCP server shows `This server is gone`. A search with no result has a text. An empty Vault has its own state.
- **Missing states:**
  - Catalog loading, error, and empty search in the new layout: [#77].
  - Failed MCP sign-in or connection: M34. Expired account of an App with several accounts: M35.
  - Vendor quota limit of an App: [M34](../roadmap/phase-3-apps.md).

### 12 · Bot settings

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2255-421897)

- **Routes:** `/chat/<bot>?panel=profile`, `/chat/<bot>?panel=policy`, `/chat/<bot>?panel=policy&view=runs`, `/chat/<bot>?panel=profile&view=apps`, `/chat/<bot>?panel=profile&view=skills`, `/chat/<bot>?panel=profile&view=models`, `/chat/<bot>?panel=profile&view=computers`. The code also has `mode=advanced`. The old links `view=brain` and `view=computer` open `Models` and `Computers`.
- **Planned routes:**
  - M23: `/chat/<bot>?panel=policy&mode=custom` ([#82]), `/chat/<bot>?panel=profile&delete=1` ([#86]).
  - M35: `/chat/<bot>?panel=profile&view=apps&app=<id>`.
- **Actions:** Change the name and the instructions. Select Models and Effort. Turn Apps and Skills on or off. Select the computer and the Working folder. Start a new coding task. Select a Policy preset or a level for each Action Class. Set the double-check, Heartbeat, quiet hours, Runs per day, and time limit. Open Routines.
- **Recovery today:**
  - `Retry`: the panel, the instructions, a failed save, Models, Apps, Skills, Computers, and Policy.
  - `Expired`: an App with an expired sign-in shows Reconnect.
  - `Denied`: `Folder access removed. Choose another folder.` The Policy has no `Allow` for `spend`. A refused Policy change returns to the saved level.
- **Missing states:**
  - Paused Bot. Today the switch is disabled: [#82].
  - Delete Bot, with `Working` and `Deleting`: [#86]. [PR #96](https://github.com/AdamAbd/duckbot/pull/96) (open, [#85]) changes the server: it can answer `deleting` and continue later. No screen uses it yet.
  - Accounts of one App: M35. Advanced Models of one Bot: M37 and M44.

### 13 · Notifications

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2255-421929)

- **Routes:** `?settings=notifications`. On web and Desktop it opens the section in Account, also with `?settings=account#notifications`. Mobile has its own page.
- **Planned routes:** `?settings=notifications` with `&edit=quiet-hours` (M43), `?settings=notifications&view=telegram` (M27).
- **Actions:** Turn on this device. Select `Needs you` and `Done while you were away`. Approve or Deny from an alert on web, Desktop, and Android. Open Desk from an alert. PR #97 makes `Approve` open Desk for a Routine change.
- **Recovery today:**
  - `Retry`: the preferences, a failed save, and a device that does not register.
  - `Denied`: a blocked permission shows one action: `Open settings` in the mobile app, or `Check again` on web. An unsupported device shows a text.
  - A failed answer opens Desk on web. Mobile says `Couldn't answer. Open Desk to try again.` or `That request was already answered.`
- **Missing states:**
  - Desktop alerts on each page, alerts for results, device list, quiet hours, and a test alert: M43.
  - New design for loading, load error, and failed save. An offline answer: M43.
  - Bot name on Android, and an alert that waits for an offline phone: M25. iPhone alerts: M26. Telegram: M27.

### 14 · Page recovery

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2255-421961)

- **Routes:** `/404`, `/500`, and each unknown page.
- **Actions:** `Go home`, `Try again`. On mobile, Back closes the newest overlay first.
- **Recovery today:**
  - `Retry`: `Try again` starts the session check again.
  - `Offline`: a failed session check shows the 500 page. It does not name the connection.
  - `Denied`: a guest goes to sign-in and returns to the page.
- **Missing states:**
  - Offline text, loading on `Try again`, a kept hash, one shared recovery part, and the mobile layout: [#36].
  - 404 page for Admin when the account is not the owner: M48.

### 15 · Admin

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-937597)

- **Routes:** None today. Each address shows the 404 page with HTTP status 404.
- **Planned routes (M48):** `/admin`, `/admin?view=overview`, `/admin/users`, `/admin/features`, `/admin/health`, `/admin/skills` with `?add=1`, `/admin/skills/<skill>` with `?publish=1` and `?off=1`, `/admin/skills/<skill>?version=<sha>`, `/admin/bots`, `/admin/bots/<bot>` with `?publish=1` and `?off=1`, `/admin/bots/<bot>/test`.
- **Actions:** None today.
- **Recovery today:** None.
- **Missing states:** Loading, empty, error, no access, wrong link, and offline: M48.

### 16 · View and control

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-937712)

- **Routes:** None today. The page ignores `view=screen`.
- **Planned routes (M13 to M16):** `/chat/<bot>?view=screen`.
- **Actions:** None today. The User can only read the last lines of a Run and stop it (group 06).
- **Recovery today:** None.
- **Missing states:**
  - Expired or refused access: M13. Output: M14. Screen loading, connection lost, no screen, and another controller: M15.
  - Untrusted or removed device, and Stop sharing: M16. Asleep and no answer: M17. Locked Desktop: M18. Private sign-in: M29.

### 17 · Email for Bots

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-938049)

- **Routes:** None today. `?settings=email` shows Account, which has an Email section when the server has an email domain.
- **Planned routes (M47):** `?settings=email`, `?settings=email&add=cloudflare` with `&step=domain`, `?settings=email&add=resend`, `?settings=email&view=setup`, `?settings=email&view=service` with `&remove=1`, `?settings=email&bot=<bot>`, `?settings=email&add=sender`.
- **Actions:** Read the address of each Bot. Add or remove an allowed sender. Edit, Send, or Deny an email (group 03).
- **Recovery today:** `Denied`: the daily limit disables Send, and Account shows the limit. An unknown sender starts no Run.
- **Missing states:**
  - Incoming email in the chat: [#67].
  - Load error of the Email section. Today the section disappears: M47.
  - Loading, no service, setup steps, failed step, waiting replies, and a stopped token: M47.

### 18 · Usage

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-938164)

- **Routes:** `?settings=usage`, `?settings=usage&show=bots`.
- **Actions:** Read the Runs of each day and Bot and the tokens of each Model vendor for `Today`, `7 days`, or `30 days`. Read the percent left of each Coding Agent limit, its reset time, and its pace. Load the newest saved numbers with `Refresh`. Turn `Warn me at 20% left` on or off. Open Usage from the Usage Ring.
- **Recovery today:** `Retry`: usage data and the warning setting. Without limits, the page says `No limits yet` with `Pair Desktop`. After a reset, the limit says `Waiting for next check`. Without Runs, the `Bots` tab says `No runs yet`.
- **Missing states:**
  - Warning for each limit: [#74].
  - Numbers from a real Desktop. Today no application sends them: [#75].

### 19 · Skills

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-938501)

- **Routes:** `?settings=skills` with `&q=<query>`, `?settings=skills&skill=<skill>` with `&review=update`, `?settings=skills&add=skill`, `?settings=skills&add=skill&review=<skill>`.
- **Planned routes:**
  - M45: `?settings=skills&view=installed`, `?settings=skills&view=topics`, `?settings=skills&topic=<topic>`, `?settings=skills&q=<query>`, `?settings=skills&add=upload` with `&review=<skill>`.
- **Actions:** Search or paste a GitHub link. Read the files and the Action Classes, then add the Skill. Open an installed Skill, start a chat with a prompt, review an update, and remove the Skill.
- **Recovery today:**
  - `Retry`: the installed list. A wrong link shows its error in the form.
  - `Expired`: after 1 hour, `Skill review expired` returns to Add Skill.
- **Missing states:**
  - Catalog loading, error, and no result. Safety check in progress, warning, and blocked Skill. Upload errors: M45.
  - Skill that the owner stopped: M48.

### 20 · Bots and sharing

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-938736)

- **Routes:** None today. `?settings=bots` shows Account.
- **Planned routes:**
  - M46: `?settings=bots` with `&q=<query>`, `?settings=bots&ready=<bot>` with `&add=1`.
  - M28: `?settings=bots&view=yours`, `?settings=bots&bot=<bot>` with `&share=1` and `&delete=1`.
- **Actions:** None today. `?new=bot` (group 07) creates an empty Bot.
- **Recovery today:** None.
- **Missing states:**
  - Catalog loading, error, no result, failed Add, and offline: M46.
  - Closed link, private text found, failed Add of a copy, and offline: M28.

### 21 · Images and voice

[Gap brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-938851)

- **Routes:** None today or planned. The functions show in `/chat/<bot>`.
- **Actions:** None today. A Bot can read an attached picture. The Composer has a `Dictate` button that no screen turns on.
- **Recovery today:** None.
- **Missing states:**
  - Picture, dictation, and Read aloud: loading, no Model, error, blocked microphone, and offline: M37.
  - Live Call: connecting, no Model, lost connection, and an Approval in a call: M44.

## Routes that no group owns

These parts of the shell are on each page. M20 changes them.

- **User Menu:** `Account`, `Notifications`, and `Log out`. M48 adds `Admin` for the owner. The menu has no own route.
- **Sidebar:** Open each main page and each conversation, hide the Sidebar, connect Apps, and open the `+` menu. Tickets: [#31], [#32], [#33], and [#34].
- **Development only:** `/dev/gallery` on mobile.

## Differences from the Gap briefs

These points of a brief do not agree with the application, a ticket, or a decision. This document does not change Figma.

| Brief | The brief says | Correct at `462677d` |
|---|---|---|
| 04, 05, 07, 08 | OD-10.2, OD-10.3, OD-10.5, and OD-10.7 are open. | The owner closed them on 26 December 2026. |
| 05 | Triggers show as normal rows and have no section. | A `Triggers` section shows below the agenda. [#57] changes its content. |
| 05 | The empty state is only for a User without Routines. | A Bot filter without a Routine shows the same text. The week strip and the filter disappear, so the User must change the address. |
| 05 | `create_routine` saves immediately. | Correct at this commit. PR #97 changed it. |
| 06 | The User cannot sign in to a Coding Agent. | Correct, but the page has a `Sign in` button. It only checks the sign-in again. |
| 06 | Name and color are in M39. | The [route table](../architecture/routes.md) and the [M40 plan](../roadmap/phase-3-cli.md#m40-coding-agents-for-each-computer) have them in M40. |
| 07 | An unknown Group or Channel shows `Retry`. | The button says `Try again`. The effect is the same: it can never succeed. |
| 12 | The code shows `Try again` for each part. | The Memory parts and a failed Bot list have no `Try again`. |
| 12 | The Profile screen has no Routines row. | The code has a `Routines` row that opens the agenda. |
| 12 | `DELETE /api/bots/:bot` ignores errors and leaves data. | Correct at this commit. PR #96 changes it. |
| 14 | A failed session check without a network is a question. | [#36] gives the answer: an offline text from the shared components. |
| 15 | A listed page returns 200 before the client checks access. | Correct for registered pages. The code does not register the Admin pages, so they return 404 today. |
| 18 | No milestone owns the Desktop sender. | [#75] in M23 owns it. |
| 18 | The meaning of the Usage Ring and the warning at 80% of the daily Runs are open. | [#72] keeps Runs today in the Usage Ring. [#74] keeps the warning. |

The check found no other difference in the 21 briefs.

### Differences from the route table

| Route table | Code at `462677d` |
|---|---|
| `/` is the Welcome screen. | `/` opens the default chat, or sign-in for a guest. Welcome is part of `/sign-in` and `/sign-up` on mobile. |
| `/desk?item=<id>` opens `/desk`. | Desk finds the item and marks it for 4 seconds. Only Android sends this address. |
| No row | The code also reads `week`, `day`, `routine`, and `rbot` on `/routines`, `redirect` on `/sign-in`, and three Memory views. |

## Checks on the running application

A test read the pages below on one Linux box, on web with sample data. It blocked single requests to make each error.

- HTTP status: known pages return 200. `/404`, `/admin`, `/setup`, `/keep-account`, and `/reset-password` return 404. `/500` returns 500. An unknown API route returns JSON with 404.
- A guest keeps the query and loses the hash. A wrong password keeps the page.
- An unknown Bot shows the 404 page. An unknown Group or Channel shows a load error.
- Planned Settings and Bot Panel parameters show the start page of their overlay.
- Load errors: Desk, Routines, Tasks, chat, a Group, and a Channel show `Try again`. Tasks and Routines show it offline too.
- Silent errors: Approve on Desk, Run now, and a Group message. The Group message is lost.
- False states: a failed Activity Log looks empty, and a failed Bot list loads without an end.

The test did not confirm these points. They come only from the code:

- Errors of the Profile, Long-term Memory, Changes, and a Thread.
- The 404 page of a Group or a Channel without a network.
- The mark on a Desk item, and the hidden Email section.
- All lines about Desktop and mobile.

## New questions for the owner

The owner agreed with the recommended answers 1 to 4 on 27 December 2026 ([decisions](../roadmap/phase-3-ui.md#decisions-of-27-december-2026)). Tickets: 1 is [#121], 2 is [#120], 3 is [#78], and 4 is [#66]. The owner answered question 5 differently: the number of Bots has no limit, so copies need no rule.

When the inventory was made, these questions had no decision and no ticket. Open `OD` decisions and the open questions of later milestones are not here.

| # | Question | Recommended answer |
|---|---|---|
| 1 | A Bot publishes a Report behind a public link. Its tool says that the User can revoke the link, but no screen does it. Which milestone adds it? | M21. Add `Turn off link` to the Report card. The API exists. |
| 2 | Do `create_trigger` and `pause_trigger` always ask the User? *Act freely* permits `create_trigger` without a question. `pause_trigger` also resumes a Trigger, and it never asks. | Yes. Use the rule for Routines after PR #97: a pause asks only in a background Run. |
| 3 | An App Trigger needs a webhook address in Composio and a signing Secret in the Vault. No screen shows the address. Where does it show? | M23, on the App page of [#78]. The API exists. |
| 4 | `Pause all Runs` is only in the Desktop tray. Do web and mobile need it? | Yes, on the Computers page. Done in [#66]. |
| 5 | Do copies of shared and ready-made Bots count in the limit of 20 Bots? | Yes. `Add` shows the limit and a link to `Your Bots`. (Not accepted: there is no limit.) |

[#31]: https://github.com/AdamAbd/duckbot/issues/31
[#32]: https://github.com/AdamAbd/duckbot/issues/32
[#33]: https://github.com/AdamAbd/duckbot/issues/33
[#34]: https://github.com/AdamAbd/duckbot/issues/34
[#35]: https://github.com/AdamAbd/duckbot/issues/35
[#36]: https://github.com/AdamAbd/duckbot/issues/36
[#37]: https://github.com/AdamAbd/duckbot/issues/37
[#42]: https://github.com/AdamAbd/duckbot/issues/42
[#43]: https://github.com/AdamAbd/duckbot/issues/43
[#44]: https://github.com/AdamAbd/duckbot/issues/44
[#46]: https://github.com/AdamAbd/duckbot/issues/46
[#47]: https://github.com/AdamAbd/duckbot/issues/47
[#48]: https://github.com/AdamAbd/duckbot/issues/48
[#49]: https://github.com/AdamAbd/duckbot/issues/49
[#50]: https://github.com/AdamAbd/duckbot/issues/50
[#51]: https://github.com/AdamAbd/duckbot/issues/51
[#52]: https://github.com/AdamAbd/duckbot/issues/52
[#53]: https://github.com/AdamAbd/duckbot/issues/53
[#54]: https://github.com/AdamAbd/duckbot/issues/54
[#55]: https://github.com/AdamAbd/duckbot/issues/55
[#56]: https://github.com/AdamAbd/duckbot/issues/56
[#57]: https://github.com/AdamAbd/duckbot/issues/57
[#58]: https://github.com/AdamAbd/duckbot/issues/58
[#59]: https://github.com/AdamAbd/duckbot/issues/59
[#60]: https://github.com/AdamAbd/duckbot/issues/60
[#61]: https://github.com/AdamAbd/duckbot/issues/61
[#62]: https://github.com/AdamAbd/duckbot/issues/62
[#63]: https://github.com/AdamAbd/duckbot/issues/63
[#64]: https://github.com/AdamAbd/duckbot/issues/64
[#65]: https://github.com/AdamAbd/duckbot/issues/65
[#66]: https://github.com/AdamAbd/duckbot/issues/66
[#67]: https://github.com/AdamAbd/duckbot/issues/67
[#68]: https://github.com/AdamAbd/duckbot/issues/68
[#69]: https://github.com/AdamAbd/duckbot/issues/69
[#70]: https://github.com/AdamAbd/duckbot/issues/70
[#71]: https://github.com/AdamAbd/duckbot/issues/71
[#72]: https://github.com/AdamAbd/duckbot/issues/72
[#74]: https://github.com/AdamAbd/duckbot/issues/74
[#75]: https://github.com/AdamAbd/duckbot/issues/75
[#76]: https://github.com/AdamAbd/duckbot/issues/76
[#77]: https://github.com/AdamAbd/duckbot/issues/77
[#78]: https://github.com/AdamAbd/duckbot/issues/78
[#80]: https://github.com/AdamAbd/duckbot/issues/80
[#81]: https://github.com/AdamAbd/duckbot/issues/81
[#82]: https://github.com/AdamAbd/duckbot/issues/82
[#83]: https://github.com/AdamAbd/duckbot/issues/83
[#84]: https://github.com/AdamAbd/duckbot/issues/84
[#85]: https://github.com/AdamAbd/duckbot/issues/85
[#86]: https://github.com/AdamAbd/duckbot/issues/86
[#87]: https://github.com/AdamAbd/duckbot/issues/87
[#120]: https://github.com/AdamAbd/duckbot/issues/120
[#121]: https://github.com/AdamAbd/duckbot/issues/121
