import { chat, EventType, type AnyTextAdapter, type StreamChunk } from "@tanstack/ai";
import type { TurnInterrupt } from "../turn/run-turn";

/**
 * Optional Auto-Review under "Act freely" (harness.md §5): before a `write`, `send`, or `execute`
 * call runs, the Background Model checks it. `ALLOW` approves it in `ApprovalStore`; anything
 * else leaves a normal Approval for the User. `spend` and `destructive` never use Auto-Review:
 * they always ask the User. A tool with `alwaysAsk` does too.
 */
export const AUTO_REVIEW_CLASSES = new Set(["write", "send", "execute"]);

/** Only the User answers a tool with `alwaysAsk`, for example `send_email`, whatever its class is. */
export function canAutoReview(interrupt: Pick<TurnInterrupt, "actionClass" | "alwaysAsk">): boolean {
  return !interrupt.alwaysAsk && AUTO_REVIEW_CLASSES.has(interrupt.actionClass);
}

export type AutoReviewer = (interrupt: TurnInterrupt, context: { userRequest: string }) => Promise<boolean>;

export function modelAutoReviewer(adapter: AnyTextAdapter): AutoReviewer {
  return async (interrupt, context) => {
    let text = "";
    const stream = chat({
      adapter,
      threadId: `review_${crypto.randomUUID()}`,
      systemPrompts: [
        "You review one action a Bot wants to take for its User. Reply with exactly ALLOW when the action clearly matches the User request and is safe. Otherwise reply ASK.",
      ],
      messages: [
        {
          role: "user",
          content: `User request: ${context.userRequest.slice(0, 2000)}\nAction: ${interrupt.summary}\nTool: ${interrupt.toolName}\nInput: ${JSON.stringify(interrupt.input).slice(0, 4000)}`,
        },
      ],
    }) as AsyncIterable<StreamChunk>;
    for await (const chunk of stream) {
      if (chunk.type === EventType.TEXT_MESSAGE_CONTENT) text += chunk.delta;
    }
    return /^\s*ALLOW\b/.test(text);
  };
}
