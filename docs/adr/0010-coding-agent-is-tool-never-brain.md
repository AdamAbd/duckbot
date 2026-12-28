# ADR 0010: Coding Agent Is a Tool, Never a Bot Brain

- **Status** — [ADR 0012](./0012-interactive-agent-brain.md) supersedes the direct chat restriction. The original decision follows.
- **Date:** 2026-12-08

A Bot Brain is always a **Model** accessed through a User-owned BYOK Key ([ADR 0007](./0007-byok-everything.md)). A Coding Agent (Claude Code, Codex, or Antigravity `agy`) is strictly a **tool** delegated by a Bot. It is never a Bot Brain.

Two constraints force this boundary:

1. **Vendor Terms of Service:** Anthropic, OpenAI, and Google Antigravity Terms §6 prohibit raw Model proxying. Running a Coding Agent as a main chat Brain violates those terms ([analysis](../analysis/scheduled-coding-agents.md)).
2. **Always-on cloud architecture:** A Bot lives in a Cloudflare Durable Object ([ADR 0001](./0001-bot-durable-object-schedules-computer-executes.md)). Using a local Coding Agent as a Brain would break chat, Routines, Heartbeats, and Dreaming whenever the User's laptop sleeps.

## Consequences

- First-run onboarding requires a Model BYOK Key in chat before the Chief of Staff can think. There is no Coding Agent fallback branch during sign-up.
- Composer `@` mentions target Bots and Apps only. `@` also lists the files of the message, but a File Name is not a mention. Users invoke Coding Agents by asking a Bot (such as Code Bot) to delegate a coding task. Direct Coding Agent `@` triggers are not supported.
- All Coding Agent Runs remain bounded by [ADR 0005](./0005-scheduled-coding-agents-cloud-scheduler.md) and [bridge.md](../architecture/bridge.md).
