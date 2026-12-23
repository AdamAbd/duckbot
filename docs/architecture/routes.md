# Canonical Routes

Duck Bot uses one canonical route map across web, Desktop (Tauri), and mobile (Expo). Mobile uses the exact same routes as desktop. Parameter syntax always uses `<name>`.

## Error pages

Web and Desktop share the [404 and 500 screens](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2238-235796).
An unknown page keeps its address and shows `404`. Select `Go home` to open the default chat or sign in.
A server failure shows `500`. Select `Try again` to reload the page.
The web Worker returns HTML for page errors. Unknown API routes return JSON.
Use `/404` and `/500` to check the pages.

## Top-Level Routes

| Route | Surface / View | Phase |
|---|---|---|
| `/` | Welcome entry screen (mobile auth) | 2 (M4) |
| `/desktop/signed-in` | The browser opens Desktop after social sign-in. The User can select `Open Duck Bot` to retry. | 1 (M1) |
| `/sign-up` | Sign up with Google, GitHub, or email | 1 (M1) |
| `/sign-in` | Sign in with Google, GitHub, or email | 1 (M1) |
| `/chat` | Chat list view (mobile) | 2 (M4) |
| `/chat/<bot>` | 1:1 conversation with one Bot (for example, `/chat/chief-of-staff`) | 1 (M1) |
| `/desk` | Proactive Desk (`Needs you` and `Done while you were away`) | 1 (M2) |
| `/desk?bot=<bot>` | Desk filtered by one Bot | 1 (M2) |
| `/desk?type=<type>` | Desk filtered by canonical item type (see Desk Type Filters below) | 1 (M2) |
| `/tasks` | Task List view | 1 (M2) |
| `/tasks?view=board` | Task Kanban board view | 2 (M7) |
| `/tasks?view=board&bot=<bot>&status=<status>&label=<label>` | Kanban filtered by Bot, status, and label (each filter is optional; the List view uses the same filters) | 2 (M7) |
| `/tasks?task=<id>` | Tasks with the 400 px Task detail panel open (works with `view=board` and the filters) | 2 (M7) |
| `/oauth/consent` | Consent screen for an external Coding Agent (MCP Control Plane, OAuth 2.1). Better Auth adds a signed query | 2 (M7) |
| `/routines` | Read-only week-strip Routine agenda and Triggers section | 1 (M2) |
| `/routines?bot=<bot>` | Routine agenda filtered by one Bot | 1 (M2) |
| `/groups/<id>` | Synchronous Group conversation with multiple Bots | 2 (M6) |
| `/channels/<slug>` | Asynchronous Channel view. The path uses the Channel slug (the name without `#`) | 2 (M6) |
| `/channels/<slug>?thread=<id>` | Channel with 400 px Thread Panel open (full-screen on mobile) | 2 (M6) |

### Desk Type Filters

`/desk?type=<type>` accepts these lower-case kebab-case values:

| Value | Desk Section | Item Kind | Phase |
|---|---|---|---|
| `approval` | Needs you (pending); Done while you were away (expired) | Pending and expired Approvals | 1 (M2) |
| `secret-request` | Needs you | `request_secret` cards | 1 (M2) |
| `missed-run` | Needs you | Missed Runs | 1 (M3) |
| `profile-proposal` | Needs you | Profile Proposals | 1 (M2) |
| `usage-warning` | Needs you | Usage threshold warning (percent of a limit, with `checked hh:mm`, never money) | 1 (M2) |
| `routine` | Done while you were away | Routine results | 1 (M2) |
| `channel-reply` | Done while you were away | Channel replies | 2 (M6) |
| `dreaming` | Done while you were away | Dreaming summaries | 1 (M2) |

Trigger and Heartbeat results and Policy Gate skip notices use the `routine` type. Dreaming summaries use `dreaming`, never `routine`.

## Overlays and Panels

Overlays and right-side panels attach as query parameters on the current route so navigation preserves context.

### Global Settings Modal

Open the Settings Modal on any route using `?settings=<tab>` (full-screen on mobile; `?settings` opens the mobile settings list):

