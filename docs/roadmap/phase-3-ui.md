# Phase 3 proposal · Solid Layers

[Development Plan board 10](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2297-274456) · [Solid Layers samples](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2355-315478) · [Solid Layers components](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2364-452810) · Updated 22 December 2026

This plan gives every Surface one solid visual style with raised controls. It covers M19 to M24.
It extends [deployment](phase-3.md) and [View and control](phase-3-computers.md).
The Figma library uses the new style. The application code does not use it yet.

## Decisions

The owner approved these items on 22 December 2026.

| Item | Decision |
|---|---|
| Style | Use [Solid Layers](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2355-315478): a neutral canvas with one solid work panel. Do not use blur. |
| Controls | Use [raised, tactile controls](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2354-311873) on every screen. Depth shows what the User can press. |
| Bot Tint | Tint Bot bubbles in Groups and Channels only. Keep Bot bubbles grey in direct chat. |
| Sidebar | Use the [B1.2 layout](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2307-336601) at 300 px. Put Chat, Desk, Tasks and Routines above Search. |
| Sidebar status | Show a neutral count badge on Desk. Show `Needs your Approval` in orange. |
| Chat header | Use one [raised pill](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2356-327503) with the avatar, the Bot name and the Model. On mobile, put it beside Back. |
| Chat position | Start messages directly above the Composer. Put empty space at the top. |
| Bot Panel and Work | Use [two separate 400 px panels](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2359-353522). Bot Panel shows Profile, Policy and Memory. Work shows the Computer screen and activity. |
| Mobile panels | Open Bot Panel and Work as drawers from the bottom. Show the full Computer screen in landscape. |
| Mobile navigation | Use a [raised tab bar](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2356-334154) in this order: Desk, Chats, Tasks, Routines. Label only the active tab. |
| Mobile create menu | Put New Bot, New group, New channel and Connect apps in the [`+` menu](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2357-337668). |
| Component base (OD-10.9) | Use shadcn/ui on Base UI for new web and Desktop components. The migration from Radix UI is complete ([ADR 0014](../adr/0014-shadcn-base-ui.md)). |

**Rejected on 22 December 2026:** Liquid Glass and all blur effects. The [rejected studies](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2356-327490) stay in Figma as a record only.

## Open decisions

| ID | Question | Current state | Decide before |
|---|---|---|---|
| OD-10.4 | Does the owner accept the [Settings pages](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2362-418627)? | Closed. The owner approved all tabs, including `Vault`, on 23 and 24 December 2026. | M23 |
| OD-10.8 | Which labels name the `execute` and `destructive` Action Classes? | Closed on 27 December 2026: `Run code` and `Delete`. | M23 |

## Closed decisions

The owner closed these decisions on 26 December 2026.

| ID | Decision |
|---|---|
| OD-10.1 | The chat and Desk pages are approved. |
| OD-10.2 | The Policy details and the mobile Policy and Memory drawers are approved. |
| OD-10.3 | Routines, Tasks, empty pages, New Task, and filtered results are approved. |
| OD-10.5 | Desk can use 16 px and 18 px titles. |
| OD-10.6 | The mobile tab bar disappears in conversations and on Approvals. These pages show Back. |
| OD-10.7 | Groups do not show the Work icon. On mobile, Work and More share one pill. |
| OD-10.10 | The button and input details are approved with the two changes below. |

### Decision of 2 January 2027

Hide the wave button when the Bot has no Realtime Model.

### Decisions of 27 December 2026

The owner closed the open questions of 21 tickets. The code has only the changes that say `Done`. If a Figma screen is different, use this table until the screen is corrected.

