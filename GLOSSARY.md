# Duck Bot Glossary

Duck Bot is an always-on AI platform. Each User owns one or more Bots that work proactively on web, desktop, and mobile.

All documentation in this repository follows **ASD-STE100 (Simplified Technical English)**. Use the exact **Technical Names** defined below. Never use the terms listed under *Do not use*.

## User

**User**
One person with one Duck Bot login. Logins are never shared. All Bots, BYOK Keys, and Coding Agent logins belong to that person.
*Do not use*: Member, Workspace, Team

## Bot and Brain

**Bot**
An always-on AI worker owned by a User. Each Bot has its own identity, Memory, Skills, Routines, and Policy.
*Do not use*: Agent (standalone), assistant

**Chief of Staff**
The first and default Bot for each User. The Chief of Staff manages work proactively for the User.
*Do not use*: main bot, default agent

**Shared Bot**
A fixed version of a Bot that the User shares with a link. It contains the name, picture, instructions, requested Apps, Skill sources, and Routines. See [Shared Bots](docs/roadmap/phase-3-expansion.md#m28-shared-bots).
*Do not use*: Template, public Bot, marketplace Bot

**Ready-made Bot**
A Bot that the service owner tests and publishes in Admin. Each version contains a Shared Bot snapshot and a catalog card.

**Bot Copy**
A Bot that a User adds from a Shared Bot. The copy belongs to that User and uses the BYOK Keys of that User. Apps, custom MCP servers, copied Skills, and Routines start off.
*Do not use*: Clone, install, fork

**Brain**
The reasoning component for one Bot turn. Direct chat can use a Coding Agent or BYOK Model. Scheduled Runs and background work use BYOK Models.
*Do not use*: Engine, LLM

**Model**
A language model from an AI vendor that Duck Bot accesses with a BYOK Key owned by the User.
*Do not use*: LLM

**Model Slots**
Three named Model assignments with global defaults and per-Bot overrides. **Main Model** handles primary turns, **Background Model** handles titles, summaries, Heartbeats, and Dreaming, and **Backup Model** handles failover. A Coding Agent in the Main Model slot has its computer in the same slot.
*Do not use*: Primary model, Background tasks

**Custom provider**
An OpenAI-compatible server that the User adds with a name, an address, and a BYOK Key. Each one has its own ID and is separate from each Model vendor. In the UI, `Providers` lists the Model vendors and the custom providers.
*Do not use*: Custom vendor, custom endpoint

**Favorite**
A Model that the User marked with a star in the Model picker. The account saves the Favorites, and each Surface shows them first.
*Do not use*: Pinned model, bookmark

**Advanced Models**
Optional Models for one type of work: `Decision`, `Image`, `Speech`, `Transcription`, and `Realtime`. Settings → Models has the global choice in its foldable `Advanced` part. Each Bot can have its own choice in Bot Panel → `Models`. `Default` uses the global choice. This is not Advanced Mode. The **Realtime Model** speaks and listens during a Live Call. The **Decision Model** selects the Bots that reply in a Group in `Auto` mode. Its slot is hidden until its test passes. The **Transcription Model** writes a spoken message in the Composer. The **Speech Model** reads a Bot reply aloud with an AI voice. The **Image Model** makes and edits pictures ([M37](docs/roadmap/phase-3-models.md)).
*Do not use*: Specialist models, extra models

**Effort**
The reasoning depth selected for a Model slot or Coding Agent (`Low`, `Medium`, `High`, `Extra`, or `Max`). The Model catalog stores the levels that each Model supports and the vendor value of each level.
*Do not use*: Thinking level, reasoning budget

**Speed**
The speed selected for a Model Slot or for Codex: `Standard` or `Fast`. Fast can cost more. Only some Models have it.
*Do not use*: Priority, service tier, turbo

**Model catalog**
The list of what each Model supports, for example its type and its Effort levels. `packages/domain` has a snapshot of it for offline use. A remote file adds new Models without a deploy. It is not the Catalog of Apps and Skills.

**Bot folder**

The private directory for one Bot on a Computer. A Bot can use this directory without a project.

**Working folder**

The project directory where a Bot starts its work on one Desktop or Computer. The User selects it from the list `Folders` in Bot Panel → `Computers`. A Coding Agent on a different Desktop has its own folder there. The list shows each folder that the Bot can use. Desktop checks access before each Run.

**Coding Agent**
An official vendor coding tool: Claude Code, Codex, or Antigravity (`agy`). A Bot invokes the unmodified binary as a tool on a Desktop or Computer. Each Coding Agent on each Desktop or Computer is a separate choice. OpenCode is a proposal in [M36](docs/roadmap/phase-3-models.md).
*Do not use*: Engine, agent (standalone)

**BYOK Key**
An API key owned by the User for a third-party service (Model vendor, vendor of an App, Composio, Instabox, or Infisical).
*Do not use*: API token, credential

## Interaction and Shell

**Surface**
A place where the User interacts with a Bot: web, desktop, mobile, messaging app, or email.
*Do not use*: Channel (for this concept), touchpoint, inbox

**Sidebar**
The one 300 px column at the left on web and Desktop. At the top are `Chat`, `Desk`, `Tasks`, and `Routines`, then the search field and `+`. The lists `Pinned` and `Recent` are in the middle. At the bottom are `Connect apps`, the User Menu, the Usage Ring, and Settings. Only the active main item shows its name. Desk shows the number of items that need the User. Rows show a numeric unread badge and a plain-words status line, never status dots. The User can hide the Sidebar. Mobile has the Tab Bar in place of the Sidebar.
*Do not use*: Rail, Contacts Panel, nav bar, left strip, contact list

**Tab Bar**
The raised bar at the bottom of the mobile app with `Desk`, `Chats`, `Tasks`, and `Routines`. Only the active tab shows its name. Conversations and Approvals show Back and no Tab Bar.
*Do not use*: Bottom nav, dock

**Recent**
The part of the Sidebar, and of the mobile page Chats, with all Bots, Groups, and Channels that are not under `Pinned`.
*Do not use*: History, all chats

**User Menu**
The small menu opened from the User avatar and name at the bottom of the Sidebar. It shows the User name, email, `Account`, `Notifications`, and `Log out`. Only the service owner also sees `Admin` on web and Desktop. On mobile, the avatar opens the Settings list.
*Do not use*: Profile menu, Account popover

**Top Bar**
The bar at the top of each page. In a conversation, it shows the Bot Identity and the actions. On other pages, it shows a centered title and the actions of the page. A page with more than one view shows the view switch at the left.
*Do not use*: Quiet-pill Top Bar, chat header bar

**Bot Identity**
The raised pill in the Top Bar of a conversation. It shows the avatar, the name, and the active Model of the Bot. It opens the Bot Panel. It does not change the Model. If the Backup Model answers, the pill shows that Model and `Backup`. A Group shows its number of Bots, and a Channel shows `#` and its name. These two pills do not open a panel. On mobile, the pill is beside Back.
*Do not use*: Model selector pill, chat title

**Work Panel**
The 400 px right-side panel that shows the current work and the activity of one Bot, with Stop. The `Work` button in the Top Bar opens it. A Group does not have this button. It is separate from the Bot Panel. On mobile, it is a drawer from the bottom. The Computer screen comes with M15.
*Do not use*: Activity drawer, computer panel

**Brand Panel**
The brand-blue (`#0B4EB6`) panel with the yellow `duckvatar` shown beside sign-up and sign-in forms on desktop.
*Do not use*: Hero panel, auth banner

**Composer**
The single-line quiet pill input bar (`Rich Chat Composer`). Use `+` to attach files and `/` to invoke Skills. Use `@` to name an attached file, or to mention Bots or Apps. While the Bot works, a round Stop icon button replaces Send, and a new message steers the current turn. While a message waits for its files, a stop button with a progress ring replaces Send.
*Do not use*: Input box, prompt box

**Attachment Tile**
The small tile that shows one file in the Composer or above a sent message. It shows the file preview and the state of the file: ready, uploading, failed, waiting, loading, or not available.
*Do not use*: File chip, attachment card

**File Name**
The inline label that shows the name of an attached file inside message text. The User adds it with `@` or drags an Attachment Tile into the text.
*Do not use*: File tag, file mention pill

**Suggestion Chips**
Up to three small action buttons shown outside a card to guide the next step.
*Do not use*: Quick replies, prompt pills

**Settings Modal**
The global settings dialog with eleven tabs in two groups: `You` (`Account`, `General`, `Notifications`, `Usage`) and `Bots` (`Bots`, `Models`, `Apps`, `Skills`, `Email`, `Vault`, `Computers`). `Account` holds the name, picture, sign-in methods, devices, Agents with access, data download, and account deletion. `General` holds Theme, Send with, Advanced Mode, Time zone, and Open at login (Desktop app only). `Notifications` holds what to hear about, the devices, and quiet hours. `Search settings` finds a setting by name on all tabs. `Bots` opens the Catalog of ready-made Bots. `Your Bots` shows the Bots and copies of the User. `Email` holds the email service, the Bot addresses, and the allowed senders (planned for M47). A tab shows only when its page exists. The current code has the two groups, without `Email` and `Send with`.
*Do not use*: Preferences dialog, global drawer

**Live Call**
A voice conversation with one Bot in its chat. A spoken `yes` is never an Approval. Web, Desktop and Android support calls with OpenAI. See [M44](docs/roadmap/phase-3-models.md).
*Do not use*: Voice mode, voice chat

**Bot Tint**
The color of the bubbles of one Bot in Groups and Channels. Duck Bot selects it from eight tints when the User makes the Bot, and saves it. Direct chat has no tint.
*Do not use*: Bot color, theme color

**Computer Color**
The color of the dot beside the name of one Desktop or Computer. Duck Bot selects it from eight colors when the User adds the computer, and saves it. It never replaces the name.
*Do not use*: Desktop color, computer tint

**Bot Panel**
The 400 px right-side panel for one Bot with `Profile`, `Policy`, and `Memory` tabs plus drill-ins (`Models`, `Apps`, `Skills`, `Computers`, `Runs`, `Activity log`). `Delete Bot` is the last row of `Profile`. On a phone, it is a drawer.
*Do not use*: Bot drawer, Customize popover, Context Drawer

**Group**
A synchronous conversation between one User and multiple Bots, controlled by one of four **Responder Modes** (`Lead`, `Auto`, `All`, or `Mention`) and a **Round Limit**.
*Do not use*: Group chat, room, party

**Responder Modes**
The four reply-routing modes in a Group: `Lead` (lead Bot picks speakers), `Auto` (a Model routes), `All` (each Bot replies once), and `Mention` (`@Bot` only). In `Auto`, the Decision Model routes. The Background Model routes when no Decision Model is set, or when it is not sure or fails.
*Do not use*: Group modes, routing rules

**Round Limit**
The maximum number of consecutive Bot replies in a Group before the User must respond.
*Do not use*: Hop cap, turn cap

**Channel**
An asynchronous Slack-style topic area where Bots post work results as Threads for the User to follow.
*Do not use*: Room, space, board

**Thread**
One discussion inside a Channel. A Thread contains an opening message and its replies.
*Do not use*: Conversation, topic, post (noun)

**Thread Panel**
The 400 px right-side panel that displays a Channel Thread on desktop. Never opens at the same time as the Bot Panel.
*Do not use*: Thread drawer, side thread

**Reply Summary**
The compact line under an opening message in a Channel showing repliers, reply count, and last reply time.
*Do not use*: Thread preview, reply footer

**Desk**
The single proactive view with **Needs you** and **Done while you were away** sections plus Bot and Type filters. Desk collects pending, answered, and expired Approvals, `request_secret` cards, Missed Runs, Profile Proposals, Usage warnings, Routine results, Channel replies, and Dreaming summaries.
*Do not use*: Inbox, feed, notifications (for Desk), Updates

**Generative UI**
Model-rendered choice cards and forms built with OpenUI (`@openuidev/react-lang`) in Phase 2. Risky Approval cards never use Generative UI.
*Do not use*: Dynamic UI, AI cards

**Report**
A read-only page that a Bot publishes behind a public link. The User can turn off the link on the Report card, which also deletes the page.

**Handoff Card**
One progress row for the work that one Bot gives to another Bot. It shows the Bot, the work, and the time. `Pause` and `Reassign` are in its `…` menu.
*Do not use*: Delegation banner, transfer card

**Simple Mode and Advanced Mode**
Two disclosure levels in the UI. Simple Mode is the default; Advanced Mode shows more detail of the work steps in the `Worked` trace, for all Bots. It does not change what a Bot can do. Policy does that, and its tabs `Simple` and `Custom` do not depend on Advanced Mode. The User turns on Advanced Mode in Settings -> `General`.
*Do not use*: Basic mode, expert mode

**Worked Trace**
The one row on each Bot work turn. While the Bot works, it shows the current step name and elapsed time, never thinking text. When the work ends without a problem, the row goes away. `Show steps` in the More menu opens it again as `Worked for <time>`, with the steps as plain sentences. In Advanced Mode, the folded row stays and adds step input, step output, and thinking text. If a tool fails, the row stays with a deterministic error badge. Failures, Approvals, and questions never fold ([chat.md](./docs/architecture/chat.md#worked-trace)).
*Do not use*: Thinking log, tool trace, work row, streaming status

**Message Actions**
The bar beside a message bubble with React, Reply, Copy, and More. On mobile, press and hold a message to see the same actions ([chat.md](./docs/architecture/chat.md#message-actions)). Groups, Channels, and Threads have no `Retry` and no `Edit`.
*Do not use*: Message toolbar, context menu, footer actions

**Reaction**
One emoji that a User or a Bot adds to a message. It never starts a Turn and never decides an Approval. In Groups, Channels, and Threads, the same emojis stack with a count ([chat.md](./docs/architecture/chat.md#reactions)).
*Do not use*: Emoticon, like, vote

**Quote**
The text above a message that shows which message, words, or file it replies to. Direct chat, Groups, and Threads have it ([chat.md](./docs/architecture/chat.md#reply)).
*Do not use*: Citation, reference, mention

**Usage**
The Settings tab and Sidebar **Usage Ring** split into two parts. `Limits` shows what is left of the 5-hour and weekly limits of each Coding Agent. `Bots` shows the Runs of each day and Bot, and the BYOK tokens of each Model vendor, for a period that the User selects. The code has both tabs.
*Do not use*: Billing, spend meter

## Execution Locations

**Desktop**
The Duck Bot application on the personal machine of the User (for example, `MacBook Pro`). In M38, a server with the command line Bridge is also a Desktop. After Pairing, the Desktop runs local Coding Agents on command from any Surface.
*Do not use*: Host, local agent, connector

**Computer**
A cloud machine owned by the User. Settings lists each Instabox account under `Cloud computers`. Each account has a separate working folder. Bots run terminal commands, Skill scripts, and Coding Agents on a Computer.
*Do not use*: Sandbox (for Computer), box, VM

**Bridge**
The cloud Durable Object relay (`DesktopRelay`) and Rust daemon connect Bots to a paired Desktop through an outbound WebSocket. Tauri embeds the daemon. In [M38](docs/roadmap/phase-3-cli.md), the command line version uses the same Rust crate.
*Do not use*: Localhost proxy, tunnel

**Trusted Device**
A phone or laptop that the User approved one time to see or control one Desktop. Planned for [M16](docs/roadmap/phase-3-computers.md).
*Do not use*: Known device, linked device

**Pairing**
The binding of one Desktop to one User with an Ed25519 key pair so that the platform trusts the Desktop to accept commands. `Remove` ends the Pairing. `Disconnect` ends only a view session.
*Do not use*: Linking, connect

## Capabilities

**App**
A third-party application connected through the MCP server of its vendor or through Composio. A Bot operates an App through APIs instead of a browser.
*Do not use*: Integration, connector, toolkit

**Catalog**
The list of Bots, Apps, or Skills that the User can add. It is the first page of the `Bots`, `Apps`, and `Skills` tabs in the Settings Modal. The Catalog stays open when the User has no Composio Key.
*Do not use*: Store, marketplace, directory

**App Account**
One account of an App, with its own name, vendor identity, and status. It connects through Composio or an MCP server. Its sign-in can be open or expired. The vendor identity is who signed in, for example an email address. Phase 3 lets the User connect more than one App Account to an App.
*Do not use*: Profile, identity, connected account

**Skill**
An instruction package with optional supporting files. The User can install it from the Catalog, GitHub, `skills.sh`, or a private upload. A Bot can write the files for a private upload. Only the User can install the Skill. Shared Bots exclude uploaded Skills. The User invokes a Skill with `/`.
*Do not use*: Plugin, command, prompt template

**Stopped Skill**
A Skill that the owner of the service stopped for all Users because it is dangerous. No Bot can load it. The files stay until the User removes it. Planned for [M48](docs/roadmap/phase-3-admin.md).
*Do not use*: Banned Skill, revoked Skill, deleted Skill

**Task**
A work unit with a status (`todo`, `in_progress`, `blocked`, `done`), one assigned Bot, an origin (User, Routine, or another Bot), and optional dependencies.
*Do not use*: Todo, ticket, job, open item

**Kanban**
The Phase 2 board view (`/tasks?view=board`) over all Tasks owned by the User, extending the Phase 1 Task list (`/tasks`).
*Do not use*: Task board (standalone), sprint board

**Lease**
A time-limited lock on a Task. A Bot, or an external Coding Agent through the MCP Control Plane, gets a Lease when it claims a Task. Only one holder can work on a Task at a time. A Lease lasts 1 to 240 minutes (30 by default). When a Lease expires, the Task goes back to `todo`.
*Do not use*: Claim lock, reservation

**MCP Control Plane**
The Phase 2 authenticated Worker MCP server at `/mcp` (OAuth 2.1). External Coding Agents can query and claim Tasks, post to Channels, and message Bots. It never resolves Approvals, reads Vault Secrets, changes Policy, or deletes Bots or Memory. The User allows each agent on the consent screen and can remove it in Settings → Account → `Agents with access`.
*Do not use*: External API, control server

## Memory

**Memory**
All information that a Bot remembers about the User. Memory consists of Profile, Activity Log, and Long-term Memory.
*Do not use*: Context (for Memory), knowledge, Working, Episodic, Semantic, Procedural (as Memory type names)

**Profile**
Stable preferences and facts about the User that the Bot always loads.
*Do not use*: Persona, user settings

**Profile Proposal**
A proposed edit to Profile generated by Dreaming. It waits in Desk for User confirmation. It is not an Approval, because it authorizes no Bot action.
*Do not use*: Profile suggestion, auto-edit

**Activity Log**
A chronological record of what a Bot did and observed during one day.
*Do not use*: Daily notes, history (for Activity Log), transcript

**Long-term Memory**
Durable facts and insights that a Bot recalls when they are relevant.
*Do not use*: MEMORY.md, knowledge base

**Dreaming**
A daily review by a Bot of its Activity Log. Dreaming adds, updates, or deletes entries in Long-term Memory.
*Do not use*: Consolidation, reflection, summarization

**Memory Changelog**
The complete record of every change to Long-term Memory. The User can inspect and revert each entry.
*Do not use*: Memory history, revisions

## Proactivity

**Routine**
A scheduled work item owned by a Bot. A Routine runs according to the local clock of the User and is created, edited, or paused in chat. The User approves each Routine change. A pause needs an Approval only in a background Run.
*Do not use*: Cron, scheduled task, job

**Watch-before-wake**
An optional lightweight deterministic check (such as a URL or App state hash) that a Routine runs before waking the Model.
*Do not use*: Pre-check, hash gate

**Trigger**
An external signal (such as an App update or inbound email) that wakes a Bot to act. A Trigger of an App belongs to one App Account. The User approves each new or resumed Trigger. A pause needs an Approval only in a background Run.
*Do not use*: Event (for Trigger), hook, webhook

**Heartbeat**
A periodic review by a Bot of the current state of the User every 4 hours. During a Heartbeat, the Bot decides whether action is necessary.
*Do not use*: Check-in, polling, watch

**Run**
One instance of a Routine, Trigger, or Heartbeat.
*Do not use*: Execution (for a Run), job, invocation

**Run Limit**
A per-Bot cap on daily Runs (default 50) and per-Run Coding Agent duration (default 30 minutes), measured in counts and time, never money.
*Do not use*: Budget cap, spend limit

**Missed Run**
A Routine Run that did not start because neither a Desktop nor a Computer was available when local or cloud execution was required.
*Do not use*: Failed run, skipped run

**Catch-up**
A per-Routine setting that controls what happens to a Missed Run. The system either runs the Routine once when an executor returns, or skips it.
*Do not use*: Retry, backfill

**Activity Milestone Timeline**
A chronological list of notable outcomes produced by a Routine or Task, suppressing noisy intermediate steps.
*Do not use*: Event log, run history

## Permissions

**Action Class**
The risk category of a Bot action: `read`, `write`, `send`, `spend`, `destructive`, or `execute`. The User sees `destructive` as `Delete` and `execute` as `Run code`.
*Do not use*: Scope, permission level

**Policy**
An `Allow`, `Ask`, or `Deny` level for each Action Class on one Bot. Policy offers three presets: *Ask for changes* (default), *Act freely*, and *Ask everything*. In Bot Panel, the tab `Simple` has the presets, and the tab `Custom` has one level for each Action Class.
*Do not use*: Rule, Rules

**Auto-Review**
An optional Background Model check available under the *Act freely* Policy preset before a Bot executes risky tool calls.
*Do not use*: AI guardrail, auto-approval

**Policy Gate**
The server-side check inside `BotAgent` DO that verifies vendor KV flags, auth mode, Policy, and daily Run budgets before any action or scheduled Run starts.
*Do not use*: Guardrail check, auth gate

**Approval**
A request from a Bot to the User to authorize one specific action whose Policy is `Ask`, or that always needs the User (for example, a Routine change). The question `Which account?` uses the same record, and its answer selects an App Account but authorizes no action. Rendered deterministically from server `ApprovalStore`.
*Do not use*: Confirmation, prompt, permission request

**Vault**
The storage system for Secrets owned by the User. Vault supports a built-in encrypted backend and Infisical (including Agent Vault proxy). A Bot never sees Secret values.
*Do not use*: Keychain, secrets manager, credentials store

**Agent Vault**
The hosted Infisical HTTP/MCP forward proxy that injects Secrets at the network boundary using short-lived, revocable session tokens.
*Do not use*: Secret proxy, vault gateway

**Org Secrets**
Instabox machine-level Secrets injected by placeholder proxy as a complementary layer on a Computer.
*Do not use*: Machine env, box secrets

**Secret**
A confidential value (key, token, or password) injected into an action at runtime without entering Bot chat prompts.
*Do not use*: Credential, env var

**Request Secret Card**
A host-plus-header bound masked card (`request_secret`) that lets the User save a missing Secret directly into Vault without sending it through chat. The card shows the host that receives the Secret. `Not now` cancels the request.
*Do not use*: Password prompt, key form
