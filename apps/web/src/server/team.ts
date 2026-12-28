import {
  CHIEF_OF_STAFF_SLUG,
  defaultCharacter,
  slugify,
  type Bot,
  type BotDeletion,
  type NewBotInput,
  type UpdateBotInput,
} from "@duckbot/domain";
import { codedError, logEvent } from "@duckbot/harness";
import { and, eq } from "drizzle-orm";
import { botStub, findBot, hubStub, leastUsedTint, listBots, NotFoundError, toBot } from "./bots";
import { db, schema } from "./db";

/**
 * M5 Multi-Bot: create, edit, pause, and delete Bots. Every Bot has its own `BotAgent` DO (own
 * Brain, Policy, Skills, Routines, Memory). The DO name is `${userId}:${botId}` with `botId` from
 * D1, never from the URL.
 */

async function uniqueSlug(userId: string, name: string): Promise<string> {
  const base = slugify(name).slice(0, 48) || "bot";
  // Also the slugs of Bots in deletion: their D1 rows still exist.
  const rows = await db
    .select({ slug: schema.bots.slug })
    .from(schema.bots)
    .where(eq(schema.bots.userId, userId))
    .all();
  const taken = new Set(rows.map((b) => b.slug));
  // Reserved: `new` is a route word on every Surface.
  if (!taken.has(base) && base !== "new") return base;
  for (let i = 2; i < 100; i += 1) {
    const slug = `${base}-${i}`;
    if (!taken.has(slug)) return slug;
  }
  return `${base}-${crypto.randomUUID().slice(0, 6)}`;
}

export async function createBot(userId: string, input: NewBotInput): Promise<Bot> {
  const bots = await listBots(userId);
  const id = `bot_${crypto.randomUUID()}`;
  const slug = await uniqueSlug(userId, input.name);
  const specialists = bots.filter((b) => b.role === "specialist").length;
  await db
    .insert(schema.bots)
    .values({
      id,
      userId,
      slug,
      name: input.name,
      role: "specialist",
      description: input.description ?? "",
      character: input.character ?? defaultCharacter(specialists),
      tint: leastUsedTint(userId),
    })
    .run();
  const stub = await botStub(userId, id);
  // New Bots start read-only (NEW_BOT_POLICY) with their own empty Memory and Routines.
  await stub.configure({ name: input.name, role: "specialist" });
  if (input.instructions) await stub.updateSettings({ instructions: input.instructions });
  logEvent("info", "bot.created", { userId, botId: id });
  return findBot(userId, slug);
}

export async function updateBot(userId: string, slug: string, input: UpdateBotInput): Promise<Bot> {
  const bot = await findBot(userId, slug);
  const patch = {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.character !== undefined ? { character: input.character } : {}),
  };
  if (Object.keys(patch).length > 0) {
    await db
      .update(schema.bots)
      .set(patch)
      .where(and(eq(schema.bots.userId, userId), eq(schema.bots.id, bot.id)))
      .run();
  }
  const stub = await botStub(userId, bot.id);
  if (input.name !== undefined) await stub.rename(input.name);
  if (input.instructions !== undefined) await stub.updateSettings({ instructions: input.instructions });
  return findBot(userId, slug);
}

/**
 * `Pause this Bot`: the DO setting (no new turns or Runs; the switch shows it) and the D1 status (other Bots
 * see it). The DO decides. If one of the two fails, the Bot stays paused and the switch says so: a pause
 * writes the DO first, and a resume writes it last.
 */
export async function pauseBot(
  userId: string,
  slug: string,
  paused: boolean,
): Promise<Bot & { computersNotAnswered: string[] }> {
  const bot = await findBot(userId, slug);
  const stub = await botStub(userId, bot.id);
  const saveStatus = () =>
    db
      .update(schema.bots)
      .set({ status: paused ? "paused" : "active" })
      .where(and(eq(schema.bots.userId, userId), eq(schema.bots.id, bot.id)))
      .run();
  if (!paused) await saveStatus();
  const { unanswered } = await stub.setPaused(paused);
  if (paused) await saveStatus();
  return { ...(await findBot(userId, slug)), computersNotAnswered: unanswered };
}

/**
 * Delete a specialist Bot and all its private data (`BotDeletions` in the `UserHub`). The same
 * request during the deletion finds the Bot too and reports the state. `id`: a new Bot with the same
 * name is not the Bot that the User selected.
 */
export async function deleteBot(userId: string, slug: string, id?: string): Promise<BotDeletion> {
  const bot = await db
    .select({ id: schema.bots.id, role: schema.bots.role })
    .from(schema.bots)
    .where(and(eq(schema.bots.userId, userId), eq(schema.bots.slug, slug)))
    .get();
  if (!bot || (id !== undefined && bot.id !== id)) throw new NotFoundError("Bot not found");
  if (bot.role === "chief-of-staff" || slug === CHIEF_OF_STAFF_SLUG) {
    throw codedError("conflict", "The Chief of Staff cannot be deleted");
  }
  return (await hubStub(userId)).deleteBot(bot.id);
}

export { toBot };
