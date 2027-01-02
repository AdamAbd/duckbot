import type { ModelMessage } from "@tanstack/ai";
import {
  clearToolResults,
  composeStrategies,
  evictOldest,
  withCompaction,
  type CompactionInfo,
  type CompactionStrategy,
} from "@tanstack/ai-compaction";

/**
 * Estimated tokens of the messages in one Model request. The system prompts, the tools, and the answer are not in
 * this number. The estimate can be too low, so the limit stays far below a context window of 200,000 tokens.
 */
export const MAX_HISTORY_TOKENS = 120_000;

/** The size after a Model refused the request, so that a context window of 32,000 tokens also works. */
const RETRY_TOKENS = 20_000;

/** Enough for the calls of one turn, so a Bot keeps what it found in its current work. */
const RECENT_TOOL_RESULTS = 25;

/** A picture or a PDF has a cost of its own. The length of its base64 text says nothing about it. */
const FILE_TOKENS = 2_000;

export function messageTokens({ content, toolCalls }: ModelMessage): number {
  let chars = toolCalls?.length ? JSON.stringify(toolCalls).length : 0;
  let files = 0;
  if (typeof content === "string") chars += content.length;
  else
    for (const part of content ?? []) {
      if (part.type === "text") chars += part.content.length;
      else files += 1;
    }
  return Math.ceil(chars / 4) + files * FILE_TOKENS;
}

/** Old tool results go first, because they are the largest part. The text of the chat goes only when that is not enough. */
const shorten = composeStrategies(
  clearToolResults({
    keepRecentToolResults: RECENT_TOOL_RESULTS,
    stub: "[Old tool result removed. Call the tool again if you need it.]",
  }),
  evictOldest({
    marker: (count) => `[Duck Bot removed ${count} older messages from this request. The User can still see them.]`,
  }),
);

/**
 * Keeps the request of a long chat below the limit of the Model. It changes only the request: the saved messages
 * stay as they are. When the Model still says that the request is too long, it shortens once more and tries again.
 *
 * `pinned` is a first message that must stay, for example the instructions of a copied Bot.
 */
export function compactHistory(options: { pinned?: string | undefined; onCompact: (info: CompactionInfo) => void }) {
  const strategy: CompactionStrategy = async (messages, context) => {
    const head = options.pinned && messages[0]?.content === options.pinned ? messages.slice(0, 1) : [];
    const rest = messages.slice(head.length);
    const size = rest.reduce((total, m) => total + context.estimate(m), 0);
    // Below the limit, only a refusal of the Model starts this. Its context window is smaller than the limit.
    const maxTokens = size > context.maxTokens ? context.maxTokens : Math.min(RETRY_TOKENS, Math.floor(size / 2));
    const next = await shorten(rest, { ...context, maxTokens });
    return next && [...head, ...next];
  };
  return withCompaction({
    maxTokens: MAX_HISTORY_TOKENS,
    estimateTokens: messageTokens,
    strategy,
    onCompact: options.onCompact,
  });
}
