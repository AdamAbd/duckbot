# Phase 3 proposal — Liquid Glass

[Board 10](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2297-274456) · [Visual sources](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2297-314356) · [Desk](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2298-314391) · [Chat](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2298-315476) · [Design decisions](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2298-316441)

Baseline · [Page Shell](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2297-274541) · [Material guide](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2297-275913) · [References](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2297-275960) · [Feature studies](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2297-288174)

Research date 16 December 2026. M19–M24 extend [deployment](phase-3.md) and [View and control](phase-3-computers.md).
Work on the App Shell can start before M18. This proposal keeps [ADR 0004](../adr/0004-shared-ui-platform-files.md).

## Selected Desktop sidebar

Use the [B1.2 sidebar](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2307-336601) for the Desktop design.
Compare the [light](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2307-358799) and [dark](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2307-360022) views.
The [screen overview](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2300-326936) and [Apple comparison](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2301-329209) show the controls in use.
The sidebar layout is a Figma design. Implementation remains open.

- Use a 300 px sidebar with a neutral background. Keep the Duck Bot logo and the collapse control.
- Put Chat, Desk, Tasks and Routines above Search. Show the active tab label and give each icon an accessible name.
- Put the circular Create Bot button beside Search. Use round ends for Search and the active tab.
- List Pinned conversations above Recent conversations. Use an 8 px corner radius for the selected conversation.
- Keep Connect apps above the account, Usage and Settings controls.

## Earlier design studies

Start with the eight images on the visual sources board. Each caption links to the source.
The four original boards keep the previous design for comparison.

| Reference | Design change | Test |
|---|---|---|
| Apple Music and Things | Separate the work queue from the selected item. Group pending and completed work. | Find the next request. Read its details without losing the selection. |
| Phone and Slack | Put pinned Bots above recent work. Use a separate detail screen on mobile. | Open a draft and return to the queue. |
| Coworkers and OpenMausBot | Put meeting times and sources in the reply. Offer one next action. | Open the draft from the evening brief. |
| Pinterest | Use a fine edge for selected controls. Keep decoration outside the reading pane. | Check the same actions with solid controls. |

On [mobile Desk](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2298-315035), select Chief of Staff to open the [evening brief](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2298-315905).
Select **Review draft** to check the [recipient and message](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2298-315380). Use Back to return to Desk.
Compare the [solid view](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2298-316088) with the same queue.
The prototype uses sample data. No button sends an email or records an Approval.
Test the selected layout before applying it to all 14 groups. Remove background illustrations and preserve the solid view.

## M19 — Record the baseline

The Figma Desktop Bridge counts 329 page frames in 89 scenarios across 14 groups.
Count direct `Page ·` children in each scenario under Duck Bot Flowchart. Exclude captions, connectors and feature headers.
The count includes alternatives and repeated screens. The old index lists 213 screens.
The Existing column describes 45 flows at `f15d485`. Verify each flow against the current application.
Keep source frames intact. The study shows one example per group.

Record completion, wrong actions and time for sign-in, a reply, an Approval, a Routine and a failed connection.
Repeat each task with the new controls. Investigate each new error before release.

## Component decision