- `?settings` — Mobile settings index list
- `?settings=account` — Account (name, email, timezone, `Notifications` section, log out, delete; no Theme row in Phase 1, Theme ships in M8)
- `?settings=account#notifications` — Account opened at the `Notifications` section
- `?settings=notifications` — Mobile only: the `Notifications` screen from the settings list
- `?settings=models` — Global Model Slots (`Main Model`, `Background Model`, `Backup Model`), Effort, vendors, and Coding Agent settings
- `?settings=models&provider=<id>` — Vendor drill-in (per-model switches and BYOK Key)
- `?settings=models&add=provider` — Add a new Model vendor and save its BYOK Key
- `?settings=apps` — Connected Apps, catalog search, and custom MCP
- `?settings=apps&q=<query>` — Filtered App catalog search results
- `?settings=apps&add=mcp` — Add a custom HTTPS MCP server, with a Vault Secret if it needs one. OAuth sign-in is planned for [M34](../roadmap/phase-3-apps.md)
- `?settings=apps&mcp=<id>` — One custom MCP server: status and per-tool Action Class review
- `?settings=skills` — Installed and suggested Skills
- `?settings=skills&add=skill` — Add Skill from GitHub or catalog
- `?settings=skills&add=skill&review=<skill>` — Skill source and Action Class review before install
- `?settings=vault` — Built-in Vault Secrets and Infisical connection
- `?settings=computers` — Two groups: `Desktops` (paired local machines) and `Computers` (cloud Instabox)
- `?settings=computers&pair=desktop` — Desktop Pairing code entry dialog
- `?settings=usage` — Two sections: `Bots` (Duck Bot BYOK data) and `Coding agents on <Desktop name>` (official vendor snapshots)

### New Bot, Group, or Channel

The `+` button at the bottom of the Contacts Panel opens a dialog on any route (Phase 2, M5/M6):

- `?new=bot` — New Bot: name, description, and duck. A new Bot starts read-only
- `?new=group` — New Group: name and two or more Bots
- `?new=channel` — New Channel: name, description, and one or more Bots

### User Menu

Clicking the User avatar at the bottom of the Rail opens the **User Menu** popover on any route:

- Header — User name and email
- `Account` — Opens `?settings=account` (uses `Account` because [GLOSSARY.md](../../GLOSSARY.md#memory) reserves `Profile` for Memory)
- `Notifications` — Opens `?settings=account#notifications`
- `Log out` — Ends the session and shows `/sign-in`

### Bot Panel

Open Brain and select a Coding Agent under Main model for direct chat.
Use Computer to select a paired Desktop or Instabox.
[ADR 0012](../adr/0012-interactive-agent-brain.md) defines failover and Approval requirements.

The 400 px Bot Panel opens over the chat on web and Desktop. Only the chat blurs. The Sidebar stays clear. Mobile uses the full screen.
Use `?panel=<tab>` on `/chat/<bot>` to open the panel.

- `/chat/<bot>?panel=profile` — Bot identity, description, and summary links
- `/chat/<bot>?panel=policy` — Policy (`Simple` presets, `Runs` link for Heartbeat and limits, Pause this Bot)
- `/chat/<bot>?panel=policy&mode=advanced` — Policy `Advanced` mode (per-Action-Class controls)
- `/chat/<bot>?panel=memory` — Profile, Long-term Memory, Memory Changelog, Dreaming, and JSON/Markdown export

Bot Panel drill-ins add `&view=<name>` (or `&export=memory` for export; full-screen or dialog on mobile):

- `/chat/<bot>?panel=profile&view=brain` — Per-Bot Model Slots (`Main Model`, `Background Model`, `Backup Model`) and Effort overrides
- `/chat/<bot>?panel=profile&view=apps` — Per-Bot App toggles
- `/chat/<bot>?panel=profile&view=skills` — Per-Bot Skill toggles
- `/chat/<bot>?panel=profile&view=computer` — Execution target (`Desktop` or `Computer`) and read-only allowed working folder picker
- `/chat/<bot>?panel=policy&view=runs` — Heartbeat (switch and quiet hours) and Run limits (Runs per day, Coding Agent time limit)
- `/chat/<bot>?panel=memory&view=activity` — Activity Log for one day, with search across archived days
- `/chat/<bot>?panel=memory&export=memory` — Export Memory dialog (Markdown or JSON)

## Desktop-Only Screens

Folder allowlist configuration has no web route. The User configures allowed local directories strictly inside the Desktop app ([bridge.md](./bridge.md)).
