# Chat UX and Chat Components

This document defines how a chat with a Bot looks and behaves. The same rules apply in a 1:1 chat, a Group, a Channel, and the Thread Panel. Chat components come from shadcn AI Elements with TanStack AI ([ADR 0011](../adr/0011-chat-components-shadcn-ai-elements.md)).

Decided on 2026-12-10. Figma reference: section `Duck Bot Flowchart` on `Duck Bot Page`, lanes `B`, `C`, `I`, and `L`.

## Messages

- Bot replies are grey bubbles. User messages are dark bubbles.
- A tool call separates the progress update and the result into two Bot bubbles. Both share one Worked Trace.
- Groups and Channels add a small header (Bot avatar, name, and time) above a Bot bubble. The bubble style does not change.
- Bot text renders with `@tanstack/markdown/react` and `shadcn/typeset` inside `BubbleContent`.

## Worked Trace

Each Bot work turn has exactly one **Worked Trace** row ([GLOSSARY.md](../../GLOSSARY.md)).
For a Coding Agent, this row shows the agent name and elapsed time.
Open it to see Bot steps, agent steps, and the latest output or file changes.
Approvals stay outside the row.

| Turn state | What the row shows |
|---|---|
| Working | The name of the current step and the elapsed time (for example, `Checking Gmail · 12s`). The row never shows thinking text |
| Done | One folded row: `Worked for 1m 12s`. A click opens it and shows the steps as plain sentences |
| Stopped | One folded row that says the User stopped the turn |
| Routine result | The same folded row above the result |

- Failures, Approvals, and questions from the Bot never fold. They stay visible in the thread after the turn ends.
- When a step fails, the folded row keeps its error badge (for example, `1 failed`), and the failure stays visible below it.
- The Worked Trace replaces the separate "is writing…" status line. Delegated work appears as steps in the same row. The Handoff Card does not change.
- Simple Mode shows the steps as sentences only.
- Advanced Mode can open a step to show its input and output (Tool pattern). It also shows the thinking text of the Bot between the steps (Reasoning pattern). The thinking text shows only in the open Worked Trace, never in the working row.

## New Chat

A new chat has no special empty layout. It is a normal thread, and the Composer stays at the bottom.

- **1:1 chat:** The thread starts with a short introduction from the Bot. Up to three Suggestion Chips show below that bubble.
- **Group:** Each Bot in the Group posts one short introduction. The Suggestion Chips show below the last introduction only.
- **Channel:** The first post is a welcome from Chief of Staff. The other Bots post their introductions as replies in the thread of that post.
- The first message from the User appears below the introduction. The Suggestion Chips go away, and nothing else moves.
- Introduction messages have no message actions.

## Sending While the Bot Works

- A message that the User sends while the Bot works steers the current turn. The Bot reads it before its next step.
- The message shows `Waiting…` under the bubble until the Bot reads it.
- Duck Bot has no queue and no queue setting.

## Composer

