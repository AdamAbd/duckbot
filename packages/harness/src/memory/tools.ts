import { z } from "zod";
import type { HarnessTool } from "../tools/types";
import type { MemoryStore } from "./memory-store";

/**
 * `remember` (harness.md §3): the Bot writes Long-term Memory when the User asks it to remember
 * something. Action Class `read`: it changes only Duck Bot's own Memory (never an App account),
 * and every change has one-click undo in the Memory Changelog.
 */

const RememberInput = z.object({
  content: z
    .string()
    .trim()
    .min(1)
    .max(4000)
    .describe("One durable fact in plain words, for example 'Prefers short replies'"),
});

export function memoryTools(store: MemoryStore): HarnessTool[] {
  const remember: HarnessTool<z.infer<typeof RememberInput>> = {
    name: "remember",
    description:
      "Save one durable fact about the User or their work to Long-term Memory when they ask you to remember it. Never save keys, tokens, or passwords.",
    source: "builtin",
    inputSchema: RememberInput,
    actionClass: "read",
    label: () => "Saving to memory",
    execute: async (input, ctx) => {
      const scoped = store.withRedaction((t) => ctx.ledger.redact(t));
      const added = await scoped.addMemory(input.content, "remember", "The User asked to remember this");
      return added ? { status: "saved", id: added.entry.id } : { status: "already-known" };
    },
  };
  return [remember];
}
