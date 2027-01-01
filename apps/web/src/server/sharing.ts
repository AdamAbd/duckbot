import { createHash, randomBytes } from "node:crypto";
import { SharedBot, ShareId, type RouteBody, type RouteResponse } from "@duckbot/data";
import { and, eq, exists, isNull, sql, type SQL } from "drizzle-orm";
import { botBySlug, botStub, findBot, hubStub, leastUsedTint, toBot } from "./bots";
import { allowsSkillVersion, slugify } from "@duckbot/domain";
import { publicOrigin } from "./control-plane-config";
import { activeShares, makerLabel } from "./share-source";
import { db, schema } from "./db";
import { json, apiError } from "./http";
import { readyForCopy } from "./ready-bots";
import { readSkillForShare } from "./skills";

const { bots, botShares } = schema;
const versionOf = (snapshot: string) => createHash("sha256").update(snapshot).digest("hex");
const fields = { id: botShares.id, copies: botShares.copies, snapshot: botShares.snapshot };
function link(row: { id: string; copies: number; snapshot: string }) {
  const { apps = [] } = SharedBot.parse(JSON.parse(row.snapshot));
  return {
    id: row.id,
    version: versionOf(row.snapshot),
    apps,
    url: publicOrigin() + "/share/" + row.id,
    copies: row.copies,
  };
}

function noStore(response: Response) {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function getShare(userId: string, slug: string) {
  const bot = await findBot(userId, slug);
  const row = await db.select(fields).from(botShares).where(eq(botShares.botId, bot.id)).get();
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
          .filter((skill) => allowsSkillVersion(settings, skill))
          .map(async ({ source, name, slug, repo, path, commitSha, r2Prefix, files }) => {
            const scan =
              source === "upload"
                ? { manifest: null, additionalText: null }
                : await readSkillForShare({ r2Prefix, files });
            return { source, name, slug, repo, path, commitSha, ...scan };
          }),
      ),
      routines: routines.map(({ title, prompt, schedule, timezone, catchUp, watch }) => ({
        title,
        prompt,
        schedule,
        timezone,
        catchUp,
        watched: watch !== null,
      })),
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
  if (input.update) {
    const { id, version } = input.update;
    const own = and(eq(botShares.id, id), eq(botShares.botId, bot.id));
    const previous = await db.select(fields).from(botShares).where(own).get();
    if (!previous || versionOf(previous.snapshot) !== version) return apiError("conflict", "Check this Bot again.");
    const saved = await db
      .update(botShares)
      .set({ snapshot })
      .where(and(own, eq(botShares.snapshot, previous.snapshot)))
      .returning(fields)
      .get();
    return saved
      ? noStore(json({ action: "saved", link: link(saved) }))
      : apiError("conflict", "Check this Bot again.");
  }
  const id = randomBytes(32).toString("hex");
  const saved = await db
    .insert(botShares)
    .values({ id, botId: bot.id, snapshot })
    .onConflictDoNothing()
    .returning(fields)
    .get();
  if (!saved) return apiError("conflict", "This Bot already has a link.");
  return noStore(json({ action: "saved", link: link(saved) }));
}

function liveShare(id: string) {
  const source = activeShares();
  return db.select({ snapshot: source.snapshot }).from(source).where(eq(source.id, id));
}

const closed = () => noStore(apiError("not_found", "This link is closed."));

export async function readShare(id: string) {
  if (!ShareId.safeParse(id).success) return closed();
  const source = activeShares();
  const row = await db
    .select({ snapshot: source.snapshot, makerName: source.makerName })
    .from(source)
    .where(eq(source.id, id))
    .get();
  return row
    ? noStore(
        json({
          ...SharedBot.parse(JSON.parse(row.snapshot)),
          ...makerLabel(row.makerName),
          version: versionOf(row.snapshot),
        }),
      )
    : closed();
}

