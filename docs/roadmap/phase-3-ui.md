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
| Bot color | Tint Bot bubbles in Groups only. Keep Bot bubbles grey in direct chat. |
| Sidebar | Use the [B1.2 layout](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2307-336601) at 300 px. Put Chat, Desk, Tasks and Routines above Search. |
| Sidebar status | Show a neutral count badge on Desk. Show `Needs your Approval` in orange. |
| Chat header | Use one [raised pill](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2356-327503) with the avatar, the Bot name and the Model. On mobile, put it beside Back. |
| Chat position | Start messages directly above the Composer. Put empty space at the top. |
| Bot Panel and Work | Use [two separate 400 px panels](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2359-353522). Bot Panel shows Profile, Policy and Memory. Work shows the Computer screen and activity. |
| Mobile panels | Open Bot Panel and Work as drawers from the bottom. Show the full Computer screen in landscape. |
| Mobile navigation | Use a [raised tab bar](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2356-334154) in this order: Desk, Chats, Tasks, Routines. Label only the active tab. |
| Mobile create menu | Put New Bot, New group, New channel and Connect apps in the [`+` menu](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2357-337668). |
| Component base (OD-10.9) | Use shadcn/ui on Base UI for new web and Desktop components. Migrate Radix UI components one at a time ([ADR 0014](../adr/0014-shadcn-base-ui.md)). |

**Rejected on 22 December 2026:** Liquid Glass and all blur effects. The [rejected studies](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2356-327490) stay in Figma as a record only.

## Open decisions

| ID | Question | Current state | Decide before |
|---|---|---|---|
| OD-10.1 | Does the owner accept the [chat and Desk pages](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2355-315478) in section 4.1? | The owner approved the style. The pages wait for review. | M20 |
| OD-10.2 | Does the owner accept the [Policy details](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2360-362887) and the mobile Policy and Memory drawers? | Waits for review. | M22 |
| OD-10.3 | Does the owner accept [Routines and Tasks](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2361-372891), [empty pages and New Task](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2361-393627) and [filtered results](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2362-409520)? | Waits for review. | M22 |
| OD-10.4 | Does the owner accept the [Settings pages](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2362-418627)? | The owner approved all tabs except `Vault` on 23 and 24 December 2026. `Vault` waits for review. | M23 |
| OD-10.5 | Can Desk use 16 px and 18 px titles? | The owner approved both sizes. The project rule permits only 14, 12 and 24 px. | M20 |
| OD-10.6 | Does the mobile tab bar disappear in conversations and Approvals? | The samples hide it and show Back. Not confirmed. | M20 |
| OD-10.7 | Do Groups show the Work icon? Do Work and More share one mobile pill? | The samples hide the icon in Groups and share the pill. Not confirmed. | M21 |
| OD-10.8 | Which labels name the `execute` and `destructive` Action Classes? | The samples use Run and Delete. Run already names a different item in the glossary. | M23 |
| OD-10.10 | Does the owner accept the button and input details in the Figma library? | Outline and Secondary look the same. Destructive has red text. Inputs are 40 px high. Not confirmed. | M20 |

## Changes to Phase 1 and Phase 2 features

The owner approved these designs on 23 and 24 December 2026. The code does not have them yet.
[Phase 1](phase-1.md) and [Phase 2](phase-2.md) keep the original scope. Do not change them for new designs. Add each new change to this table.
The `In the code today` column comes from the code. It names the phase that added each part.

