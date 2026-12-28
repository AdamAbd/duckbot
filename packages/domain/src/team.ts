import { z } from "zod";
import { Id, Slug, Timestamp } from "./ids";

/**
 * Phase 2 (M5) Multi-Bot: Bot identity, Bot-to-Bot delegation (`delegate_task`, `message_bot`),
 * hop limits and loop guards. Phase 2 stays single-user (ADR 0006): every Bot belongs to one User.
 */

/**
 * The three exported `duckvatar` characters (Figma `Feature / Shell / Duck Avatar › Bot`). A Bot
 * picks one of them. The colour of a Bot is its Bot Tint, and only Groups and Channels show it.
 */
export const BotCharacter = z.enum(["chief-of-staff", "code-bot", "research-bot"]);
export type BotCharacter = z.infer<typeof BotCharacter>;

/**
 * Bot Tint: the colour of the bubbles of one Bot in Groups and Channels. The server gives a new Bot
 * the tint that the Bots of the User use least. If the counts are equal, the first one in this order wins.
 */
export const BotTint = z.enum([
  "chief-of-staff",
  "research-bot",
  "code-bot",
  "blue",
  "violet",
  "pink",
  "cyan",
  "yellow",
]);
export type BotTint = z.infer<typeof BotTint>;

/** Default character for a new specialist: alternate the two specialist ducks. */
export function defaultCharacter(existingSpecialists: number): BotCharacter {
  return existingSpecialists % 2 === 0 ? "research-bot" : "code-bot";
}

/** `POST /api/bots`: a new specialist Bot. It starts read-only (Policy preset `read-only`). */
export const NewBotInput = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional(),
  instructions: z.string().trim().max(4000).optional(),
  character: BotCharacter.optional(),
});
export type NewBotInput = z.infer<typeof NewBotInput>;

/** `PATCH /api/bots/:bot`: Bot Panel `Profile` (name, instructions) and identity. */
export const UpdateBotInput = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(500).optional(),
    instructions: z.string().trim().max(4000).optional(),
    character: BotCharacter.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { error: "Nothing to change" });
export type UpdateBotInput = z.infer<typeof UpdateBotInput>;

/** `POST /api/bots/:bot/pause`: Bot Panel `Policy` → `Pause this Bot`. */
export const PauseBotInput = z.object({ paused: z.boolean() });
export type PauseBotInput = z.infer<typeof PauseBotInput>;

// ---------------------------------------------------------------------------------------------
// Delegation
// ---------------------------------------------------------------------------------------------

/**
 * Strict hop limit. Hop 1 = the Chief of Staff (or any Bot) delegates to a Bot. Hop 2 = that Bot
 * delegates once more. A third hop is refused, so a delegation chain has at most three Bots.
 */
export const MAX_DELEGATION_HOPS = 2;
/** Loop guard: at most this many delegations from one work turn. */
export const MAX_DELEGATIONS_PER_TURN = 3;

export const DelegationKind = z.enum(["task", "message"]);
export type DelegationKind = z.infer<typeof DelegationKind>;

export const DelegationStatus = z.enum(["working", "waiting", "done", "failed", "stopped", "paused", "refused"]);
export type DelegationStatus = z.infer<typeof DelegationStatus>;

/** Why a delegation did not start. Deterministic codes; the tool result names them in words. */
export const DelegationRefusal = z.enum([
  "self",
  "loop",
  "hop-limit",
  "turn-limit",
  "unknown-bot",
  "paused",
  "run-limit",
]);
export type DelegationRefusal = z.infer<typeof DelegationRefusal>;

/** One delegation as the delegating Bot records it (Handoff: a Worked Trace with `actor`). */
export const Delegation = z.object({
  id: Id,
  kind: DelegationKind,
  fromBotId: Id,
  toBotId: Id,
  toName: z.string(),
  /** Redacted task text. */
  task: z.string().max(4000),
  /** 1 for the first hop. */
  hop: z.number().int().min(1),
  /** Bot ids of the chain, the first delegating Bot first. */
  chain: z.array(Id),
  status: DelegationStatus,
  refusal: DelegationRefusal.nullable().default(null),
  /** Thread of the delegating Bot where the Handoff and the result show. */
  threadId: Id,
  /** Run id of the Handoff Worked Trace in that thread. */
  traceRunId: Id,
  /** Run of the receiving Bot, once it started. */
  remoteRunId: z.string().nullable().default(null),
  createdAt: Timestamp,
  endedAt: Timestamp.nullable().default(null),
});
export type Delegation = z.infer<typeof Delegation>;

