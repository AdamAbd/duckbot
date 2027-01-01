import { botAgentName, BotTint, channelObjectName, groupObjectName, userHubName, type Bot } from "@duckbot/domain";
import type { BotAgent, ChannelDO, GroupDO, UserHub } from "@duckbot/harness";
import { getAgentByName } from "agents";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { activeShares, makerLabel } from "./share-source";
import { db, schema } from "./db";
import { env } from "./env";

/**
 * DO access. Every DO name is built from IDs resolved from the authenticated session
 * (AGENTS.md "DO Safety"): `userId` from the session, `botId` from a D1 lookup scoped to
 * that User. URL params are only ever used as a lookup key inside the User's own rows.
 */

export class NotFoundError extends Error {}

type BotRow = typeof schema.bots.$inferSelect;

export function toBot(row: BotRow): Bot {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    role: row.role,
    ...(row.copyOf ? { isCopy: true } : {}),
    ...(row.copyOf?.startsWith("ready:") ? { readyId: row.copyOf.split(":")[1]!, makerName: "Duck Bot" } : {}),
    description: row.description,
    status: row.status,
    character: row.character,
    // Without a saved tint, each Surface still shows the same one.
    tint: row.tint ?? BotTint.options[0],
    createdAt: row.createdAt.toISOString(),
    lastReplyPreview: row.lastMessageText,
  };
}

/**
 * The Bot Tint that the Bots of this User use least, for the INSERT of a new Bot. It is a part of that
 * statement: D1 runs one write at a time, so two new Bots at the same time also get two tints.
 * A Bot without a saved tint shows the first tint, so it counts there.
 */
export function leastUsedTint(userId: string) {
  return sql<BotTint>`(
    SELECT palette.value FROM json_each(${JSON.stringify(BotTint.options)}) AS palette
    LEFT JOIN bots AS own ON coalesce(own.tint, ${BotTint.options[0]}) = palette.value AND own.user_id = ${userId} AND own.deleting_at IS NULL
    GROUP BY palette.key, palette.value ORDER BY count(own.id), palette.key LIMIT 1
  )`;
}

/** Without Bots in deletion: for every request, Trigger, and Run they no longer exist. */
export async function listBots(userId: string): Promise<Bot[]> {
  const sources = activeShares();
  const rows = await db
    .select({ bot: schema.bots, shared: schema.botShares.botId, makerName: sources.makerName })
    .from(schema.bots)
    .leftJoin(schema.botShares, eq(schema.botShares.botId, schema.bots.id))
    .leftJoin(sources, eq(sources.id, schema.bots.copyOf))
    .where(and(eq(schema.bots.userId, userId), isNull(schema.bots.deletingAt)))
    .orderBy(asc(schema.bots.createdAt));
  return rows.map(({ bot, shared, makerName }) => ({
    ...toBot(bot),
    ...makerLabel(makerName),
    ...(shared ? { isShared: true } : {}),
  }));
}

export async function findBot(userId: string, value: string, by: "slug" | "id" = "slug"): Promise<Bot> {
  const row = await db
    .select()
    .from(schema.bots)
    .where(and(eq(schema.bots.userId, userId), eq(schema.bots[by], value), isNull(schema.bots.deletingAt)))
    .get();
  if (!row) throw new NotFoundError("Bot not found");
  return toBot(row);
}

export function botStub(userId: string, botId: string) {
  return getAgentByName(env.BotAgent as unknown as DurableObjectNamespace<BotAgent>, botAgentName(userId, botId));
}

/** A missed activity signal must never cause a second message or Approval answer. */
export async function recordUserActivity(userId: string): Promise<void> {
  try {
    await (await hubStub(userId)).userActivity();
  } catch {
    // The next User action can resume the alarms.
  }
}

export function hubStub(userId: string) {
  return getAgentByName(env.UserHub as unknown as DurableObjectNamespace<UserHub>, userHubName(userId));
}

export function groupStub(userId: string, groupId: string) {
  return getAgentByName(env.GroupDO as unknown as DurableObjectNamespace<GroupDO>, groupObjectName(userId, groupId));
}

export function channelStub(userId: string, channelId: string) {
  return getAgentByName(
    env.ChannelDO as unknown as DurableObjectNamespace<ChannelDO>,
    channelObjectName(userId, channelId),
  );
}

/** Bot by slug inside the session User's own Bots, with its DO stub. */
export async function botBySlug(userId: string, slug: string) {
  const bot = await findBot(userId, slug);
  return { bot, stub: await botStub(userId, bot.id) };
}

/** The User's Chief of Staff (onboarding, Apps). */
export async function chiefOfStaff(userId: string): Promise<Bot> {
  const bots = await listBots(userId);
  const bot = bots.find((b) => b.role === "chief-of-staff") ?? bots[0];
  if (!bot) throw new NotFoundError("Bot not found");
  return bot;
}

/** Run one RPC on every Bot of the User (for example Pause all, leaving read-only). */
export async function forEachBot<T>(
  userId: string,
  fn: (stub: Awaited<ReturnType<typeof botStub>>, bot: Bot) => Promise<T>,
) {
  const bots = await listBots(userId);
  return Promise.all(bots.map(async (bot) => fn(await botStub(userId, bot.id), bot)));
}