| Area | In the code today | New design | Milestone |
|---|---|---|---|
| Message actions | Phase 1: `Copy` and `Retry` under the last Bot reply, `Edit` and `Copy` under the last User message | A bar beside the bubble, a press-and-hold menu on mobile, reactions, Reply, and `Copy this part` ([chat.md](../architecture/chat.md)) | M21 |
| Worked Trace | Phase 1: the folded row always stays | Goes away after a good result. `Show steps` opens it again. Advanced Mode keeps it | M21 |
| Advanced Mode | Phase 1: one switch for each Bot in Bot Panel → `Policy` | One switch in Settings → `General` | M23 |
| Attachments | After Phase 2: upload with file chips, Retry, Remove, and a simple drop overlay. Phase 1 had only the `+`, `@`, and `/` menus | Attachment Tiles, upload progress, a full drop overlay, and names in the text ([chat.md](../architecture/chat.md#attachments)) | M21 |
| Settings Modal | Phase 1: seven tabs in one list, no search | Two groups, a search field, and × on the left on mobile ([harness.md](../architecture/harness.md)) | M23 |
| Theme and Time zone | Phase 1: Time zone in `Account`. Phase 2: Theme in `Account` | In `General`, with Theme pictures, `Send with`, and a notice for a different time zone | M23 |
| Usage | Phase 1: percent used, two sections, and one `Warn me at 80%` switch | Percent left, `Limits` and `Bots` tabs, and a warning for each limit ([ADR 0009](../adr/0009-usage-official-interfaces-only.md)) | M23 |
| Apps and Skills | Phase 1: Apps in a searchable grid, and installed Skills in a list | One catalog layout with details pages | M23. Direct sign-in is in [M34](phase-3-apps.md) |
| Models | Phase 1: Model Slots and Effort. After Phase 2: a Coding Agent as the Main model ([ADR 0012](../adr/0012-interactive-agent-brain.md)) | [phase-3-models.md](phase-3-models.md) | M36, M37 and M44 |
| Computers | Phase 1: folders of a Desktop only in the Desktop app. A removal stops the affected Runs | [phase-3-cli.md](phase-3-cli.md) | M38 to M40 |
| Account | Phase 1: all parts on one page. Phase 2: `Agents with access` in Apps | [phase-3-account.md](phase-3-account.md) | M41 and M42 |
| Email | Phase 2: Bot addresses and allowed senders in `Account` | A row `Email for Bots` in `Account`, with its own page ([phase-3-account.md](phase-3-account.md#settings-layout)) | M23 |
| Notifications | Phase 1: a section in `Account`. Phase 2: a separate row on mobile | [phase-3-notifications.md](phase-3-notifications.md) | M43 |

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

- [ ] Each of the 14 feature groups has a list of routes, actions and missing states.
- [ ] The five tasks have a recorded result on web, Desktop and mobile.
- [ ] Light and dark screenshots exist for each group at 390 px and 1440 px.

### M20 · Solid style and navigation

**Result:** The User sees solid layers, finds the active Bot and returns to the last conversation.

**Depends on:** M19, OD-10.1, OD-10.5, OD-10.6 and OD-10.10. The glass removal can start without these decisions.

**Scope: remove glass**

- Delete the glass rules from `packages/ui/src/styles.css`. They cover the Rail, Bot name, Top Bar actions and Composer.
- Delete the overlay blur from Dialog, Alert Dialog, Sheet, Drawer and `AppShell`. Remove the `blurMain` prop.

**Scope: add Solid Layers**

- Copy the Figma `Theme` and `Theme · Dark` values to `packages/tokens/src/theme.css`. Run `vp run tokens#generate`.
- Add these 11 tokens: `raised`, `raised-active`, `track`, `divider`, `subtle`, `warning`, `count`, `count-foreground`, `switch-thumb`, `primary-top` and `primary-border`.
- Add the `solid` and `solid-dark` effect styles as shadow tokens.
- Update the shared controls in `packages/ui` for web and native. Keep the current props.
- Build the sidebar, Top Bar, mobile tab bar, account access and page recovery.
- Update `GLOSSARY.md` and `docs/architecture/routes.md` for the new sidebar, the chat header and the Work panel.

**Exit criteria**

- [ ] A search of the application source finds no `backdrop-filter` or `backdrop-blur`.
- [ ] A test confirms that web and native read the same token values in light and dark.
- [ ] Each changed control shows rest, hover, pressed, focus and disabled states where the platform supports them.
- [ ] Keyboard focus stays visible with forced colors and increased contrast.
- [ ] Narrow windows, mobile safe areas and Desktop drag regions pass.
- [ ] The User opens a conversation, visits Desk and returns with the draft unchanged.

### M21 · Conversations and decisions

**Result:** The User identifies the active Bot and reads the full request before a decision.

**Depends on:** M20 and OD-10.7. The release also needs EG-06 and EG-07 from the [Entry Gate](../analysis/phase-1-2-audit.md#entry-gate).

**Scope**

- Update chat, the Composer, Approvals, Secrets, Groups and Channels.
- Add the message actions, the new Worked Trace rules, and the Attachment Tiles from [Changes to Phase 1 and Phase 2 features](#changes-to-phase-1-and-phase-2-features).
- Add the Bot tint to Group bubbles. Always show the Bot name because color alone cannot identify a Bot.
- Render risky Approval cards only from server `ApprovalStore`.

**Exit criteria**

- [ ] Bot bubbles have a tint in Groups and stay grey in direct chat, in light and dark.
- [ ] The draft and the scroll position stay when the User stops a turn.
- [ ] Streaming, refusal, reconnect and an expired Approval pass on each Surface.
- [ ] Deny stays visible, and the Approval card shows its result.

### M22 · Work

**Result:** The User finds the next action and stops work from one place.

**Depends on:** M20, OD-10.2 and OD-10.3. The live Computer screen needs [M15](phase-3-computers.md). Release of Stop needs EG-09.

**Scope**

- Update Desk, Memory, Routines, Tasks, Email, Computers and Coding Agents.
- Add the Work panel with Take control, Stop and activity. Show the idle state before M15 is complete.

**Exit criteria**

- [ ] The selected filter and Task stay when the User changes views.
- [ ] Each Routine shows its next local time.
- [ ] Empty lists, retry, offline status and Disconnect pass on each Surface.

### M23 · Settings and permissions

**Result:** The User sees each saved change, its scope and a recovery action after an error.

**Depends on:** M20, OD-10.4 and OD-10.8. Release of Effort needs EG-11.

**Scope**

- Move the existing functions of account settings, Models, Apps, Skills, Vault, Bot settings and notifications to the new layout. M36 to M44 add the new functions.
- Add the two tab groups, the settings search, the `General` tab, the Usage tabs, and the catalog layout from the same table.
- Show all four Effort levels where the Model supports them.

**Exit criteria**

- [ ] Permission denial, validation errors and unsaved changes pass on each Surface.
- [ ] Each Policy change shows the Bot that receives it.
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
- [ ] Touch targets are at least 44 pt on iOS and 48 dp on Android.
- [ ] Every screen works at 390 px, 1440 px and 200% zoom without lost content.
- [ ] Every action works with a keyboard. VoiceOver and TalkBack announce each name and state.
- [ ] Decorative motion stops when the User requests reduced motion.
- [ ] Reconnect, offline recovery, an expired Approval and interrupted input lose no action, focus or draft.
- [ ] Streaming and scrolling drop no more frames than the M19 baseline on the same device.

## Feature groups

The frame counts come from the Ideation lanes in Figma on 24 December 2026. The total is 556 frames in 129 scenarios.
The counts include alternatives and repeated screens. The `Existing` lanes show the earlier application.

| Milestone | Group | Frames | Scenarios | Group check |
|---|---|---:|---:|---|
| M20 | [Account access](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180751) | 35 | 10 | Validation appears beside each field. |
| M20 | [Page recovery](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180842) | 2 | 1 | A missing page and a server error show a return path. |
| M21 | [Chat and replies](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180758) | 88 | 15 | Stop keeps the draft and the scroll position. |
| M21 | [Approvals and Secrets](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180765) | 17 | 4 | The card shows the request, Deny and the result. |
| M21 | [Groups and Channels](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180793) | 29 | 6 | The active Bot and destination appear before a handoff. |
| M22 | [Desk and Memory](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180772) | 17 | 4 | The filter stays when the User returns from a Task. |
| M22 | [Routines](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180779) | 18 | 5 | The next local time appears before the User saves. |
| M22 | [Computers and Coding Agents](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180786) | 82 | 18 | The target, access mode and Disconnect stay in view. |
| M22 | [Tasks and Email](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180800) | 17 | 6 | The selected Task stays when the view changes. |
| M23 | [Account settings](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180807) | 85 | 18 | The appearance preview is separate from account actions. |
| M23 | [Models and providers](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180814) | 50 | 10 | Each failed connection appears beside its provider. |
| M23 | [Apps, Skills and Vault](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180821) | 56 | 17 | The permission scope appears before a connection. |
| M23 | [Bot settings](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180828) | 27 | 7 | Each Policy change names its Bot. |
| M23 | [Notifications](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180835) | 33 | 8 | Blocked notifications show one recovery action. |

## Base UI migration

[ADR 0014](../adr/0014-shadcn-base-ui.md) selects Base UI. The migration changes component behavior, not the visual style. Start with the Settings Dialog.

1. Build one Base UI Dialog in Settings with the current props.
2. Compare focus, form reset, nested menus, hydration, bundle size and screen reader output with Radix UI.
3. Record the results before you migrate the next component.

| Library | Evidence in the code | Proposed use |
|---|---|---|
| [Radix UI](https://www.radix-ui.com/primitives/docs/components/dialog) | 35 web files in `packages/ui/src` import `radix-ui`. | Replace it one component at a time. |
| [Base UI](https://base-ui.com/react/components/dialog) | One file, `combobox.web.tsx`, imports `@base-ui/react`. | Use it for new web and Desktop controls. |
| [UI SDK](https://github.com/vercel-labs/ui) | Only the gallery uses it, at `0.1.0-beta.25`. | Keep the beta out of the application. |
| RN Primitives | Native files use `@rn-primitives` packages. | Keep native controls. Test them on devices. |

### Trial results so far

The [16 December gallery trial](../../packages/ui/gallery/dialog-comparison.test.tsx) compares Radix UI, Base UI and UI SDK.

- All three libraries pass the same Switch test and nine Dialog tests in total.
- The Dialog tests cover names, descriptions, initial focus, focus return and nested dialogs.
- The jsdom test adds a display rule because jsdom has no `showPopover()`. A separate Chrome run passes without this rule.
- The trial used `radix-ui` 1.8.4. The code uses 1.9.0, so the comparison needs a new run.
- The trial does not cover screen readers, native devices, hydration or bundle size.
- The Switch sample changes a glass material. Replace that material with a solid control before the next run.

## Research

**Code** at `main` commit `9a850a7`, 22 December 2026:

- `packages/ui/src/styles.css` contains the glass rules. Five web component files add more blur.
- The native files contain no glass or blur effect.
- `packages/tokens` has none of the 11 new tokens.

**Library maintenance**, npm registry on 22 December 2026:

- [Radix UI](https://registry.npmjs.org/radix-ui) had no stable release from 13 August 2025 to 6 June 2026.
- It has 17 stable versions in 2026. The latest is 1.9.1 from 17 December.
- [Base UI](https://registry.npmjs.org/@base-ui%2freact) has 11 stable versions in 2026. The latest is 1.10.0 from 18 December.
- Release dates do not prove the quality of a library.

**Opinions and defaults:**

- [shadcn/ui](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default) selects Base UI for new projects since July 2026. It still supports Radix UI.
- [Colm Tuite](https://x.com/colmtuite/status/1935629877069172861) calls Radix UI the last option for a serious project (June 2025). The same author helped design Base UI and [states this bias](https://x.com/colmtuite/status/1935733171787563432).
