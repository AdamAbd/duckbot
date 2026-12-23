# ADR 0011: Chat Components from shadcn AI Elements with TanStack AI

- **Status:** Accepted
- **Date:** 2026-12-10
- **Changed by:** [ADR 0014](./0014-shadcn-base-ui.md) replaces the Radix base (`radix-rhea`) with Base UI (`base-rhea`).

Duck Bot builds its chat components from the shadcn/ui [AI Elements](https://ui.shadcn.com/docs/ai-elements) patterns (Radix base, `radix-rhea` chat style). Duck Bot does not use the old `elements.ai-sdk.dev` registry. That registry is deprecated, and it adds `ai`, `@ai-sdk/react`, streamdown, and shiki as dependencies.

The new patterns are copy-in compositions of shadcn components. Their primitives (`Message`, `Bubble`, `Trace`, `Message Scroller`, `Attachment`, `Code Block`) have no AI SDK imports. The AI SDK appears only in the example glue code. Duck Bot replaces that glue with a small mapping layer from TanStack AI (`@tanstack/ai-react/ui`, `useChat`) to the component props.

| Decision | Patterns |
|---|---|
| **Adopt as is** | Message, Bubble, Message Scroller, Trace, Code Block, Attachment, Suggestion, Sources, Plan, Task, Queue, Checkpoint, Chain of Thought |
| **Adapt** | Tool (TanStack tool state to Trace status), Reasoning (`thinking` parts), Confirmation (layout only, driven by `ApprovalStore`), Context (TanStack token usage, no money), Subagent (TanStack `SubagentPart`) |
| **Skip** | Prompt Input (the Tiptap Composer is locked), the model selector in the Composer, old Conversation, old Message Response (streamdown), and every pattern that overlaps OpenUI Generative UI |

> Pattern names such as `Confirmation`, `Task`, `Queue`, `Context`, and `Subagent` are upstream component names. They are not Duck Bot Technical Names. UI copy and docs use [GLOSSARY.md](../../GLOSSARY.md) terms (for example, Approval, not Confirmation).

## Consequences

- **Approvals come from the server only.** An Approval card renders from server `ApprovalStore` and from `useChat` `interrupts` ([ADR 0002](./0002-agents-sdk-host-tanstack-ai-loop.md)). The client never treats a tool part or a local click as approved. Developers must not copy the shadcn Tool or Confirmation examples that approve from the tool part.
- **One look on every platform.** Each chat component in `packages/ui` has a `.web.tsx` file (shadcn) and a `.native.tsx` file (React Native Reusables and Uniwind) ([ADR 0004](./0004-shared-ui-platform-files.md)). Both files must use the same names, props, states, and look. The Composer stays the only Expo DOM exception.
- **Markdown stays the same.** Bot text renders with `@tanstack/markdown/react` and `shadcn/typeset` inside `BubbleContent`. Duck Bot does not add streamdown, shiki, katex, or mermaid.
- **Suggestion Chips stay at three.** The Suggestion pattern shows a maximum of three chips, with no scroll row.
- **Copied code belongs to Duck Bot.** Developers record the shadcn commit for each copied pattern and check it again when TanStack AI or shadcn changes.
- **Version risk is closed.** A validation test on 2026-12-10 compiled real shadcn files against `@tanstack/ai` 1.12.0 and 1.13.1 with zero type errors. See [chat.md](../architecture/chat.md#implementation-notes) for the mapping rules and the test results.
- **Chat UX** rules (bubbles, Worked Trace, steer, Stop) live in [chat.md](../architecture/chat.md).
