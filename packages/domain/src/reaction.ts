import { z } from "zod";
import { Id } from "./ids";

/** One emoji that the User or the Bot adds to a message. It starts no Turn and answers no Approval. */
export const Reaction = z.object({
  author: z.enum(["user", "bot"]),
  emoji: z.string().min(1).max(64),
});
export type Reaction = z.infer<typeof Reaction>;

/** The new Reaction of the User, not a toggle: a request that goes out again changes nothing. `null` removes it. */
export const SetReactionInput = z.object({ emoji: z.string().min(1).max(64).nullable() });
export type SetReactionInput = z.infer<typeof SetReactionInput>;

export const MessageReactions = z.object({
  /** The saved message. It can be different from the id of a reply that still streams. */
  messageId: Id,
  reactions: z.array(Reaction),
});
export type MessageReactions = z.infer<typeof MessageReactions>;

/** A reaction in a Group, a Channel or a Thread, where more Bots react. */
export const SurfaceReaction = Reaction.extend({
  /** Only for a Bot. */
  botId: Id.optional(),
  /** Only for a Bot that is no longer a member. */
  name: z.string().optional(),
});
export type SurfaceReaction = z.infer<typeof SurfaceReaction>;

export const SurfaceMessageReactions = MessageReactions.extend({ reactions: z.array(SurfaceReaction) });
export type SurfaceMessageReactions = z.infer<typeof SurfaceMessageReactions>;

export const QUICK_EMOJIS = ["👍", "👎", "❤️", "😂", "🎉", "👀"] as const;

/**
 * Fast check for a reply that still streams: only emoji characters until now. Ranges, because the mobile
 * JavaScript engine does not know all Unicode properties. The server makes the real check (`oneEmoji`).
 */
export function looksLikeEmoji(text: string): boolean {
  return /^(?=[^\u200d\ufe0f])[\u00a9\u00ae\u200d\u203c\u2049\u20e3\u2100-\u2bff\u3030\u303d\u3297\u3299\ufe0f\u{1f000}-\u{1faff}\u{e0020}-\u{e007f}]+$/u.test(
    text.trim(),
  );
}
