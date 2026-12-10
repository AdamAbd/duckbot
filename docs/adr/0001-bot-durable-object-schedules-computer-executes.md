# ADR 0001: One Durable Object per Bot; Execute on Computer or Desktop

- **Status:** Accepted
- **Date:** 2026-12-06

Each Bot runs inside one Cloudflare Durable Object (`BotAgent`). The Durable Object holds state, chat data, Memory, and schedules (Routine, Heartbeat, and Dreaming via `schedule()`). It also serves as the WebSocket hub for all Surfaces.

Work that requires a terminal, a Skill script, or a Coding Agent must never run on a Worker. The Durable Object delegates that work to a Computer (Instabox) or a Desktop.

This split keeps every Bot always-on even when the laptop of the User sleeps. At the same time, heavy and risky work stays isolated on a machine owned by the User.

## Consequences

- A Computer is optional. Without a Computer, a Bot still chats, uses Memory, calls Apps, runs Routines, and runs Dreaming. Only terminal commands, Skill scripts, and Coding Agents require a Desktop or Computer.
- Duck Bot does not operate a default shell (Dynamic Workers or Cloudflare Sandbox) at operator cost. This matches the BYOK principle ([ADR 0007](./0007-byok-everything.md)).

## Considered Options

- **Run the Bot loop on Desktop (Tauri):** Duck Bot rejects this option because the Bot stops whenever the laptop sleeps or goes offline.
- **Run the Bot loop on Computer:** Duck Bot rejects this option because every Bot would need a running Computer, adding cost and wake latency.