| Library | Current evidence | Proposed use |
|---|---|---|
| [Radix UI](https://www.radix-ui.com/primitives/docs/components/dialog) | 35 UI source files import radix-ui. The Switch renders a button. | Keep working controls during the Base UI trial. |
| [Base UI](https://base-ui.com/react/components/dialog) | Combobox uses Base UI. Its Switch renders a span with a separate form input. | Use Base UI as the first candidate for new Web and Desktop controls. |
| [UI SDK](https://github.com/vercel-labs/ui) | The gallery uses @ui-sdk/react and @ui-sdk/core at 0.1.0-beta.25. | Keep this beta in the gallery until hydration, bundle size and focus tests pass. |
| RN Primitives | Mobile uses native files with shared props. The three web adapters use DOM elements. | Keep native controls. Compare behavior on devices. |

Open `/?s=materials` in the UI gallery. Each Switch controls the same material across all three samples.
All three pass the same label, on, off and disabled checks. T3 Browser confirms the blur changes with each Switch.
All three pass nine Dialog tests in total. Each test checks the accessible name, description and initial focus.
Each library restores focus after Escape and Done. Each can reopen and close nested dialogs in order.
The jsdom test adds a display rule for open popovers when jsdom lacks `showPopover()`.
A separate Chrome run uses the same fixtures without this rule.
All three cycle focus with Tab and Shift+Tab. Escape returns focus one level at a time.
These checks do not cover screen readers, native devices, hydration or bundle size.

### Maintenance evidence and trial scope

[shadcn/ui](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default) selects Base UI for new projects since July 2026. It still supports Radix.
[Colm Tuite](https://x.com/colmtuite/status/1935629877069172861) advises against choosing Radix for serious projects.
He [discloses his involvement](https://x.com/colmtuite/status/1935733171787563432) in Base UI.
The [Radix package history](https://registry.npmjs.org/radix-ui) shows a stable release gap from 13 August 2025 to 6 June 2026.
Radix publishes 15 stable versions on 12 dates in 2026 through 16 December. Version 1.8.4 appears on 7 December.
[Base UI](https://registry.npmjs.org/@base-ui%2freact) publishes 10 stable versions across nine months during the same period.
Release timing alone cannot establish the cause or the quality of fixes.

Propose one Base UI Dialog trial in Settings. Keep the existing Radix presets until the project accepts a change.
Compare focus, form reset, nested menus, hydration, bundle size and screen reader output before replacing shared controls.
Keep the same native props and test each platform separately. Keep UI SDK in the gallery during beta.
Use [community examples](https://x.com/search?q=%22ui%20sdk%22%20vercel) for visual ideas. Check behavior against the library documentation.

## M20–M23 — Update each feature group

M20 covers the App Shell, navigation and recovery. M21 covers conversations and decisions.
M22 covers work and control. M23 covers settings and permissions.
Each group must include loading, empty, error and recovery states where applicable.

| Milestone | Source group | Frames | Scenarios | Acceptance check |
|---|---|---:|---:|---|
| M20 | [Account access](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180751) | 24 | 7 | Keep sign-in actions together. Show validation beside each field. |
| M21 | [Chat and replies](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180758) | 62 | 13 | Keep the draft and scroll position when the User stops a Turn. |
| M21 | [Approvals and Secrets](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180765) | 17 | 4 | Show the request and its result on a solid card. Keep Deny visible. |
| M22 | [Desk and Memory](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180772) | 17 | 4 | Keep the selected filter when the User returns from a Task. |
| M22 | [Routines](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180779) | 18 | 5 | Show the next local time before the User saves a Routine. |
| M22 | [Computers and Coding Agents](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180786) | 33 | 8 | Keep the target, access mode and Disconnect in view during control. |
| M21 | [Groups and Channels](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180793) | 29 | 6 | Show the active Bot and destination before a handoff. |
| M22 | [Tasks and Email](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180800) | 17 | 6 | Keep the selected Task when the User changes views. |
| M23 | [Account settings](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180807) | 28 | 9 | Keep the appearance preview separate from account actions. |
| M23 | [Models and providers](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180814) | 17 | 5 | Label the active Model and show failed connections next to the provider. |
| M23 | [Apps, Skills and Vault](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180821) | 23 | 9 | Show the permission scope before the User connects an App. |
| M23 | [Bot settings](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180828) | 27 | 7 | Show which Bot receives a Policy change. |
| M23 | [Notifications](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180835) | 15 | 5 | Explain blocked notifications and give one recovery action. |
| M20 | [Page recovery](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180842) | 2 | 1 | Keep a clear return path after a missing page or server error. |

## Material rules

Follow [Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/). Keep controls separate from reading content.
Use one layer for the Rail, Bot name, Top Bar actions and Composer.
Use a neutral fill for the selected conversation. Keep the Duck avatar and the 640 px chat column.
Keep titles at 24 px, body text at 14 px and metadata at 12 px.
Keep messages, code, forms, Approval cards and Secret fields opaque. Only ApprovalStore can supply risky decisions.

- Web and Desktop can use 82% background opacity, 18 px blur and 135% saturation. These are trial values.
- Use solid controls without filter support, with forced colors, increased contrast or reduced transparency.
- Test [Expo GlassEffect](https://docs.expo.dev/versions/latest/sdk/glass-effect/) on iOS 26 or later. Check availability and accessibility settings first.
- Keep the solid native style on Android and unsupported devices. Preserve safe areas and keyboard clearance.
- Keep focus visible. Remove decorative motion when the User requests reduced motion.

## M24 — Release checks

1. Compare light, dark and solid views at 390 and 1440 px. Check narrow Desktop windows and 200% zoom.
2. Test keyboard access, VoiceOver and TalkBack. Require 4.5:1 body text contrast and 3:1 control contrast.
3. Check touch targets of 44 pt on iOS and 48 dp on Android. Verify Desktop drag regions.
4. Compare frame times during streaming and scrolling with the same data and device. Remove blur if frames drop.
5. Verify reconnect, expired Approval, offline recovery and interrupted input. Block release on lost actions, focus or drafts.
6. Record device, build, screenshots and results per group. Restore solid styles if a group fails.

The comparison gallery contains the Switch and Dialog trials. The application keeps its current layout.
Native glass, device tests and individual feature changes remain open.