/** The receiving Bot still has the work. */
export const isOpenDelegation = (d: Pick<Delegation, "status">): boolean =>
  d.status === "working" || d.status === "waiting";

/** Handoff actions (`Pause`, `Reassign`). */
export const DelegationAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("reassign"), bot: Slug }),
]);
export type DelegationAction = z.infer<typeof DelegationAction>;

/**
 * Decide if Bot `fromBotId` may delegate to `toBotId`. `chain` holds the Bots that already
 * delegated in this chain (empty for a turn that is not itself delegated work).
 */
export function delegationRefusal(input: {
  fromBotId: string;
  toBotId: string;
  chain: ReadonlyArray<string>;
  delegationsThisTurn: number;
}): DelegationRefusal | null {
  if (input.toBotId === input.fromBotId) return "self";
  if (input.chain.includes(input.toBotId)) return "loop";
  if (input.chain.length + 1 > MAX_DELEGATION_HOPS) return "hop-limit";
  if (input.delegationsThisTurn >= MAX_DELEGATIONS_PER_TURN) return "turn-limit";
  return null;
}

/** Plain words for a refusal (tool result and Worked Trace step). */
export function delegationRefusalText(refusal: DelegationRefusal, botName: string): string {
  switch (refusal) {
    case "self":
      return "A Bot cannot hand work to itself.";
    case "loop":
      return `${botName} is already part of this handoff chain, so the handoff would loop.`;
    case "hop-limit":
      return `Handoff limit reached: work can pass between at most ${MAX_DELEGATION_HOPS + 1} Bots.`;
    case "turn-limit":
      return `One turn can hand off at most ${MAX_DELEGATIONS_PER_TURN} tasks.`;
    case "unknown-bot":
      return `There is no Bot named ${botName}.`;
    case "paused":
      return `${botName} is paused.`;
    case "run-limit":
      return `${botName} reached its daily Run limit.`;
  }
}

/**
 * Find `@mentions` of Bots in a text. A mention is `@slug` or `@Name` (case-insensitive, names
 * may contain spaces). Returns Bot ids in first-mention order, without duplicates.
 */
export function parseMentions(text: string, bots: ReadonlyArray<{ id: string; slug: string; name: string }>): string[] {
  const found: Array<{ id: string; at: number }> = [];
  const lower = text.toLowerCase();
  for (const bot of bots) {
    const needles = [`@${bot.slug.toLowerCase()}`, `@${bot.name.toLowerCase()}`];
    let at = -1;
    for (const needle of needles) {
      let from = 0;
      while (from <= lower.length) {
        const i = lower.indexOf(needle, from);
        if (i < 0) break;
        const next = lower[i + needle.length];
        // Whole word only: `@code-bot` must not match `@code-botanist`.
        if (next === undefined || !/[a-z0-9-]/.test(next)) {
          if (at < 0 || i < at) at = i;
          break;
        }
        from = i + 1;
      }
    }
    if (at >= 0) found.push({ id: bot.id, at });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.id);
}

/**
 * Background Model routing prompt for Groups in `Auto` Responder Mode. The answer is one JSON
 * array of Bot slugs (`["research-bot"]`). Exported so the Echo Model can answer it in E2E.
 */
export const GROUP_ROUTING_PREFIX = "Group routing";

export function groupRoutingPrompt(
  message: string,
  members: ReadonlyArray<{ slug: string; name: string; description: string }>,
): string {
  const lines = [
    `${GROUP_ROUTING_PREFIX}: choose which Bots should reply to the User message.`,
    'Answer with one JSON array of Bot slugs and nothing else, for example ["research-bot"].',
    "Bots:",
    ...members.map((m) => `- ${m.slug}: ${m.name}${m.description ? ` (${m.description})` : ""}`),
    "User message:",
    message,
  ];
  return lines.join("\n");
}

/** The Bots that reply (slugs), `null` when no Model can decide, or `stopped` when the User stopped the decision. */
export type GroupRoute = string[] | null | "stopped";

/** Parse the routing answer. Unknown slugs are dropped. Returns null when nothing valid is left. */
export function parseGroupRouting(answer: string, slugs: ReadonlyArray<string>): string[] | null {
  const match = /\[[^\]]*\]/.exec(answer);
  if (!match) return null;
  try {
    const value = JSON.parse(match[0]) as unknown;
    if (!Array.isArray(value)) return null;
    const picked = [...new Set(value.filter((v): v is string => typeof v === "string" && slugs.includes(v)))];
    return picked.length > 0 ? picked : null;
  } catch {
    return null;
  }
}
