import { randomBytes } from "node:crypto";
import { SharedBot, ShareId, type RouteBody } from "@duckbot/data";
import { and, eq, exists, isNull, sql } from "drizzle-orm";
import { botBySlug, botStub, findBot, hubStub, leastUsedTint, toBot } from "./bots";
import { slugify } from "@duckbot/domain";
import { publicOrigin } from "./control-plane-config";
import { db, schema } from "./db";
import { json, apiError } from "./http";
import { env } from "./env";

const { bots, botShares } = schema;
function link(row: { id: string; copies: number }) {
  return { id: row.id, url: publicOrigin() + "/share/" + row.id, copies: row.copies };
}

function noStore(response: Response) {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function getShare(userId: string, slug: string) {
  const bot = await findBot(userId, slug);
  const row = await db
    .select({ id: botShares.id, copies: botShares.copies })
    .from(botShares)
    .where(eq(botShares.botId, bot.id))
    .get();
  return noStore(json(row ? link(row) : null));
}

export async function changeShare(userId: string, slug: string, input: RouteBody<"changeShare">) {
  const { bot, stub } = await botBySlug(userId, slug);
  if (input.action === "stop") {
    await db.delete(botShares).where(and(eq(botShares.botId, bot.id), eq(botShares.id, input.id)));
    return json({ action: "saved", link: null });
  }
  const [settings, skills, routines, hub] = await Promise.all([
    stub.getSettings(),
    db.select().from(schema.skills).where(eq(schema.skills.userId, userId)).all(),
    stub.listRoutines(),
    hubStub(userId),
  ]);
  const review = await hub.reviewBotShare(
    {
      ...(input.apps?.length ? { apps: [...new Set(input.apps)] } : {}),
      name: bot.name,
      character: bot.character,
      instructions: settings.instructions,
      skills: await Promise.all(
        skills
          .filter((skill) => !settings.disabledSkills.includes(skill.slug))
          .map(async ({ source, name, slug, repo, path, commitSha, r2Prefix }) => {
            // Read the full manifest from the same installation as the pinned reference.
            const file = source === "upload" ? null : await env.R2.get(`${r2Prefix}SKILL.md`);
            return { source, name, slug, repo, path, commitSha, manifest: file ? await file.text() : null };
          }),
      ),
      routines: routines.map(({ title, prompt, schedule, timezone }) => ({ title, prompt, schedule, timezone })),
    },
    input.action === "publish" ? input.remove : undefined,
  );
  const { revision, issues } = review;
  if (input.action === "check") return noStore(json({ action: "check", revision, issues }));
  if (
    revision !== input.revision ||
    issues.some((item) => item.required && !input.remove.includes(item.section + "/" + item.kind))
  ) {
    return apiError("conflict", "Check this Bot again.");
  }
  const snapshot = JSON.stringify(SharedBot.parse(review.snapshot));
  const id = randomBytes(32).toString("hex");
  const saved = await db
    .insert(botShares)
    .values({ id, botId: bot.id, snapshot })
    .onConflictDoNothing()
    .returning({ id: botShares.id, copies: botShares.copies })
    .get();
  if (!saved) return apiError("conflict", "This Bot already has a link.");
  return noStore(json({ action: "saved", link: link(saved) }));
}

function liveShare(id: string) {
  return db
    .select({ snapshot: botShares.snapshot })
    .from(botShares)
    .innerJoin(bots, eq(bots.id, botShares.botId))
    .innerJoin(schema.user, eq(schema.user.id, bots.userId))
    .where(
      and(
        eq(botShares.id, id),
        isNull(bots.deletingAt),
        isNull(schema.user.deletionAt),
        isNull(schema.user.deletionStartedAt),
      ),
    );
}

const closed = () => noStore(apiError("not_found", "This link is closed."));

export async function readShare(id: string) {
  const row = ShareId.safeParse(id).success ? await liveShare(id).get() : null;
  return row ? noStore(json(SharedBot.parse(JSON.parse(row.snapshot)))) : closed();
}

/** Only the fixed version crosses the account boundary. The new Bot is private until the batch succeeds. */
export async function addCopy(userId: string, id: string, input: RouteBody<"addCopy">) {
  if (!ShareId.safeParse(id).success) return closed();
  const owner = db
    .select({ botId: sql<string>`'bot_' || lower(hex(randomblob(16)))` })
    .from(schema.user)
    .where(and(eq(schema.user.id, userId), isNull(schema.user.deletionStartedAt), isNull(schema.user.deletionAt)));
  const own = () =>
    db
      .select()
      .from(bots)
      .where(and(eq(bots.userId, userId), eq(bots.copyOf, id)))
      .get();
  const [row, account, existing] = await Promise.all([liveShare(id).get(), owner.get(), own()]);
  if (!row || !account) return closed();
  const conflict = () => apiError("conflict", "Could not add this Bot. Open the link again.");
  if (existing) return existing.deletingAt ? conflict() : noStore(json(toBot(existing)));
  const version = SharedBot.parse(JSON.parse(row.snapshot));
  const { botId } = account;
  const name = input.name?.trim() || version.name;
  const slug = (slugify(name).slice(0, 48).replace(/-+$/, "") || "bot") + "-" + botId.slice(-10);
  const stub = await botStub(userId, botId);
  try {
    const expiresAt = await stub.configureCopy({
      name,
      instructions: version.instructions,
      skills: version.skills,
      apps: version.apps ?? [],
      routines: version.routines,
    });
    // The ID is mandatory. A closed or changed link aborts this batch before the copy count changes.
    const [added] = await db.batch([
      db
        .insert(bots)
        .values({
          id: sql<string>`CASE WHEN ${liveShare(id)} = ${row.snapshot} AND ${exists(owner)} AND unixepoch('subsecond') * 1000 < ${expiresAt} THEN ${botId} END`,
          userId,
          slug,
          name,
          role: "specialist",
          character: version.character,
          copyOf: id,
          tint: leastUsedTint(userId),
        })
        .onConflictDoNothing()
        .returning(),
      db
        .update(botShares)
        .set({ copies: sql`${botShares.copies}+1` })
        .where(and(eq(botShares.id, id), sql`EXISTS(SELECT 1 FROM bots WHERE id=${botId} AND user_id=${userId})`)),
    ]);
    if (added[0]) return noStore(json(toBot(added[0]), 201));
  } catch {
    // A lost D1 reply can mean that it committed. Check ownership before removing a staged object.
  }
  const saved = await own();
  if (saved?.id !== botId) await stub.eraseForAccount();
  if (saved && !saved.deletingAt) return noStore(json(toBot(saved)));
  return (await liveShare(id).get()) ? conflict() : closed();
}