| Subject | Decision | Tickets |
|---|---|---|
| First Model key | The first run asks for the key in chat on each Surface, also on Android. Workers AI uses one card with the account ID and the API token. Done for Workers AI on web and Desktop. | [#37](https://github.com/AdamAbd/duckbot/issues/37), [#53](https://github.com/AdamAbd/duckbot/issues/53) |
| Approval closed without `Deny` | A new message or Stop closes a waiting chat Approval. The result says `Not approved · You sent a new message` or `Not approved · You stopped the work`. Send shows no warning. `You denied` shows only after the User selects `Deny`. | [#46](https://github.com/AdamAbd/duckbot/issues/46) |
| Approval buttons | `Approve` is first and `Deny` is second on each card, also on the docked card. | [#46](https://github.com/AdamAbd/duckbot/issues/46) |
| Approval status | The label is `Needs your Approval` on each screen. | [#46](https://github.com/AdamAbd/duckbot/issues/46), [#61](https://github.com/AdamAbd/duckbot/issues/61) |
| Secret request | The card shows `Not now`, in chat and on Desk. It cancels the request and shows `Not added`. The Bot gets this result. The card also shows the host, for example `Used only with api.github.com`. After `Save`, the Bot also gets the result. A Group and a Channel show the card in the conversation. Done on web and Desktop. | [#47](https://github.com/AdamAbd/duckbot/issues/47), [#128](https://github.com/AdamAbd/duckbot/issues/128) |
| Jump button | The button shows only `New reply`. The docked Approval already asks the User. Done. | [#53](https://github.com/AdamAbd/duckbot/issues/53) |
| Error actions | A Model key error opens its provider. An App with an expired sign-in shows `Reconnect <App>`. All other errors show `Try again`. Done on web and Desktop. | [#53](https://github.com/AdamAbd/duckbot/issues/53) |
| Sources | Not in this phase. No server data supplies them. A later ticket can add them. | [#53](https://github.com/AdamAbd/duckbot/issues/53) |
| Number of Bots | A User can have any number of Bots. Copies of shared and ready-made Bots have no limit. Done on the server. | M28, M46 |
| Bot tint | The palette has eight tints. The server gives a new Bot the tint that the Bots of the User use least, and saves it. A User with more than eight Bots sees a tint two times. The User cannot change the tint in M21. Done. | [#49](https://github.com/AdamAbd/duckbot/issues/49) |
| Handoff Card | One progress row is the new look of the Handoff Card. `Pause` and `Reassign` are in the `…` menu of the row. Done. | [#49](https://github.com/AdamAbd/duckbot/issues/49) |
| Group and Channel menu | A Group has `Rename`, `Who replies`, `Archive`, and `Delete`. A Channel has `Rename`, `Archive`, and `Delete`. `Who replies` opens one dialog with the Responder Modes and the Round Limit. Done. | [#50](https://github.com/AdamAbd/duckbot/issues/50) |
| Channel description | New Channel keeps the optional field, because the Bots read it. Done. | [#50](https://github.com/AdamAbd/duckbot/issues/50) |
| Actions in Groups, Channels, and Threads | `Show steps` is available. `Retry` and `Edit` are not, because other Bots can have replied to the message. | [#52](https://github.com/AdamAbd/duckbot/issues/52) |
| Approvals on Desk | Desk shows each pending Approval, also from an open chat. An answer or a cancellation closes it in both places. Duck Bot sends no push for a chat that is open. | [#55](https://github.com/AdamAbd/duckbot/issues/55) |
| Profile Proposal store | The separate store on the server is correct ([ADR 0002](../adr/0002-agents-sdk-host-tanstack-ai-loop.md)). | [#55](https://github.com/AdamAbd/duckbot/issues/55), [#56](https://github.com/AdamAbd/duckbot/issues/56) |
| Long-term Memory | The User cannot edit an entry directly. The User selects `Forget`, or tells the Bot the correction in chat. Done. | [#56](https://github.com/AdamAbd/duckbot/issues/56) |
| Paused Routines | They show in a section `Paused` below the agenda. The User resumes them in chat. | [#57](https://github.com/AdamAbd/duckbot/issues/57) |
| Bot of a new Task | New Task keeps the Bot field. The default is the Bot of the active filter, or the Chief of Staff. Done on web and Desktop. | [#60](https://github.com/AdamAbd/duckbot/issues/60) |
| Mobile Kanban | The status drawer has all statuses, not only the next one. The Task stays open after a move, as on web. Two buttons change the column without a swipe. Done. | [#63](https://github.com/AdamAbd/duckbot/issues/63) |
| Release of a Task | The Task goes to `To do`. | [#62](https://github.com/AdamAbd/duckbot/issues/62) |
| `Take control` before M15 | The button is hidden. | [#64](https://github.com/AdamAbd/duckbot/issues/64) |
| `Remove` and `Disconnect` | `Remove` deletes a paired computer. `Disconnect` only ends a view session and keeps the device trust. Done for `Remove`. | [#66](https://github.com/AdamAbd/duckbot/issues/66) |
| Email card | M22 includes the card for an incoming email in the chat. | [#67](https://github.com/AdamAbd/duckbot/issues/67) |
| Usage period | The menu has `Today`, `7 days` (default), and `30 days`. Done on web and Desktop. | [#73](https://github.com/AdamAbd/duckbot/issues/73) |
| App catalog | Duck Bot has its own catalog file. The owner updates it with a script that reads the Composio list, and examines it before a release. `Most used` uses the Composio order. The number of Apps comes from the file. | [#77](https://github.com/AdamAbd/duckbot/issues/77) |
| Disconnect Infisical | Duck Bot does not refuse. The dialog names the Secrets that stop. Their values stay in Infisical, and their rows show `Not available`. They work again after the User connects the same project. The User can remove a row without a change in Infisical. Done on web and Desktop. | [#80](https://github.com/AdamAbd/duckbot/issues/80) |
| Action Class labels (OD-10.8) | `execute` is `Run code`, and `destructive` is `Delete`. The description of `Delete` also names a force-push and the cancellation of a subscription. Done on web and Desktop. | [#82](https://github.com/AdamAbd/duckbot/issues/82) |
| Trigger changes | A Bot always asks before it adds or resumes a Trigger, also with *Act freely*. A pause asks only in a background Run. This is the rule for Routines. Done on web and Desktop. | [#120](https://github.com/AdamAbd/duckbot/issues/120) |
| Link of a Report | The Report card has `Turn off link`. Done on web and Desktop. | [#121](https://github.com/AdamAbd/duckbot/issues/121) |
| Webhook address of an App Trigger | It shows on the App page. | [#78](https://github.com/AdamAbd/duckbot/issues/78) |
| `Pause all Runs` | It is on the Computers page of web, Desktop, and mobile, not only in the Desktop tray. Done. | [#66](https://github.com/AdamAbd/duckbot/issues/66) |
| Start of the application | `/` opens the last conversation of the User on this device. If it does not exist, the Chief of Staff opens. | [#122](https://github.com/AdamAbd/duckbot/issues/122) |
| Unused components | Delete the eight shared components that no screen uses, on web and native: Accordion, Aspect Ratio, Context Menu, Hover Card, Menubar, Navigation Menu, Scroll Area, and Slider. | [#91](https://github.com/AdamAbd/duckbot/issues/91) |

### Design reference

- The feature pages `01` to `21` in Figma are the reference for each screen: its content, its fields, and its order.
- The Solid Layers samples are a reference for the style only. If a sample and a feature page are different, use the feature page.
- The Work panel has no screen on a feature page. Use [its sample](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2359-353522) until one exists.
- If a state has no screen, for example loading, error, or offline, build it from the shared components.

### Input contrast and touch areas

These changes are part of OD-10.10.

- Make the line of each input darker, in light and dark. Its contrast with the surface must be at least 3:1.
- The token `input` is this line: `#80807b` in light and `#8a8a85` in dark. It has more contrast than the Figma value.
- The token `input-fill` keeps the Figma value for the fill of a control.
- Keep the visible size of each control. An input is 40 px high, and a dialog button is 44 px high. A Select stays 32 px high, or 28 px in a row.
- The search field in a menu stays 32 px high. The line of a switch that is off is also `input`.
- With forced colors or increased contrast, a solid outline shows the focus. Use the class `focus-line` on a control, or `focus-line-within` on the box around it.
- Make the touch area larger than the control where necessary. The touch area must be at least 48 dp on Android and 44 pt on iOS.

## Changes to Phase 1 and Phase 2 features

The owner approved these designs on 23 and 24 December 2026. The code does not have them yet.
[Phase 1](phase-1.md) and [Phase 2](phase-2.md) keep the original scope. Do not change them for new designs. Add each new change to this table.
The `In the code today` column comes from the code. It names the phase that added each part.

| Area | In the code today | New design | Milestone |
|---|---|---|---|
| Message actions | Phase 1: `Copy` and `Retry` under the last Bot reply, `Edit` and `Copy` under the last User message | A bar beside the bubble, a press-and-hold menu on mobile, reactions, Reply, and `Copy this part` ([chat.md](../architecture/chat.md)) | M21 |
| Worked Trace | M21: goes away after a good result. Phase 1 always kept the folded row | Goes away after a good result. `Show steps` opens it again. Advanced Mode keeps it | M21 |
| Advanced Mode | Phase 1: one switch for each Bot in Bot Panel → `Policy` | One switch in Settings → `General` | M23 |
| Attachments | After Phase 2: upload with file chips, Retry, Remove, and a simple drop overlay. Phase 1 had only the `+`, `@`, and `/` menus | Attachment Tiles, upload progress, a full drop overlay, and names in the text ([chat.md](../architecture/chat.md#attachments)) | M21 |
| Settings Modal | Phase 1: seven tabs in one list, no search | Two groups, a search field, and × on the left on mobile ([harness.md](../architecture/harness.md)) | M23 |
| Your Bots | Phase 2: the User finds Bots only in the sidebar | A page in the tab `Bots`, first in the group `Bots`. It shows the User's Bots and copies ([phase-3-expansion.md](phase-3-expansion.md#m28-shared-bots)) | M28 |
| Ready-made Bots | Not available | The tab `Bots` opens with official Bots in topics. The button `Your 4 Bots` opens `Your Bots`. `Add` makes a copy ([phase-3-ready-made-bots.md](phase-3-ready-made-bots.md)) | M46 |
| App accounts | Phase 1: one account for each App | Up to 5 named accounts, and a choice for each Bot ([phase-3-apps.md](phase-3-apps.md)) | M35 |
| Made pictures | A Bot makes up to 4 pictures in one answer, with `Download`, `Copy`, and `Make again`. A picture has a maximum of 20 MB ([chat.md](../architecture/chat.md#made-pictures)) | The same ([phase-3-models.md](phase-3-models.md#rules-for-the-image-model)) | M37 |
| Composer | Speak to type and the `Read aloud` player on web and Desktop. Mobile has no voice yet | Speak to type, the `Read aloud` player, and a wave button for a live call only with a Realtime Model ([phase-3-models.md](phase-3-models.md)) | M37 and M44 |
| Sign-in | Phase 1: Google, GitHub, or email on one server | `Use your own server`, and `Continue with Apple` on iOS ([phase-3-expansion.md](phase-3-expansion.md)) | M25 and M26 |
| Theme and Time zone | Phase 1: Time zone in `Account`. Phase 2: Theme in `Account` | In `General`, with Theme pictures, `Send with`, and a notice for a different time zone | M23 |
| Usage | Phase 1: percent used, two sections, and one `Warn me at 80%` switch | Percent left, `Limits` and `Bots` tabs, and a warning for each limit ([ADR 0009](../adr/0009-usage-official-interfaces-only.md)) | M23 |
| Apps | Phase 1: a searchable grid | A catalog with details pages | M23: the catalog is done in [#77](https://github.com/AdamAbd/duckbot/issues/77), and the details pages are done in [#78](https://github.com/AdamAbd/duckbot/issues/78). Notion and Linear connect without a Composio Key in [#224](https://github.com/AdamAbd/duckbot/issues/224). The User can enter a client ID in [#229](https://github.com/AdamAbd/duckbot/issues/229). Three Apps connect with a key of the User in [#283](https://github.com/AdamAbd/duckbot/issues/283) ([M34](phase-3-apps.md)) |
| Skills | Phase 1: a list of installed Skills | Topic cards, a ranked list, safety checks, and own Skills ([phase-3-skills.md](phase-3-skills.md)) | M23 for the installed list and the details pages. M45 for the catalog |
| Models | Phase 1: Model Slots and Effort. After Phase 2: a Coding Agent as the Main model ([ADR 0012](../adr/0012-interactive-agent-brain.md)) | Three cards, one picker, and one repair for each provider problem ([harness.md](../architecture/harness.md)). More in [phase-3-models.md](phase-3-models.md) | M23. M36, M37 and M44 for the new functions |
| Computers | Phase 1: folders of a Desktop only in the Desktop app. A removal stops the affected Runs | [phase-3-cli.md](phase-3-cli.md) | M38 to M40 |
| Bot Panel | M23: beside the chat, with a name and instructions that the User can change, and the pages `Models` and `Computers`. Phase 1: one Working folder | `Models` with the same cards as Settings, `Computers` with all allowed `Folders`, the publisher of each Skill, and quiet hours as in Notifications ([harness.md](../architecture/harness.md)) | M23. App accounts are in [M35](phase-3-apps.md), and Advanced Models are in [M37](phase-3-models.md) |
| Routine changes | Phase 1: a Bot can create, change, resume, or delete a Routine without a question, also in a background Run | The User confirms each change, also with *Act freely*. A change from a background Run needs an Approval ([harness.md](../architecture/harness.md)) | M22 |
| Policy tabs | Phase 1: Advanced Mode shows the controls for each Action Class | The tabs `Simple` and `Custom` are always there. Advanced Mode controls only the detail of the work steps | M23 |
| Vault | Phase 1: a list of Secrets and a separate Infisical part | The same rows, search, and `+` as Models and Skills | M23 |
| Delete Bot | Phase 2: the server can delete a Bot, but no screen uses it. Since [#86](https://github.com/AdamAbd/duckbot/issues/86), `Profile` has it | A last row in `Profile` and in `Your Bots`, with one dialog. Permanent, with `Download first` | M23. The row in `Your Bots` needs [M28](phase-3-expansion.md#m28-shared-bots) |
| Activity Log | Phase 1: plain text rows in Bot Panel | One card with an icon, a title, one line of detail, and the time for each event. A day filter and a search ([harness.md](../architecture/harness.md)) | M23 |
| Buttons that wait | Phase 1 and Phase 2: some buttons in Settings show a dimmed spinner. Other buttons are only dimmed | One `Loading` state in Button: a spinner and a short label, not dimmed ([rule](#button-states)) | M20 |
| Account | Phase 1: all parts on one page. Phase 2: `Agents with access` in Apps | [phase-3-account.md](phase-3-account.md). The short list, `Ways to sign in`, and `Agents with access` (#217), `Change password` with `Confirm it's you` (#221), and the password reset by email (#218) are in the code | M41 and M42 |
| Email | Phase 2: Bot addresses and allowed senders in `Account` | A tab `Email`. The User connects Cloudflare or Resend. Duck Bot gives no addresses ([phase-3-email.md](phase-3-email.md), [ADR 0016](../adr/0016-email-for-bots-byok.md)) | M47 |
| Admin | Not available | A page `/admin` for the owner only, with analytics and the catalogs of Skills and Bots ([phase-3-admin.md](phase-3-admin.md), [ADR 0017](../adr/0017-admin-owner-only.md)) | M48 |
| Stopped Skill | Not available | A Skill that the owner stopped is first in the installed list, with the reason and `Remove` ([phase-3-admin.md](phase-3-admin.md#stop-for-everyone)) | M48 |
| Notifications | Phase 1: a section in `Account`. Phase 2: a separate row on mobile | [phase-3-notifications.md](phase-3-notifications.md). The tab with the three cards (#219), the device list (#232), and the Desktop alerts (#223), are in the code | M43 |

### Button states

The library has a `Loading` state for [Button](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2012-1704) and for [Button / Action](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2434-817721), the 44 px button in dialogs.

- Use it when one click starts work on a server and the User must wait for the answer. Examples: sign in, connect, install, check a key, and delete.
- The button keeps its color and width. It shows a spinner and a label such as `Connecting…`. A second click does nothing.
- The button locks at once. The spinner and the label appear after 0.3 seconds, so a fast answer does not flash.
- The size at rest does not change. While the button waits, it becomes wider only when the label does not fit.
- In the code, set `loading` and `loadingLabel` on `Button`, `ButtonAction` (44 px), or the action of a card. Do not put a `Spinner` in a button.
- Lock the other buttons that would start the same work. Keep `Cancel` and × active if the work can stop. If it cannot stop, lock them too.
- If the work fails, the button comes back and the error appears beside the field or in a Toast.
- Do not use it for a switch, a tab, a choice that Duck Bot saves in the background, or a refresh icon. A refresh icon turns. A long download or a Coding Agent installation shows its progress in the row.

### Tabs and filters

- Tabs on one page use one [grey track with a white active tab](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2435-860507). Examples: `Limits` / `Bots` and `Simple` / `Custom`.
- The active category filter in a catalog is grey.
- Black is only for the main action of a page.
- In the code, use `Tabs`, or a `ToggleGroup` with `variant="track"`. A `Button` with `aria-pressed` is grey.

### Shared surfaces

All 21 feature pages in Figma use these rules. The [Solid Layers samples](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2355-315478) are the source of the style. See [Design reference](#design-reference).

- **Card:** white, 12 px corners, one thin line, and a small shadow. Related rows share one card with lines between them. An error card has the same line. Only its status text is red.
- **Dialog (web and Desktop):** 16 px corners, 24 px padding, a 16 px title, and × at the top right. Two buttons have the same width, with the main action on the right.
- **Drawer (mobile):** starts at the bottom, with a grabber and no ×. Buttons are 44 px high and use the full width, with the main action first.
- **Focus:** it starts inside the dialog or drawer. After closing, it goes back to the control that opened it.
- **Menu, Popover, Tooltip and Toast:** solid, with the `solid-menu` shadow. A Menu, Popover and Toast also have one thin line.
- **Card in a chat or in Desk:** buttons start at the left, with the main action first.
- **Destructive action:** the last button that deletes, removes, or disconnects something is red. An action that the User can turn on again, such as `Turn off`, is not red. `Stop for everyone` in Admin is red, because it changes what all Users have.
- **Orange text:** only for something that needs the User, such as `Needs your Approval`, and for warnings.
- **Bot tint:** only in Groups and Channels. The palette has eight tints. The tokens are `tint/chief-of-staff`, `tint/research-bot`, `tint/code-bot`, `tint/blue`, `tint/violet`, `tint/pink`, `tint/cyan`, and `tint/yellow`. Bubbles in direct chat stay grey.
- **Routines and Tasks lists:** one card for each day or status. The title in the Top Bar is 16 px. The week and section titles are 18 px (approved pages, OD-10.3).
- **View switch of a page:** put it at the left in the Top Bar, for example `List` and `Board` of Tasks. In the code, use `leading` of `TopBar`.
- **Skills:** no icon or logo on a Skill. The catalog and the details page show the name, a short description, and the publisher (`By acme`). The installed list and Bot settings show only the name and the publisher. A topic card has an icon. Apps keep their logos.

Use these parts from `packages/ui`. Each part has one contract for web and native. Do not draw a card, a row, or an empty state in a screen.

| Part | Use it for |
| --- | --- |
| `ListCard` with `ListRow` | Related rows in one card. A row has an icon, a title, a description, and a value. At the end it can have a `chevron`, or one Switch, Button, or Select in `actions`. `valueTone="warning"` is the orange text |
| `ListSection` | The same card from a list of data, with a title |
| `SectionHeader` | The title above a card or a grid, with a quiet number and one small action |
| `GroupHeader` | The title of a group of cards on a page. `size="lg"` (18 px) is only for Desk and Tasks |
| `Card` | One free block of content that is not a row |
| `Badge` | A short word about a state, for example `Expired` |
| `CountBadge` | A number of items that wait or are new, and the number of Tasks in each status (approved pages, OD-10.3). For a quiet total, use `count` of `SectionHeader` |
| `ThreadCard`, `CardActions` | A card in a chat or in Desk, and its buttons. The main action is first, at the left |
| `Alert` | A message in a page. `warning` and `destructive` color only the icon and the title |
| `FilterMenu` | All filters of a page in one menu. It is one icon button in the Top Bar |
| `InlineEmpty` | Nothing here, no match, or a load failure, with one action. Use `Empty` only for a different layout |
| `DetailHeader` with `LogoTile` | The top of a details page |
| `ActionDialog` | Each question or short form (`Dialog / Action`). It is a dialog on web and Desktop, and a drawer on a phone. Give it a `primaryAction`. It adds `Cancel`, and locks `Cancel`, × and Escape while the action shows `Loading`. `danger` makes the main button red |
| `ActionBar` | The bar at the bottom of a mobile page |

### Figma components

- **Global component:** no single feature owns it. It is on a `Global · *` page. Examples: `Dialog / Action`, `List / Row`, `Settings / Modal`, `Settings / Sheet`, `Settings / Search`, `Brand / Mark`, and `Page / Recovery`.
- **Feature component:** one feature owns it, also when other pages show it. Its name starts with `Feature /`, and it is on the page of that feature. Examples: `Feature / Chat / Message` and `Feature / Desk / Desk Card`.
- Use an existing component before you draw a new part. Build each dialog with `Dialog / Action`. Its buttons are 44 px high.

## Milestones

M19 can start before M18. M20 needs M19. M21, M22 and M23 need M20 and can run in parallel. M24 is last.
The owner must approve the start of the code work.
Release one feature group at a time. Each group must include its loading, empty, error and recovery states.
Each shared component must keep one prop contract with `.web.tsx` and `.native.tsx` files ([ADR 0004](../adr/0004-shared-ui-platform-files.md)).

### M19 · Baseline

**Result:** The User keeps every current route, action and recovery path after the visual change.

**Depends on:** No other milestone.

**Scope**

- Compare each flow in the [feature group table](#feature-groups) with the current application. Record each missing state.
- Record completion, wrong actions and time for five tasks: sign-in, a reply, an Approval, a Routine and a failed connection.
- Record frame times during streaming and scrolling. Record the device, the build and the data.
- Do the [Base UI migration](#base-ui-migration) as separate work. It must not block M20.

**Exit criteria**

- [x] Each of the 21 feature groups has a [list of routes, actions and missing states](../analysis/phase-3-feature-inventory.md).
- [ ] The five tasks have a recorded result on web, Desktop and mobile.
- [ ] Light and dark screenshots exist for each group at 390 px and 1440 px.

### M20 · Solid style and navigation

**Result:** The User sees solid layers, finds the active Bot and returns to the last conversation.

**Depends on:** M19.

**Scope: remove glass**

- Delete the glass rules from `packages/ui/src/styles.css`. They cover the Rail, Bot name, Top Bar actions and Composer.
- Delete the overlay blur from Dialog, Alert Dialog, Sheet, Drawer and `AppShell`. Remove the `blurMain` prop.

**Scope: add Solid Layers**

- Copy the Figma `Theme` and `Theme · Dark` values to `packages/tokens/src/theme.css`. Run `vp run tokens#generate` and `vp run mobile#tokens`.
- Add these 11 tokens: `raised`, `raised-active`, `track`, `divider`, `subtle`, `warning`, `count`, `count-foreground`, `switch-thumb`, `primary-top` and `primary-border`.
- Add one tint token for each Bot in the samples, in light and dark. M21 adds the full palette and the [rule for a new Bot](#decisions-of-27-december-2026).
- Add the `solid` and `solid-dark` effect styles as shadow tokens.
- Make the input line darker and enlarge the touch areas. Follow [Input contrast and touch areas](#input-contrast-and-touch-areas).
- Update the shared controls in `packages/ui` for web and native. Follow the [shared surfaces](#shared-surfaces). Keep the current props. Add the [`Loading` state](#button-states) to Button.
- Build the sidebar, Top Bar, mobile tab bar, account access and page recovery.
- Update `GLOSSARY.md` and `docs/architecture/routes.md` for the new sidebar, the chat header and the Work panel.

**Exit criteria**

- [ ] A search of the application source finds no `backdrop-filter` or `backdrop-blur`.
- [ ] A test confirms that web and native read the same token values in light and dark.
- [ ] Each changed control shows rest, hover, pressed, focus and disabled states where the platform supports them.
- [ ] A button that waits for a server shows `Loading`, and a second click does not send a second request.
- [ ] Keyboard focus stays visible with forced colors and increased contrast.
- [ ] Narrow windows, mobile safe areas and Desktop drag regions pass.
- [ ] The User opens a conversation, visits Desk and returns with the draft unchanged. A test with the mobile shell passes ([#34](https://github.com/AdamAbd/duckbot/issues/34)). Not tested on a device.

### M21 · Conversations and decisions

**Result:** The User identifies the active Bot and reads the full request before a decision.

**Depends on:** M20. The release also needs EG-06 and EG-07 from the [Entry Gate](../analysis/phase-1-2-audit.md#entry-gate).

**Scope**

- Update chat, the Composer, Approvals, Secrets, Groups and Channels.
- Add the message actions, the new Worked Trace rules, and the Attachment Tiles from [Changes to Phase 1 and Phase 2 features](#changes-to-phase-1-and-phase-2-features).
- Add the Bot tint to Group bubbles. Always show the Bot name because color alone cannot identify a Bot.
- Render risky Approval cards only from server `ApprovalStore`.

**Exit criteria**

- [x] Bot bubbles have a tint in Groups and stay grey in direct chat, in light and dark.
- [ ] The draft and the scroll position stay when the User stops a turn. Web and Desktop Linux: done ([#53](https://github.com/AdamAbd/duckbot/issues/53)). Mobile: not tested on a device.
- [ ] Streaming, refusal, reconnect and an expired Approval pass on each Surface. Web and Desktop Linux: done ([#53](https://github.com/AdamAbd/duckbot/issues/53)). Mobile: not tested on a device.
- [ ] Deny stays visible, and the Approval card shows its result.

### M22 · Work

**Result:** The User finds the next action and stops work from one place.

**Depends on:** M20. The live Computer screen needs [M15](phase-3-computers.md). Release of Stop needs EG-09.

**Scope**

- Update Desk, Memory, Routines, Tasks, Email, Computers and Coding Agents.
- Add the Work panel with Stop and activity. Show the idle state and hide `Take control` before M15 is complete.
- Show an incoming email as a card in the chat of the Bot.

**Exit criteria**

- [ ] The selected filter and Task stay when the User changes views.
- [ ] Each Routine shows its next local time.
- [ ] Empty lists, retry, offline status and the removal of a computer pass on each Surface.

### M23 · Settings and permissions

**Result:** The User sees each saved change, its scope and a recovery action after an error.

**Depends on:** M20. Release of Effort needs EG-11.

**Scope**

- Move the existing functions of account settings, Models, Apps, Skills, Vault, Bot settings and notifications to the new layout. M36 to M47 add the new functions.
- Add the two tab groups, the settings search, the `General` tab, the Usage tabs, and the catalog layout from the same table.
- Add the new Bot Panel, the Policy tabs `Simple` and `Custom`, and `Delete Bot`. The deletion is permanent. `Download first` exports the chats and Memory. `Delete Bot` in `Profile` is done in [#86](https://github.com/AdamAbd/duckbot/issues/86).
- Complete the deletion on the server. Done in [#85](https://github.com/AdamAbd/duckbot/issues/85): see [Bot Deletion](../architecture/cloudflare.md#bot-deletion).
- Show all four Effort levels where the Model supports them.

**Exit criteria**

- [ ] Permission denial, validation errors and unsaved changes pass on each Surface. Web and Desktop: done ([#87](https://github.com/AdamAbd/duckbot/issues/87)). Mobile: not tested on a device.
- [x] Each Policy change shows the Bot that receives it.
- [ ] Delete Bot stops the active Run and removes the chats, Memory, Routines, and memberships of the Bot. Messages in Groups and Channels stay.
- [ ] After Delete Bot, no private data of the Bot remains in D1, its Durable Object, R2, or the Memory index. If one step fails, Duck Bot tries it again and does not show success.
- [ ] The Chief of Staff shows no `Delete Bot`, and the server refuses the request.
- [ ] Each App shows its permission scope before the User connects it.
- [ ] A failed provider and blocked notifications each show one recovery action.

### M24 · Release checks

**Result:** The User reads and operates every control on each supported Surface.

**Depends on:** M20 to M23 and all [Entry Gate](../analysis/phase-1-2-audit.md#entry-gate) repairs. The iOS checks need the iOS build from [M26](phase-3-expansion.md).

**Scope**

- Test web, Desktop, Android and iOS. Record the device, build, screenshots and result for each group.
- Repeat the five M19 tasks. Examine each new error before release.
- Restore the last released style if a group fails.

**Exit criteria**

- [ ] Body text has a contrast of 4.5:1. Controls have a contrast of 3:1. Check raised, tinted, light and dark surfaces.
- [ ] Touch areas are at least 44 pt on iOS and 48 dp on Android. The visible control can be smaller.
- [ ] Every screen works at 390 px, 1440 px and 200% zoom without lost content.
- [ ] Every action works with a keyboard. VoiceOver and TalkBack announce each name and state.
- [ ] Decorative motion stops when the User requests reduced motion.
- [ ] Reconnect, offline recovery, an expired Approval and interrupted input lose no action, focus or draft.
- [ ] Streaming and scrolling drop no more frames than the M19 baseline on the same device.

## Feature groups

Each group has its own page in Figma, with the same name. On 26 December 2026, the owner approved the split from 15 to 21 pages. The new pages have the numbers 16 to 21. The screen IDs did not change.
Each page has four parts: `Gap`, `Research`, `Existing`, and `Ideation`. Read `Gap` first. It has the capabilities, the rules, the states, and the difference between the code and the design.

The frame counts come from the Ideation lanes on 26 December 2026. The total is 849 frames in 192 scenarios. It includes the screens for M9 to M18, M25 to M29, M35, M37, and M44 to M48.
The counts include alternatives and repeated screens. The `Existing` lanes show the earlier application.

| Milestone | Group | Frames | Scenarios | Group check |
|---|---|---:|---:|---|
| M20 | [Account access](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180751) | 69 | 17 | Validation appears beside each field. |
| M20 | [Page recovery](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180842) | 2 | 1 | A missing page and a server error show a return path. |
| M21 | [Chat and replies](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180758) | 88 | 15 | Stop keeps the draft and the scroll position. |
| M21 | [Images and voice](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-937083) | 41 | 9 | Each call state has words, not only a color. |
| M21 | [Approvals and Secrets](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180765) | 17 | 4 | The card shows the request, Deny and the result. |
| M21 | [Groups and Channels](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180793) | 29 | 6 | The active Bot and destination appear before a handoff. |
| M22 | [Desk and Memory](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180772) | 17 | 4 | The filter stays when the User returns from a Task. |
| M22 | [Routines](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180779) | 18 | 5 | The next local time appears before the User saves. |
| M22 | [Computers and Coding Agents](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180786) | 86 | 20 | The target, access mode and `Remove` stay in view. |
| M22 | [View and control](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-936918) | 33 | 8 | The status shows who has control. |
| M22 | [Tasks](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180800) | 15 | 4 | The selected Task stays when the view changes. |
| M22 | [Email for Bots](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-936956) | 34 | 7 | The User approves each email before a Bot sends it. |
| M23 | [Account settings](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180807) | 69 | 14 | The appearance preview is separate from account actions. |
| M23 | [Usage](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-936987) | 13 | 2 | A reached limit shows when it resets. |
| M23 | [Models and providers](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180814) | 52 | 10 | Each failed connection appears beside its provider. |
| M23 | [Apps and Vault](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180821) | 60 | 16 | The permission scope appears before a connection. |
| M23 | [Skills](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-937018) | 40 | 9 | A failed safety check removes `Install`. |
| M23 | [Bot settings](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180828) | 47 | 13 | Each Policy change names its Bot. |
| M23 | [Bots and sharing](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-937053) | 32 | 7 | The User sees what a copy includes before the link exists. |
| M23 | [Notifications](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180835) | 56 | 13 | Blocked notifications show one recovery action. |
| M48 | [Admin](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2456-36027) | 31 | 8 | Another account sees the normal 404 page. |

## Base UI migration

[ADR 0014](../adr/0014-shadcn-base-ui.md) selects Base UI. The migration changes component behavior, not the visual style. Start with the Settings Dialog.

1. Build one Base UI Dialog in Settings with the current props. Done.
2. Compare focus, form reset, nested menus, hydration, bundle size and screen reader output with Radix UI. Done, but a person must listen with VoiceOver.
3. Record the results before you migrate the next component. Done: [continue the migration](../analysis/settings-dialog-base-ui.md).
4. Migrate the dialogs, menus and lists that open over a page. Done in [#88](https://github.com/AdamAbd/duckbot/issues/88). Drawer (`vaul`) and Command (`cmdk`) stay on their libraries.
5. Migrate the choice controls and the small display parts. Done in [#89](https://github.com/AdamAbd/duckbot/issues/89).
6. Replace the Radix UI slot in Button and eight other parts. Done in [#90](https://github.com/AdamAbd/duckbot/issues/90).
7. Delete the eight unused components and the `radix-ui` package. Done in [#91](https://github.com/AdamAbd/duckbot/issues/91). The migration is complete.

| Library | Evidence in the code | Proposed use |
|---|---|---|
| [Radix UI](https://www.radix-ui.com/primitives/docs/components/dialog) | No code imports it. Only `vaul`, `cmdk` and native packages install parts of it. | Do not use it. |
| [Base UI](https://base-ui.com/react/components/dialog) | The components of #88, #89 and #90, except Label, and `combobox.web.tsx` import `@base-ui/react`. The migration is complete. | Use it for new web and Desktop controls. |
| [UI SDK](https://github.com/vercel-labs/ui) | Only the gallery uses it, at `0.1.0-beta.25`. | Keep the beta out of the application. |
| RN Primitives | Native files use `@rn-primitives` packages. | Keep native controls. Test them on devices. |

### Trial results so far

The [16 December gallery trial](../../packages/ui/gallery/dialog-comparison.test.tsx) compared Radix UI, Base UI and UI SDK. The gallery now compares only Base UI and UI SDK.

- All three libraries passed the same Switch test and nine Dialog tests in total.
- The Dialog tests cover names, descriptions, initial focus, focus return and nested dialogs.
- The jsdom test adds a display rule because jsdom has no `showPopover()`. A separate Chrome run passes without this rule.
- The trial used `radix-ui` 1.8.4. The [new comparison](../analysis/settings-dialog-base-ui.md) uses 1.9.0. It adds form reset, hydration and bundle size.
- No trial covers native devices.
- The Switch sample uses solid cards since M20. The trial results are from the older glass sample.

## Research

**Code** at `main` commit `9a850a7`, 22 December 2026:

- `packages/ui/src/styles.css` contains the glass rules. Five web component files add more blur.
- The native files contain no glass or blur effect.
- `packages/tokens` has none of the 11 new tokens. Issue [#26](https://github.com/AdamAbd/duckbot/issues/26) added them.

**Library maintenance**, npm registry on 22 December 2026:

- [Radix UI](https://registry.npmjs.org/radix-ui) had no stable release from 13 August 2025 to 6 June 2026.
- It has 17 stable versions in 2026. The latest is 1.9.1 from 17 December.
- [Base UI](https://registry.npmjs.org/@base-ui%2freact) has 11 stable versions in 2026. The latest is 1.10.0 from 18 December.
- Release dates do not prove the quality of a library.

**Opinions and defaults:**

- [shadcn/ui](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default) selects Base UI for new projects since July 2026. It still supports Radix UI.
- [Colm Tuite](https://x.com/colmtuite/status/1935629877069172861) calls Radix UI the last option for a serious project (June 2025). The same author helped design Base UI and [states this bias](https://x.com/colmtuite/status/1935733171787563432).
