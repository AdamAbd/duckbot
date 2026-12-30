import { randomBytes } from "node:crypto";
import { SharedBot, ShareId, type RouteBody } from "@duckbot/data";
import { and, eq, isNull } from "drizzle-orm";
import { botBySlug, findBot, hubStub } from "./bots";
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

export async function readShare(id: string) {
  const row = ShareId.safeParse(id).success
    ? await db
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
        )
        .get()
    : null;
  return noStore(row ? json(SharedBot.parse(JSON.parse(row.snapshot))) : apiError("not_found", "This link is closed."));
}
