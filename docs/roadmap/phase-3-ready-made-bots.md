# Phase 3 proposal: Ready-made Bots

[Ready-made Bots flowchart in Figma](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2449-158501) · Research 25 December 2026

**Status:** The owner approved the layout on 25 December 2026. It is in the Figma library section `Shared Bots` and in lanes 12.16 and 12.17. Case 12.16 shows the problems. The milestone is still a proposal. No Development Plan board exists yet. The work has not started.

**Goal:** The User finds a Bot for a task and adds it in less than one minute.

[harness.md](../architecture/harness.md) has the rules of the page. This document has the work.

## Current behavior

The User makes each Bot. The app has no catalog.

## Decisions

The owner made these decisions on 25 December 2026.

- `Ready-made Bots` is a tab in the `Bots` group of Settings. It replaces `Browse` in `All Bots`.
- The first release has only official Bots. Duck Bot makes and tests each one.
- The page has three picture cards in `Start here`, then one section for each topic.
- The page shows no ranking and no number of installs.

## Open decision

| ID | Question | Options | Blocks |
|---|---|---|---|
| OD-19.2 | Which Bots are in the first catalog? The names in the screens are examples. | A: the nine Bots in the screens (recommended). B: a different list from the owner | M46 |

---

## M46: Ready-made Bots

**Result for the User:** The User reads what a Bot can do, adds it, and starts a chat.

**Depends on:** The new Settings layout from [M23](./phase-3-ui.md), the copy rules from [M28](./phase-3-expansion.md#m28-shared-bots), and OD-19.2.

**Scope**

| Area | Work |
|---|---|
| Catalog | Save each Bot as a fixed version with a name, a picture, a topic, instructions, Skills, Routines, and Apps |
| Details | Show example questions, Apps (`Needed` or `Optional`), limits, Skills, and Routines before the User adds the Bot |
| Add | Create a copy with the rules of M28. The User can change the name. The App sign-in can wait |
| Added | The card shows `Open chat`. A second click never makes a second copy without a question |
| Search | Words match the name, the topic, and the Apps. Search stays inside Duck Bot |
| Update | Use the update of M28. The User sees the changes and decides |
| Skills | Use only Skills that passed the safety checks in [M45](./phase-3-skills.md) |

**Not in scope:** Bots from other people in this catalog, payments, ratings, and reviews. A User can still share a Bot with a link ([M28](./phase-3-expansion.md#m28-shared-bots)).

**Acceptance**

- [ ] The catalog, the details, search, and `Add` work on web, Desktop, and mobile.
- [ ] A new copy has the Policy `Ask for changes`, and all its Routines are off.
- [ ] A Bot without its needed App tells the User what to connect. It does not fail without a reason.
- [ ] A test for each Bot runs its example questions before each release of the catalog.
- [ ] If the catalog does not load, the page offers `Try again`. Bots that the User has continue to work.

## Evidence limits

- The [Grok Bot Marketplace](https://grok.com/marketplace) is the reference for the topics and the details page. We read the public pages only.
- No ready-made Bot exists yet. The screens use examples.