- While the Bot works, a round, neutral Stop icon button replaces Send in the same place.
- The Composer stays the Tiptap Composer ([harness.md](./harness.md#composer)). Duck Bot does not use the AI Elements Prompt Input and has no model selector in the Composer.

## Message Actions

- Bot replies have two actions: `Copy` and `Retry`.
- `Retry` replaces the earlier reply. The thread does not keep the earlier attempt.
- The User can edit only their last message (`↑` in the Composer or the edit action on that message).

## Other Designed States

These states have Figma screens. Each one uses the components in [ADR 0011](../adr/0011-chat-components-shadcn-ai-elements.md).

- **Approval during a Turn**. Show one inline card. Dock it above the Composer only when the card leaves the visible area.
- **Question from the Bot:** The question attaches to the Composer, and the User answers there.
- **Scroll position:** Chat opens at the latest message. New text stays above the Composer until the User scrolls up.
- **Jump button:** When the User scrolls up, a button shows `New reply` or `Needs you`.
- **Error in the thread:** One error card with one button.
- **Connection lost:** A notice shows after a short delay, not on the first dropped frame.
- **Attachments**. The User can attach up to four files. Each file can contain up to 5 MiB. The Composer accepts text, Markdown, CSV, JSON, PDF, PNG, JPEG, and WebP files. Wait for all uploads before you send the message. Retry or remove each failed upload. The message stores file references. The Bot reads the files from R2 for the current Turn. The Bot uses the first 32,000 characters of each text file.
- **Dividers:** System dividers (for example, a day) and a `New since you left` divider.
- **Plan before a large job:** The Bot shows its plan (Plan pattern) before it starts.
- **Sources:** A row of source chips under the reply (Sources pattern).

## Contacts Panel Rows

- Rows have no status dots.
- Rows keep the numeric unread badge.
- The description line shows the status in plain words: needs an Approval, the current step, failed, or the last message.

## Implementation Notes

A validation test ran on 2026-12-10 on Instabox box `coba`. It used `@tanstack/ai` 1.12.0 and 1.13.1, `@tanstack/ai-client` 1.5.0, `@tanstack/ai-react` 1.4.0, `@shadcn/helpers` 0.3.0, and real shadcn `Message`, `Bubble`, and `Trace` files. Result: `tsc` 0 errors, Vitest 7 of 7 passed.

### Test Helpers

- `@shadcn/helpers/tanstack-ai` 0.3.0 declares peer dependencies on `@tanstack/ai` 0.40. It has zero runtime imports from that package and works on 1.12 and 1.13.
- Use it only for development, demos, and Storybook replay. It must not be a production dependency.
- Allow the peer range with a pnpm override. The `overrides` field with the `:peer` selector needs pnpm 12.28 or later. Older pnpm 12 versions need `peerDependencyRules.allowedVersions`.
- Always pass `threadId` to `useChat`. TanStack AI requires it since 1.0.
- The helper writer does not support approval or interrupt events. For those tests, use a thin local `ConnectConnectionAdapter`.
- Unit tests keep using `fakeText()` from `@tanstack/ai/testing`.

### Approvals and Interrupts

- Server tools without `approvalSchema` emit interrupts with `kind: "server-tool-approval"`. Client tools emit `kind: "tool-approval"`. Server tools with `approvalSchema` emit `kind: "generic"`. The Approval filter must accept all three kinds.
- The Duck Bot WebSocket adapter must pass `runId`, `parentRunId`, and `resume` into the server `chat()` call.
  - Without `runId`, the interrupt becomes `generic` with `canResolve: false`.
  - Without `parentRunId`, resume fails with `InterruptResumeValidationError`.
- A click on `Approve` calls `resolveInterrupt`. The card shows "Approved" only after server `ApprovalStore` confirms the decision.

### Rendering Parts

- `createChatUI` automatic parts look up only `toolsComponents[part.name]`. It has no wildcard, so dynamic tools (MCP and Composio) render nothing.
- Use the `<UI.Message>` render-prop form instead. An unknown tool must fall back to a Trace line.
- The new shadcn `Message` uses `align: "start" | "end"`.
- `Bubble` wraps text in `BubbleContent`.
- TanStack AI text parts use `content`, thinking parts use `type: "thinking"`, and each `tool-call` part joins its `tool-result` part by `toolCallId`.

### Tool State to Trace Status

`TraceLine` status accepts `running`, `error`, and `pending`. No status means done.

| TanStack AI state | `TraceLine` status |
|---|---|
| `awaiting-input`, `input-streaming`, `input-complete` | `running` |
| `approval-requested` | `pending` |
| `approval-responded` | `running` |
| `complete` | none (done) |
| `error`, or a result with `state: "error"` | `error` |
| Result with `outcome: "denied"` | Denied line (not done) |
| Result with `outcome: "cancelled"` | Stopped line (not done) |

A cancelled tool result must never map to "output available".
