import type { ConversationKind, ConversationSummary } from "@duckbot/domain";
import { and, eq, gt, isNull } from "drizzle-orm";
import { botStub, NotFoundError } from "./bots";
import { db, schema } from "./db";
import { channelStub, groupStub } from "./surfaces";

/**
 * The conversation list of the sidebar. Each `BotAgent`, `GroupDO`, and `ChannelDO` writes its
 * summary to its own D1 row (packages/harness/src/surfaces/conversation.ts), so this read wakes no
 * Durable Object. The text of a message is User content: never log it.
 */

const summaryColumns = <T extends typeof schema.bots | typeof schema.groups | typeof schema.channels>(t: T) => ({
  id: t.id,
  lastMessageText: t.lastMessageText,
  lastMessageAt: t.lastMessageAt,
  unread: t.unreadCount,
  readAt: t.readAt,
});

async function readRows(userId: string) {
  const { bots, groups, channels, openApprovals } = schema;
  const [bot, group, channel, approvals] = await db.batch([
    db
      .select(summaryColumns(bots))
      .from(bots)
      .where(and(eq(bots.userId, userId), isNull(bots.deletingAt))),
    db.select(summaryColumns(groups)).from(groups).where(eq(groups.userId, userId)),
    db.select(summaryColumns(channels)).from(channels).where(eq(channels.userId, userId)),
    // The Bot that asks waits, and so does the conversation that shows the card.
    // A Bot in deletion does not update its Approvals anymore.
    db
      .select({ botId: openApprovals.botId, shownIn: openApprovals.shownIn })
      .from(openApprovals)
      .innerJoin(bots, eq(bots.id, openApprovals.botId))
      .where(and(eq(openApprovals.userId, userId), gt(openApprovals.expiresAt, new Date()), isNull(bots.deletingAt))),
  ]);
  const rows = [
    ...bot.map((r) => ({ ...r, kind: "bot" as const })),
    ...group.map((r) => ({ ...r, kind: "group" as const })),
    ...channel.map((r) => ({ ...r, kind: "channel" as const })),
  ];
  return { rows, waiting: new Set(approvals.flatMap((a) => [a.botId, a.shownIn])) };
}

function owner(userId: string, kind: ConversationKind, id: string) {
  if (kind === "bot") return botStub(userId, id);
  return kind === "group" ? groupStub(userId, id) : channelStub(userId, id);
}

export async function listConversations(userId: string): Promise<ConversationSummary[]> {
  let found = await readRows(userId);
  // One time for a conversation from before this version: its owner writes the first summary.
  const missing = found.rows.filter((r) => r.readAt === null);
  if (missing.length > 0) {
    await Promise.allSettled(missing.map(async (r) => (await owner(userId, r.kind, r.id)).syncConversation()));
    found = await readRows(userId);
  }
  return toSummaries(found);
}

const toSummaries = ({ rows, waiting }: Awaited<ReturnType<typeof readRows>>): ConversationSummary[] =>
  rows.map((r) => ({
    kind: r.kind,
    id: r.id,
    lastMessage:
      r.lastMessageText !== null && r.lastMessageAt
        ? { text: r.lastMessageText, at: r.lastMessageAt.toISOString() }
        : null,
    readAt: r.readAt?.getTime() ? r.readAt.toISOString() : null,
    unread: r.unread,
    needsApproval: waiting.has(r.id),
  }));

/** `id` is only a lookup key inside the rows of this User. */
export async function readConversation(
  userId: string,
  kind: string,
  id: string,
  upTo: string,
): Promise<ConversationSummary> {
  const mine = (await readRows(userId)).rows.find((r) => r.kind === kind && r.id === id);
  if (!mine) throw new NotFoundError("Conversation not found");
  await (await owner(userId, mine.kind, mine.id)).readConversation(new Date(upTo).getTime());
  const summary = toSummaries(await readRows(userId)).find((c) => c.kind === kind && c.id === id);
  if (!summary) throw new NotFoundError("Conversation not found");
  return summary;
}
