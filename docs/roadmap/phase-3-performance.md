# Phase 3 proposal: Server Cost and Speed

Code check 1 January 2027

**Status:** Proposal. The owner approved the tickets on 1 January 2027. The work has not started.

**Goal:** Pages and chats open fast, and each User causes less server work.

The GitHub issues contain the full scope and the acceptance criteria of each ticket.

## Decisions

The owner made these decisions on 1 January 2027.

- Heartbeat and Dreaming pause after 30 days without User activity. One Desk item tells the User, without a push. They start again when the User returns. Routines and Triggers continue.
- Cloudflare log settings are not part of this work.
- TanStack Query stays. Duck Bot changes how it uses it.

No open decision is left in this document.

---

## M49: Lower server cost

**Result for the owner:** The Cloudflare cost for each User goes down. The User sees no change in normal use.

**Depends on:** No milestone.

**Tickets:** [#420](https://github.com/AdamAbd/duckbot/issues/420) and its sub-issues, M49-1 to M49-8.

| Area | Today | After M49 |
|---|---|---|
| Live text of a turn | SQLite stores each part and deletes it at the end. | Memory holds the parts. |
| Desktop alerts | Desktop asks for Desk every 30 seconds. | The live Desktop connection sends the event. |
| Durable Object calls | The SDK makes an extra start call. | One request for each call. |
| Heartbeat and Dreaming | Alarms can stay when they are off, and a silent Heartbeat can start Dreaming. | They run only with useful work. |
| App events | Each event wakes every Bot. | Only Bots with a matching Trigger wake. |

## M50: Fast pages and chats

**Result for the User:** The Sidebar stays in place, saved pages show immediately, and a chat shows its messages first.

**Depends on:** No milestone. [M24](./phase-3-ui.md) compares the speed with the baseline.

**Tickets:** [#438](https://github.com/AdamAbd/duckbot/issues/438) and its sub-issues, M50-1 to M50-18.

| Situation | Today | Target |
|---|---|---|
| HTTP requests from Desk to a Bot chat, without saved chat data | 21 | 6 or fewer |
| Sidebar requests on a page change | 7 | 0 while the data is fresh |
| HTTP requests after one normal turn, for each open device | 7 | 1 or fewer |
| Messages in the first load of a long chat | All | 50 |

The numbers for today come from the code. They are not time measurements.

- Each query has one shared definition and one freshness time for all Surfaces.
- Live events update the saved data. A full load occurs only after a missed or unknown event.
- Approvals, Secrets, Policy, and Delete always wait for the server.
- Duck Bot does not store query data on disk. Messages are private User content.
