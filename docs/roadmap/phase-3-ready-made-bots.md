# Phase 3 proposal: Ready-made Bots

[Ready-made Bots flowchart in Figma](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-937053) · Research 25 December 2026

**Status:** The owner approved the layout on 25 December 2026. It is in the Figma library section `Shared Bots` and in lanes 20.01 and 20.05. Case 20.01 shows the problems. The milestone is still a proposal. No Development Plan board exists yet. Admin supports publication. Settings shows the published versions.

**Goal:** The User finds a Bot for a task and adds it in less than one minute.

[harness.md](../architecture/harness.md) has the rules of the page. This document has the work.

## Current behavior

The owner can publish fixed versions in Admin. Users can add a copy or make a Bot in Settings.

## Decisions

The owner made these decisions on 25 December 2026.

- One tab, `Bots`, has the catalog and the Bots of the User. It replaces the two tabs `All Bots` and `Ready-made Bots`.
- The tab opens the catalog. The button at the top right, for example `Your 4 Bots`, opens the Bots of the User. Apps and Skills use the same layout.
- The first release has only official Bots. Duck Bot makes and tests each one.
- The page has three picture cards in `Start here`, then one section for each topic.
- The page shows no ranking and no number of installs.
- The owner edits, tests, and publishes the Bots in [Admin](./phase-3-admin.md) (M48).

## First catalog

The owner selected these nine Bots on 25 December 2026 (OD-19.2).

| Place | Bot | What it does |
|---|---|---|
| `Start here` | Inbox Helper | Sorts email and drafts replies |
| `Start here` | Code Reviewer | Reads pull requests and finds bugs |
| `Start here` | Researcher | Finds sources and checks facts |
| `Email and calendar` | Meeting Prep | Sums up people and past emails |
| `Email and calendar` | Trip Planner | Plans trips around the calendar |
| `Code` | Bug Finder | Repeats bugs and writes the steps |
| `Code` | Release Notes | Turns merged work into notes |
| `Home and money` | Invoice Helper | Finds invoices and lists due dates |
| `Home and money` | Meal Planner | Plans meals and a shopping list |

The instructions, Skills, Routines, and Apps of each Bot are part of M46. The screens show these parts only for Inbox Helper, as an example.

No open decision is left in this document.

---

## M46: Ready-made Bots

**Result for the User:** The User reads what a Bot can do, adds it, and starts a chat.

**Depends on:** The new Settings layout from [M23](./phase-3-ui.md), the copy rules from [M28](./phase-3-expansion.md#m28-shared-bots), and the safety checks from [M45](./phase-3-skills.md).

**Scope**

| Area | Work |
|---|---|
| Catalog | Save each Bot as a fixed version with a name, a picture, a topic, instructions, Skills, Routines, and Apps |
| Bots | Write and test the nine Bots in [First catalog](#first-catalog) |
| Details | Show example questions, Apps (`Needed` or `Optional`), limits, Skills, and Routines before the User adds the Bot |
| Add | Create a copy with the rules of M28, which include the [App permission](./phase-3-expansion.md#app-permission-for-copies). The User can change the name. The App sign-in can wait |
| Added | The card shows `Open chat`. A second click never makes a second copy without a question |
| Search | Words match the name, the topic, and the Apps. Search stays inside Duck Bot |
| Update | Use the update of M28. The User sees the changes and decides |
| Skills | Use only Skills that passed the safety checks in [M45](./phase-3-skills.md) |

**Not in scope:** Bots from other people in this catalog, payments, ratings, and reviews. A User can still share a Bot with a link ([M28](./phase-3-expansion.md#m28-shared-bots)).

**Acceptance**

- [ ] The catalog, the details, search, and `Add` work on web, Desktop, and mobile.
- [ ] A new copy has the Policy `Ask for changes`. All its Routines, Apps, and custom MCP servers are off until the User permits them.
- [ ] A Bot without its needed App tells the User what to connect. It does not fail without a reason.
- [ ] A test for each Bot runs its example questions before each release of the catalog.
- [ ] If the catalog does not load, the page offers `Try again`. Bots that the User has continue to work.

## Evidence limits

- The [Grok Bot Marketplace](https://grok.com/marketplace) is the reference for the topics and the details page. We read the public pages only.
- No ready-made Bot exists yet. The names are final, but the details in the screens are examples.
