# Duck Bot Glossary

Duck Bot is an always-on AI platform. Each User owns one or more Bots that work proactively on web, desktop, and mobile.

All documentation in this repository follows **ASD-STE100 (Simplified Technical English)**. Use the exact **Technical Names** defined below. Do not use the terms listed under *Do not use*.

## User

**User**
One person with one Duck Bot account. Accounts are never shared. All Bots, BYOK Keys, and Coding Agent logins inside an account belong to that person.
*Do not use*: Account, Member, Workspace, Team

## Bot and Brain

**Bot**
An AI assistant owned by a User. Each Bot has its own persona, Memory, Skills, Routines, and Policy.
*Do not use*: Agent, assistant

**Chief of Staff**
The first and default Bot for each User. The Chief of Staff manages work proactively for the User.
*Do not use*: main bot, default agent

**Brain**
The reasoning component that a Bot uses during one work turn. A Brain is either a Model or a Coding Agent.
*Do not use*: Engine, LLM

**Model**
A language model from an AI provider that Duck Bot accesses with a BYOK Key owned by the User.
*Do not use*: LLM, provider

**Coding Agent**
An official coding agent program from a vendor (Claude Code, Codex, or agy). Duck Bot runs the unmodified binary with the login or BYOK Key of the User on a Desktop or Computer.
*Do not use*: Engine, agent, CLI

**BYOK Key**
An API key owned by the User for a third-party service (Model provider, Composio, Instabox, or Infisical).
*Do not use*: API token, credential

## Interaction

**Surface**
A place where the User interacts with a Bot: web, desktop, mobile, messaging app, or email.
*Do not use*: Channel (for this concept), touchpoint, inbox, interface

**Group**
A synchronous conversation between one User and multiple Bots, led by one lead Bot.
*Do not use*: Group chat, room, party

**Channel**
An asynchronous Slack-style topic space where Bots post work results as Threads for the User to follow.
*Do not use*: Room, space, board

**Thread**
One topic inside a Channel. A Thread contains an opening post and its replies.
*Do not use*: Conversation, topic, post

**Desk**
The single feed that collects proactive Bot work results, pending Approvals, and Missed Runs for the User.
*Do not use*: Inbox, feed, notifications

## Execution Locations

**Desktop**
The Duck Bot application on the computer of the User. After Pairing, the Desktop can run local Coding Agents on command from any Surface.
*Do not use*: Host, local agent, connector

**Computer**
A cloud machine owned by the User (initially Instabox). Bots run terminal commands, Skill scripts, and Coding Agents on a Computer.
*Do not use*: Sandbox, box, VM

**Pairing**
The binding of one Desktop to one User so that the platform trusts the Desktop to accept commands.
*Do not use*: Linking, connect

## Capabilities

**App**
A third-party application connected through Composio. A Bot operates an App through APIs instead of a browser.
*Do not use*: Integration, connector, toolkit

**Skill**
An instruction package (with optional supporting files) installed from GitHub or `skills.sh`. The User can invoke a Skill with `$`.
*Do not use*: Plugin, command, prompt template

**Task**
A work unit with a status, one assigned Bot, an origin (User, Routine, or another Bot), and optional dependencies.
*Do not use*: Todo, ticket, job, open item

## Memory

**Memory**
All information that a Bot remembers about the User. Memory consists of Profile, Activity Log, and Long-term Memory.
*Do not use*: Context, knowledge

**Profile**
Stable preferences and facts about the User that the Bot always loads.
*Do not use*: Persona, user settings

**Activity Log**
A chronological record of what a Bot did and observed during one day.
*Do not use*: Daily notes, history, transcript

**Long-term Memory**
Durable facts and insights that a Bot recalls when they are relevant.
*Do not use*: MEMORY.md, knowledge base

**Dreaming**
A daily review by a Bot of its Activity Log. Dreaming adds, updates, or deletes entries in Long-term Memory.
*Do not use*: Consolidation, reflection, summarization

**Memory Changelog**
The complete record of every change to Long-term Memory. The User can inspect and revert each entry.
*Do not use*: Memory history, revisions

## Proactivity

**Routine**
A scheduled work item owned by a Bot. A Routine runs according to the local clock of the User.
*Do not use*: Cron, scheduled task, job

**Trigger**
An external signal (for example, an update in an App) that wakes a Bot to act.
*Do not use*: Event, hook, webhook

**Heartbeat**
A periodic review by a Bot of the current state of the User. During a Heartbeat, the Bot decides whether action is necessary.
*Do not use*: Check-in, polling, watch

**Run**
One execution of a Routine, Trigger, or Heartbeat.
*Do not use*: Execution, job, invocation

**Missed Run**
A Routine Run that did not start because neither a Desktop nor a Computer was available.
*Do not use*: Failed run, skipped run

**Catch-up**
A per-Routine rule that controls what happens to a Missed Run. The system either runs the Routine once when an executor returns, or skips it.
*Do not use*: Retry, backfill

## Permissions

**Action Class**
The risk category of a Bot action: `read`, `write`, `send`, `spend`, `destructive`, or `execute`.
*Do not use*: Scope, permission level

**Policy**
An `Allow`, `Ask`, or `Deny` rule for each Action Class on one Bot.
*Do not use*: Rule, setting, preset

**Approval**
A permission request from a Bot to the User for one specific action whose Policy is `Ask`.
*Do not use*: Confirmation, prompt, permission request

**Vault**
The storage system for Secrets owned by the User. Vault supports a built-in encrypted backend and Infisical (including Agent Vault proxy). A Bot never sees Secret values.
*Do not use*: Keychain, secrets manager, credentials store

**Secret**
A confidential value (key, token, or password) injected into an action at runtime without entering Bot chat prompts.
*Do not use*: Credential, env var
