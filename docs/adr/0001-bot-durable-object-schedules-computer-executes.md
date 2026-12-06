# ADR 0001: One Durable Object per Bot; Execute on Computer or Desktop

Each Bot runs inside one Cloudflare Durable Object (`BotAgent`). The Durable Object holds state, chat history, Memory, and schedules (Routine, Heartbeat, and Dreaming via `schedule()`). It also serves as the WebSocket hub for all Surfaces.

Tasks that require a terminal, a Skill script, or a Coding Agent must never run on a Worker. The Durable Object delegates those tasks to a Computer (Instabox) or a Desktop.

This split keeps every Bot always-on even when the laptop of the User sleeps. At the same time, heavy and risky execution stays isolated on a machine owned by the User.

## Consequences

- A Computer is optional. Without a Computer, a Bot can still chat, use Memory, call Apps, run Routines, and run Dreaming. Only terminal commands, Skill scripts, and Coding Agents require a Desktop or Computer.
- Duck Bot does not operate a default shell (Dynamic Workers or Cloudflare Sandbox) at operator cost. This matches the BYOK principle ([ADR 0007](./0007-byok-everything.md)).

## Considered Options

- **Run the Bot loop on Desktop (Tauri):** Rejected. The Bot stops whenever the laptop sleeps or goes offline.
- **Run the Bot loop on Computer:** Rejected. Every Bot would require a running Computer, which adds cost and wake latency after auto-pause.
