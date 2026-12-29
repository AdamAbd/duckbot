# Phase 3 proposal: Notifications

[Notifications flowchart in Figma](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180835) · Code check 24 December 2026

**Status:** The owner approved the layout and the new functions on 24 December 2026. The layout is in the Figma library and in lanes 13.02 to 13.06. The milestone is still a proposal. No Development Plan board exists yet.

These parts are in the code:

- The tab, the three cards, and the notices of the current device (#219).
- The device list (#232).
- The Desktop alerts (#223).
- The push of results (#228).
- Quiet hours and `Send a test` (#237).

**Goal:** The User selects what to hear about, on which device, and when.

[harness.md](../architecture/harness.md#notifications) has the rules of the page. This document has the work.

## Current behavior

| Area | Today |
|---|---|
| Place | The tab `Notifications` in the group `You` on web, Desktop, and mobile (#219). |
| Events | Three cards: `Needs you` (default), `Everything`, and `Nothing` (#219). `Everything` sends Web Push and Android push for Routine results and Channel replies (#228). |
| Devices | One list with a switch for each browser, Desktop, and phone (#232). |
| Desktop switch | Saved on the server (#232). The Desktop reads it before each alert (#223). |
| Desktop alerts | On every page, one for each item. A click opens the card in Desk (#223). |
| Test | `Send a test` sends one notification to each device that is on (#237). |
| Quiet hours | One range for all Bots (#237). The Heartbeat of each Bot has its own. |

## Decisions

The owner made these decisions on 24 December 2026.

- `Notifications` is a tab in the `You` group.
- Three picture cards replace the two event switches.
- The device list, `Send a test`, and quiet hours for all Bots are in scope.

---

## M43: Notifications tab

**Depends on:** The new Settings layout and the Time zone in `General` from [M23](./phase-3-ui.md). The session list in [M41](./phase-3-account.md) can supply the device names. iPhone notifications need [M26](./phase-3-expansion.md).

**Scope**

- Add the tab to the Settings Modal and to the mobile list. Open old `?settings=account#notifications` links in the new tab. Done in #219.
- Map the cards to the two saved values. `Needs you` = on and off. `Everything` = on and on. `Nothing` = off and off. No data change is necessary for these three.
- A User can have `Needs you` off and `Done while you were away` on. Change this pair to `Everything`, because the User wants at least the results. Done in #219 at each read, without a migration.
- Save a name and an on or off state for each device on the server. Move the Desktop switch from local storage to the server. Done in #232.
- When the User turns a device off, keep its subscription, so that another device can turn it on again. A blocked device can change only on that device. Done in #232.
- Send Web Push and Android push for Routine results and Channel replies when `Everything` is on. Done in #228, with two new notification kinds.
- A server has no screen. Its `Run started` alert goes to the phone and web, and it obeys the cards, the device switches, and quiet hours.
- `Send a test` uses the same send path as a real notification. Limit how often a User can send it. Done in #237: 5 tests in 10 minutes.
- Save one quiet time range for the User. Check it on the server before each send. Use the Time zone from General, also when the clock changes. Done in #237.
- Items from quiet hours stay in Desk. Do not send them as one group in the morning. Done in #237.

**Not in scope:** Different choices for each device or each Bot, sounds, and a morning summary.

**Acceptance**

- [ ] The three cards send the correct notification kinds on web, Desktop, and Android.
- [ ] A phone that is turned off on the web gets no notification. It gets them again after the User turns it on from the web.
- [x] During quiet hours, an Approval appears in Desk and no device gets a notification.
- [x] A range that crosses midnight and a change of the clock both work.
- [x] A remote-started Run always shows on its Desktop. A server is the exception.
- [ ] A test arrives on each device that is on, also during quiet hours.
- [x] A blocked browser shows the notice, and its switch does not change.
- [x] A failed save returns to the last choice.
