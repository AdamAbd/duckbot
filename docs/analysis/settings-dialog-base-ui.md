# Settings Dialog on Base UI: comparison with Radix UI

- **Date:** 27 December 2026
- **Ticket:** [#24](https://github.com/AdamAbd/duckbot/issues/24) (M19-4)
- **Decision:** [ADR 0014](../adr/0014-shadcn-base-ui.md)

**Result: continue the migration.** No problem stops it. The Settings Modal uses the Base UI Dialog, and it looks and works the same. Focus return is better than before. Follow the [three rules](#rules-for-the-next-tickets) while the two libraries are together in the application. A person must still [listen with VoiceOver](#needs-a-person).

## What was compared

| Library | Version in the code | Newest version on 27 December 2026 |
|---|---|---|
| Radix UI (`radix-ui`) | 1.9.0, with `@radix-ui/react-dialog` 1.3.5 | 1.10.1 |
| Base UI (`@base-ui/react`) | 1.9.0 | 1.10.0 |

All values are from the versions in the code, except where the text says something else. The Base UI version of Settings also passes all its tests with the newest versions. The code does not use them yet.

Both sides ran the same steps in the web application, in headless Chrome on Linux at 1440 × 900. Only the import in `settings-modal.web.tsx` was different. The steps used real keys and mouse presses. The wheel check sent the event from a script.

## Results

| Subject | Radix UI | Base UI |
|---|---|---|
| Look | Reference | Same size, position, radius, shadow and color. 35 of 1,296,000 pixels are different, by at most 27 of 255 levels. |
| First focus | First control in Settings | Same |
| Tab and Shift+Tab | Stay in Settings | Same |
| Focus after a menu, list or dialog above Settings closes | Stays in Settings | Goes to the page behind. The [shared layer](#how-the-two-libraries-work-together) corrects this. |
| Focus return to the `Account menu` button | Lost: goes to `<body>` | Goes to the button (needs the shared layer) |
| Focus return to `More apps` in Bot Panel | Lost: goes to `<body>` | Goes to the button |
| Form reset | A reset button gives the first values. A closed dialog starts again. | Same |
| Escape with a menu, list or dialog above | Closes only the top layer | Closes both layers. The shared layer corrects this. |
| Press outside a menu or list | Closes only the menu or list | Closes both layers. The shared layer corrects this. |
| Settings above Bot Panel | Works | The panel keeps the focus, and a press in Settings closes the panel. The shared layer corrects this. |
| Hydration | No error or warning | Same |
| Accessibility tree | Reference | Same roles, names, description, order and hidden page |

Each problem that the shared layer corrects occurred in the browser with this layer off. All five browser tests fail without it. With the Radix UI Dialog, three of the five tests pass. The other two fail only at the focus return.

Hydration has two checks: a page that opens with `?settings=account`, and a dialog that is open on the first render in the gallery test. Neither library puts an open dialog in the server HTML.

## Bundle size

Minified JavaScript of the web client, gzip level 9:

| Build | Raw bytes | Gzip bytes |
|---|---|---|
| All dialogs on Radix UI | 2,449,361 | 708,465 |
| Settings on Base UI, other dialogs on Radix UI | 2,505,786 | 727,114 |
| Difference | +56,425 | +18,649 |

The application contains both libraries now, so it is larger. The parts of one dialog, without React, are 15.6 KB gzip in Radix UI and 23.9 KB in Base UI. Other Base UI components share a part of this code, so the next components can add less. [#91](https://github.com/AdamAbd/duckbot/issues/91) records the size after the migration.

## How the two libraries work together

Each library keeps its own list of open layers. Neither library knows that the other one is on top. [`radix-layers.ts`](../../packages/ui/src/lib/radix-layers.ts) uses the order of the layers in the page:

- **A Radix UI layer above Settings:** Settings ignores the Escape key and the press that close that layer.
- **A Radix UI layer below Settings:** it becomes `inert`. Its handlers for Escape, presses and the wheel do not run until Settings closes.
- **Focus on the page behind:** it goes back to the last control in Settings.

## Rules for the next tickets

1. Replace `dialog.web.tsx` with [`base-dialog.tsx`](../../packages/ui/src/components/ui/base-dialog.tsx) in [#88](https://github.com/AdamAbd/duckbot/issues/88). Add the parts that Settings does not use: Trigger, Close, Header and Footer.
2. Keep `radix-layers.ts` while a Radix UI layer can open above or below a Base UI dialog. Drawer and Command install Radix UI themselves, so check them before you delete the file.
3. Run `vp run web#e2e e2e/settings-dialog.e2e.ts` after each component. jsdom cannot find these problems, because it has no `inert` and no real mouse.

The [import check](../../scripts/radix-imports.test.ts) permits `radix-ui` only in the 35 components that still use it. Remove a name from its list when you migrate that component.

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