/** Only the fixed version crosses the account boundary. The new Bot is private until the batch succeeds. */
export async function addCopy(userId: string, id: string, input: RouteBody<"addCopy">) {
  if (!ShareId.safeParse(id).success) return closed();
  const row = await liveShare(id).get();
  if (!row) return closed();
  if (versionOf(row.snapshot) !== input.version) return conflict();
  return createCopy(
    userId,
    id,
    input.name,
    SharedBot.parse(JSON.parse(row.snapshot)),
    sql`${liveShare(id)} = ${row.snapshot}`,
  );
}

const conflict = () => apiError("conflict", "Could not add this Bot. Check the latest version and try again.");

export async function addReadyBot(userId: string, input: RouteBody<"addReadyBot">) {
  const ready = await readyForCopy(input.id, input.version);
  if (!ready) return conflict();
  // The previous copy is the confirmation and the retry key. Two requests for it share one result.
  const prefix = "ready:" + input.id + ":";
  const previous = sql`(SELECT id FROM bots WHERE user_id=${userId} AND deleting_at IS NULL
    AND copy_of LIKE ${prefix + "%"} ORDER BY created_at DESC, rowid DESC LIMIT 1)`;
  const current = sql`(SELECT version FROM live_ready_bots WHERE id=${input.id})`;
  return createCopy(
    userId,
    prefix + (input.after ?? ""),
    input.name,
    ready.snapshot,
    sql`${current} = ${input.version} AND ${previous} IS ${input.after ?? null}`,
    input,
  );
}

async function createCopy(
  userId: string,
  id: string,
  requestedName: string | undefined,
  version: RouteResponse<"readyBots">[number]["snapshot"],
  valid: SQL,
  ready?: RouteBody<"addReadyBot">,
) {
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
  const [account, existing] = await Promise.all([owner.get(), own()]);
  if (!account) return closed();
  if (existing) return existing.deletingAt ? conflict() : noStore(json(toBot(existing)));
  const { botId } = account;
  const name = requestedName?.trim() || version.name;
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
    if (ready && !(await readyForCopy(ready.id, ready.version))) {
      await stub.eraseForAccount();
      return conflict();
    }
    // The ID is mandatory. A closed or changed link aborts this batch before the copy count changes.
    const [added] = await db.batch([
      db
        .insert(bots)
        .values({
          id: sql<string>`CASE WHEN ${valid} AND ${exists(owner)} AND unixepoch('subsecond') * 1000 < ${expiresAt} THEN ${botId} END`,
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
  return ready || (await liveShare(id).get()) ? conflict() : closed();
}

async function updateSource(id: string) {
  if (id.startsWith("ready:")) {
    const ready = await readyForCopy(id.split(":")[1]!);
    // The review token covers the release notes as well as the fixed snapshot.
    return ready && { source: ready.snapshot, changes: ready.changes, version: versionOf(JSON.stringify(ready)) };
  }
  const row = await liveShare(id).get();
  return row && { source: SharedBot.parse(JSON.parse(row.snapshot)), version: versionOf(row.snapshot) };
}

/** Resolve the source through the signed-in User's copy. The caller cannot provide a snapshot or a link. */
export async function copyUpdate(userId: string, slug: string, input: RouteBody<"copyUpdate">) {
  const copy = await db
    .select({ id: bots.id, source: bots.copyOf })
    .from(bots)
    .where(and(eq(bots.userId, userId), eq(bots.slug, slug), isNull(bots.deletingAt)))
    .get();
  if (!copy?.source) return closed();
  const row = await updateSource(copy.source);
  if (!row) return input.action === "preview" ? noStore(json(null)) : closed();
  const { version, source } = row;
  if (input.action === "accept" && input.version !== version) return apiError("conflict", "Review the new version.");
  const stub = await botStub(userId, copy.id);
  const changes = await stub.copyUpdate(
    { instructions: source.instructions, skills: source.skills, routines: source.routines, apps: source.apps ?? [] },
    input.action === "accept" ? { edited: input.edited } : undefined,
  );
  return noStore(json(changes ? { ...changes, version, ...("changes" in row ? { changes: row.changes } : {}) } : null));
}
