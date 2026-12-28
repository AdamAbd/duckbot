# Settings Modal on Base UI: comparison with Radix UI

- **Date:** 27 December 2026
- **Ticket:** [#24](https://github.com/AdamAbd/duckbot/issues/24) (M19-4)
- **Decision:** [ADR 0014](../adr/0014-shadcn-base-ui.md)

**The migration is complete** since [#91](https://github.com/AdamAbd/duckbot/issues/91). No code imports Radix UI. [Some Radix UI code stays](#radix-ui-code-that-stays), because Drawer and Command install it.

**Result of the first comparison: continue the migration.** No problem stops it. The Settings Modal uses the Base UI Dialog, and it looks and works the same. Focus return is better than before. Follow the [rules](#rules-for-the-next-tickets) for each new component. A person must still [listen with VoiceOver](#needs-a-person).

## What was compared

| Library | Version in the comparison | Newest version on 27 December 2026 |
|---|---|---|
| Radix UI (`radix-ui`) | 1.9.0, with `@radix-ui/react-dialog` 1.3.5 | 1.10.1 |
| Base UI (`@base-ui/react`) | 1.9.0 | 1.10.0 |

All values are from the versions in the comparison, except where the text says something else. The browser tests give the same results for both libraries with the newest versions.

Both sides ran the same steps in the web application, in headless Chrome on Linux at 1440 × 900. Only the import in `settings-modal.web.tsx` was different. The steps used real keys and mouse presses. The wheel check sent the event from a script.

## Results

| Subject | Radix UI | Base UI |
|---|---|---|
| Look | Reference | Same size, position, radius, shadow and color. 35 of 1,296,000 pixels are different, by at most 27 of 255 levels. |
| First focus | First control in Settings | Same |
| Tab and Shift+Tab | Stay in Settings | Same |
| Focus after the menu that opened Settings closes | Comes back to Settings | Stays on the page behind. The [shared layer](#how-the-two-libraries-work-together) corrects this. |
| Focus after a menu or list in Settings closes | Goes to its button | Same |
| Focus after `Add secret` closes | On `<body>`. The next Tab goes to `Add secret`. | On `<body>`. The next Tab goes to the page behind. The shared layer corrects the Tab. |
| Focus return to the `Account menu` button | Lost: goes to `<body>` | Goes to the button (needs the shared layer) |
| Focus return to `More apps` in Bot Panel | Lost: goes to `<body>` | Goes to the button |
| Form reset | A reset button gives the first values. A closed dialog starts again. | Same |
| Escape with a menu, list or dialog above | Closes only the top layer | Closes both layers. The shared layer corrects this. |
| Press outside a menu or list | Closes only the menu or list | Closes both layers. The shared layer corrects this. |
| Settings above Bot Panel | Works | The panel keeps the focus, and a press in Settings closes the panel. The shared layer corrects this. |
| Hydration | No error or warning | Same |
| Accessibility tree | Reference | [Same tree](#accessibility-tree) |

**Update of ticket [#68](https://github.com/AdamAbd/duckbot/issues/68):** Settings has two groups of tabs, and Close is now in the page header, before the content. The accessibility tree below is from before #68. In a window below 768 px, the list and the page replace each other. The focus moves to Back on the page, and returns to the tab in the list.

**Update of ticket [#30](https://github.com/AdamAbd/duckbot/issues/30):** each Radix UI dialog now gives the focus back to the control that opened it, also after `Add secret`. Settings starts at its open tab. The sizes in this document are from before #30.

Each problem that the shared layer corrects occurred in the browser with this layer off. All five browser tests fail without it. With the Radix UI Dialog, three of the five tests pass. The other two fail only at the focus return.

Hydration has two checks: a page that opens with `?settings=account`, and a dialog that is open on the first render in the gallery test. Neither library puts an open dialog in the server HTML.

## Bundle size

Minified JavaScript of the web client, gzip level 9:

| Build | Raw bytes | Gzip bytes |
|---|---|---|
| All dialogs on Radix UI | 2,449,361 | 708,465 |
| Settings on Base UI, other dialogs on Radix UI | 2,505,786 | 727,114 |
| Difference | +56,425 | +18,649 |

At that time, the application contained both libraries, so it was larger. The parts of one dialog, without React, are 15.6 KB gzip in Radix UI and 23.9 KB in Base UI. Other Base UI components share a part of this code, so the next components can add less.

### Before and after the migration

These are the same production build and the same method: `vp build` in `apps/web`, then the sum of the client JavaScript files. The sizes are not comparable with the table above, because other tickets changed the application in between.

| Commit | State | Raw bytes | Gzip bytes |
|---|---|---|---|
| `d842a57` | Before #88 (PR #132). Only Settings, Combobox and the sidebar tooltip used Base UI. | 2,611,284 | 754,799 |
| `a48bc34` | After #91. No direct Radix UI import. | 2,672,719 | 778,784 |
| Difference | All tickets in this period | +61,435 | +23,985 |

The difference is **not** the cost of the migration. It also contains the features and corrections of other tickets. A build before and after each merge shows the part of each step:

| Step | Commits | Raw bytes | Gzip bytes |
|---|---|---|---|
| [#88](https://github.com/AdamAbd/duckbot/issues/88), layers, with other work that its branch merged | `d842a57` to `2bb9eaf` | +37,601 | +15,424 |
| [#89](https://github.com/AdamAbd/duckbot/issues/89), choice controls | `24bb2ec` to `6608e0e` | −1,433 | +2,527 |
| [#90](https://github.com/AdamAbd/duckbot/issues/90), slot | `f70b34a` to `04f081f` | +94 | −1,117 |
| [#91](https://github.com/AdamAbd/duckbot/issues/91), eight unused components | `04f081f` to `a48bc34` | 0 | +2 |

- **The migration did not make the application smaller.** These four steps add about 17 KB gzip, with the other work in the #88 step. The first step (#24, Settings) is not in this sum. Its cost was 18.6 KB gzip. Base UI has more code for a layer, and the Drawer keeps the Radix UI dialog in the application.
- **The deletion changes nothing for the User.** The build already left out the eight components. The two gzip bytes come from new file names.
- **These numbers do not show** the download time, the start time or the memory of the application.

## How the two libraries work together

[#88](https://github.com/AdamAbd/duckbot/issues/88) moved Dialog, Alert Dialog, Sheet, Dropdown Menu, Popover, Tooltip and Select to Base UI. **Drawer (`vaul`) and Command (`cmdk`) stay on their libraries**, and these install Radix UI themselves. The Drawer is a Radix UI dialog, and `ActionDialog` uses it in each narrow window.

Base UI knows only the layers in its own React tree. It does not know a dialog beside it, or the Drawer. [`layers.tsx`](../../packages/ui/src/lib/layers.tsx) uses the order of the layers in the page:

- **A layer above a dialog:** the dialog ignores the Escape key and the press that close that layer.
- **A Drawer below a dialog:** it becomes `inert`. Its handlers for Escape, presses and the wheel do not run until the dialog closes.
- **A menu, list or popover in a Drawer:** it opens inside the Drawer, because the Drawer blocks the rest of the page.
- **Focus on the page behind:** it goes back to the last control in the dialog.

### Focus return

[`return-focus.tsx`](../../packages/ui/src/lib/return-focus.tsx) stays, although no Radix UI dialog of our own is left. It remembers the control that opened a dialog, for three cases:

- The Drawer has no Trigger, so Radix UI leaves the focus on `<body>`.
- A field with `autoFocus` takes the focus before Base UI reads the control.
- The window becomes narrower or wider than 768 px while the dialog is open. The dialog and the Drawer then replace each other, and both give the focus back to the same control.

Settings starts at its open tab, and the focus ring shows there after the keyboard.

### Defaults that differ from Radix UI

Our components set most values again. The last two rows are the differences that stay:

| Subject | Base UI default | Our value |
|---|---|---|
| Overlay of a dialog above another dialog | Left out | `forceRender` |
| Layer near the edge of the window | Goes to the other end of its control | `COLLISION` in [`base-ui.ts`](../../packages/ui/src/lib/base-ui.ts) moves it along the control |
| Arrow keys at the last menu item | Go to the first item | `loopFocus={false}` |
| Text of a tooltip | Not connected to its control | `aria-describedby` and `role="tooltip"` |
| Select after a form reset | Keeps the new value | Goes back to the first value |
| Focus ring on `Cancel` of an Alert Dialog | Only after the keyboard. Radix UI also showed it after the mouse. | No change. `Cancel` has the focus in both cases. |
| Closed Select | Its list stays in the page, hidden | No change. A browser test must look for `[data-open]`. |

### Choice controls and small display parts

[#89](https://github.com/AdamAbd/duckbot/issues/89) moved Switch, Checkbox, Radio Group, Tabs, Toggle, Toggle Group, Progress, Collapsible, Avatar and Separator. Label is now a plain `<label>`. The names, the roles and the props that the application uses stay the same.

| Subject | Base UI default | Our value |
|---|---|---|
| Element of Switch, Checkbox and Radio | `<span>` | `<button>`, so `enabled:` and `disabled:` styles still work |
| Switch, Checkbox and Radio Group after a form reset | Keep the new value | Go back to the first value ([`form-reset.ts`](../../packages/ui/src/lib/form-reset.ts)) |
| Enter key on a Checkbox | Submits the form | Does nothing |
| Home and End in a Radio Group | Do nothing | Move the focus, and do not select ([`roving-focus.ts`](../../packages/ui/src/lib/roving-focus.ts)) |
| Up and Down in a horizontal Toggle Group | Do nothing | Move the focus |
| Page Up and Page Down in the three groups | Do nothing | Move to the first or the last item |
| Tab key into a group after its value changed | Can go to the old item | Goes to the item that is on |
| Arrow keys in Tabs | Move the focus only | `activateOnFocus` opens the tab |
| Items of a Toggle Group with one value | `button` with `aria-pressed` | `radio` with `aria-checked` in a `radiogroup` |
| Separator | Always in the accessibility tree | `decorative` hides it |
| Value of a Progress | In the accessibility tree | No change. Before, the bar did not give its value. |
| Disabled tab | Can get the focus, but does not open | No change. Radix UI skipped it. The application has none. |

### Parts that render as a link

[#90](https://github.com/AdamAbd/duckbot/issues/90) replaced the Radix UI slot in Button, Badge, Item, Attachment, Bubble, Marker, Breadcrumb, Button Group and Sidebar. They use `useRender` from Base UI: `<Button render={<a href="/" />}>Go home</Button>`. The result is one `<a>` with the look of the part.

- **Button does not use the Base UI `Button`.** That component gives each element `role="button"` and button keys. Its documentation says that a link must not use it.
- **A Button without a `type` still submits its form.** `useRender` adds `type="button"` to its own `<button>`, so Button renders a plain `<button>`.
- **The three buttons of Sidebar now have `type="button"`.** They do not submit a form. The application does not use them.

## Radix UI code that stays

`radix-ui` is not in a `package.json`, in the catalog or in `bun.lock`. These packages install `@radix-ui/*` packages themselves:

| Installed by | Radix UI packages | In the web application |
|---|---|---|
| `vaul` 1.1.2 (Drawer) | `react-dialog` | Yes |
| `cmdk` 1.1.1 (Command) | `react-dialog`, `react-primitive`, `react-id`, `react-compose-refs` | No. No screen uses Command, so the build leaves it out. |
| Most `@rn-primitives/*` 1.5.2 packages | The package with the same name | No. Only `.native.tsx` files import them. |
| `expo-router` 58.1.1 | `react-slot`, `react-tabs` | No. Only the mobile application uses it. |

Together, `vaul` and `cmdk` install these 16:

- `react-dialog`, `react-dismissable-layer`, `react-focus-guards`, `react-focus-scope`, `react-portal` and `react-presence`
- `react-primitive`, `react-slot`, `react-compose-refs`, `react-context`, `react-id` and `utils`
- `react-use-callback-ref`, `react-use-controllable-state`, `react-use-effect-event` and `react-use-layout-effect`

They stay until Duck Bot replaces these two libraries. The versions did not change.

`asChild` stays only in native code: [`rn-modal.tsx`](../../packages/ui/src/lib/rn-modal.tsx) and the mobile gallery. This is a prop of our own React Native parts, not of Radix UI.

## Rules for the next tickets

1. Use `render`, not `asChild`, on the migrated components. Read `data-checked`, `data-pressed`, `data-active` and `data-open`, not `data-state`.
2. Give each new layer that opens over a page the `container` from `useLayerContainer()`. A new dialog also needs `DialogLayer` and `useDialogLayer`.
3. Keep `layers.tsx` and `return-focus.tsx` while Duck Bot uses `vaul`.
4. In a jsdom test, open a menu or a list with a click on its trigger. Send `pointerDown` before the click on an option, because Base UI ignores a click that did not start there.
5. Run `vp run web#e2e e2e/settings-dialog.e2e.ts` after each change to a layer. jsdom has no `inert` and no real mouse.

The [import check](../../scripts/radix-imports.test.ts) has no exceptions. It fails when code in `apps`, `packages` or `scripts` imports Radix UI, when web code uses `asChild`, or when a `package.json` contains Radix UI. #91 also deleted Accordion, Aspect Ratio, Context Menu, Hover Card, Menubar, Navigation Menu, Scroll Area and Slider, because no screen used them.

## Accessibility tree

Both libraries give this tree for `?settings=account`. Chrome hides the page behind the dialog from the tree. Neither library sets `aria-modal`.

<details>
<summary>Full tree</summary>

```text
- generic
  - region "Notifications alt+T"
  - dialog "Account"
    - navigation "Settings"
      - paragraph
        - StaticText "Settings"
      - button "Account"
      - button "Models"
      - button "Apps"
      - button "Skills"
      - button "Vault"
      - button "Computers"
      - button "Usage"
    - generic
      - sectionheader
        - heading "Account" [level=2]
        - paragraph
          - StaticText "Your sign-in and how Duck Bot shows time."
      - group "You"
        - Legend
          - StaticText "You"
        - list
          - button "Name Alex Adams"
            - StaticText "Name"
            - StaticText "Alex Adams"
          - StaticText "Email"
          - StaticText "sample@example.test"
      - group "Sign-in methods"
        - Legend
          - StaticText "Sign-in methods"
        - list
          - StaticText "Email and password"
          - paragraph
            - StaticText "sample@example.test"
          - button "Linked · Email and password" [disabled]
            - StaticText "Linked"
          - StaticText "Google"
          - button "Unavailable · Google" [disabled]
            - StaticText "Unavailable"
          - StaticText "GitHub"
          - button "Unavailable · GitHub" [disabled]
            - StaticText "Unavailable"
      - group "Preferences"
        - Legend
          - StaticText "Preferences"
        - list
          - StaticText "Time zone"
          - paragraph
            - StaticText "Routines run on this clock"
          - combobox "Time zone" [expanded=false]: UTC (GMT+0)
            - StaticText "UTC (GMT+0)"
          - StaticText "Theme"
          - paragraph
            - StaticText "Applies on web, Desktop, and phone"
          - combobox "Theme" [expanded=false]: System
            - StaticText "System"
      - group "Email"
        - Legend
          - StaticText "Email"
        - list
          - StaticText "Chief of Staff"
          - paragraph
            - StaticText "chief-of-staff.sample@duckbot.test"
      - group
        - list
          - StaticText "sample@example.test"
          - paragraph
            - StaticText "Your account email. Always allowed."
          - StaticText "Allowed senders"
          - paragraph
            - StaticText "Mail from these addresses can give your Bots work."
          - button "Add sender"
      - group
        - list
          - StaticText "Log out"
          - button "Log out"
          - StaticText "Delete account"
          - paragraph
            - StaticText "Removes all Bots and data"
          - button "Delete"
      - generic
        - group "Notifications"
          - Legend
            - StaticText "Notifications"
          - list
            - StaticText "This browser"
            - paragraph
              - StaticText "Show notifications in this browser."
            - switch "This browser" [checked=false]
        - paragraph
          - StaticText "These events apply to your account. You can change them even when notifications are off on this device."
        - group "Account events"
          - Legend
            - StaticText "Account events"
          - list
            - StaticText "Needs you"
            - paragraph
              - StaticText "Approvals, Secret requests, and Missed Runs."
            - switch "Needs you" [checked=true]
            - StaticText "Done while you were away"
            - paragraph
              - StaticText "Results from Routines and Channels."
            - switch "Done while you were away" [checked=false]
            - StaticText "Run started on a Desktop"
            - paragraph
              - StaticText "Always on. Every remote-started Run is announced on that Desktop."
            - switch "Run started on a Desktop" [checked=true, disabled]
    - button "Close"
      - StaticText "Close"
```

</details>

## Needs a person

The accessibility tree is the same in both libraries. It does not prove what a screen reader says. Do these steps on macOS with Safari, then with Chrome:

1. Sign in on the web application and open a chat with a Bot.
2. Press Command+F5 to start VoiceOver.
3. Move to `Account menu` with Tab. Press Space, select `Account`, then press Return.
4. Expect VoiceOver to say `Account`, `dialog`, and `Your sign-in and how Duck Bot shows time.`
5. Press Control+Option+Right Arrow until the end of the dialog. Expect no item from the sidebar or the chat.
6. Move to `Theme`. Press Space to open the list. Expect VoiceOver to say the selected theme.
7. Press Escape one time. Expect the list to close, and VoiceOver to say `Theme`. Settings must stay open.
8. Press Escape again. Expect Settings to close, and VoiceOver to say `Account menu`.
9. Record the macOS version, the browser and each difference in issue #24.
