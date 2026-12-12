import type { Skill, SkillReview, SkillReviewInput } from "@duckbot/domain";
import { buildSkillReview, logEvent, skillR2Prefix, type SkillReviewPayload } from "@duckbot/harness";
import { and, eq } from "drizzle-orm";
import { hubStub, NotFoundError } from "./bots";
import { db, schema } from "./db";
import { env } from "./env";

/**
 * Skills: review (every file shown before install), install (pinned commit SHA, files in R2,
 * row in D1), update (review the newest commit first), remove. Scripts stay inert until M3.
 */

type SkillRow = typeof schema.skills.$inferSelect;

function toSkill(row: SkillRow): Skill {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    source: row.source,
    repo: row.repo,
    path: row.path,
    commitSha: row.commitSha,
    files: row.files as Skill["files"],
    actionClasses: row.actionClasses as Skill["actionClasses"],
    installedAt: row.installedAt.toISOString(),
  };
}

const sourceOptions = () => ({
  apiUrl: env.GITHUB_API_URL || undefined,
  rawUrl: env.GITHUB_RAW_URL || undefined,
});

export async function listSkills(userId: string): Promise<Skill[]> {
  const rows = await db.select().from(schema.skills).where(eq(schema.skills.userId, userId)).all();
  return rows.map(toSkill);
}

async function findSkill(userId: string, slug: string): Promise<SkillRow | undefined> {
  return db
    .select()
    .from(schema.skills)
    .where(and(eq(schema.skills.userId, userId), eq(schema.skills.slug, slug)))
    .get();
}

export async function reviewSkill(userId: string, input: SkillReviewInput): Promise<SkillReview> {
  const payload = await buildSkillReview(input, sourceOptions());
  const existing = await findSkill(userId, payload.review.slug);
  if (existing) payload.review.updatesCommitSha = existing.commitSha;
  await (await hubStub(userId)).saveSkillReview(payload);
  logEvent("info", "skills.reviewed", { userId, skill: payload.review.slug, sha: payload.review.commitSha });
  return payload.review;
}

export async function reviewSkillUpdate(userId: string, slug: string): Promise<SkillReview> {
  const existing = await findSkill(userId, slug);
  if (!existing) throw new NotFoundError("Skill not found");
  const payload = await buildSkillReview(
    { source: existing.source, repo: existing.repo, path: existing.path },
    { ...sourceOptions(), updatesCommitSha: existing.commitSha },
  );
  payload.review.slug = existing.slug;
  await (await hubStub(userId)).saveSkillReview(payload);
  return payload.review;
}

function fromBase64(value: string): Uint8Array {
  const s = atob(value);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

async function deletePrefix(prefix: string): Promise<void> {
  let cursor: string | undefined;
  do {
    const page = await env.R2.list({ prefix, cursor });
    if (page.objects.length > 0) await env.R2.delete(page.objects.map((o) => o.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}

export async function installSkill(userId: string, payload: SkillReviewPayload): Promise<Skill> {
  const { review } = payload;
  const prefix = skillR2Prefix(userId, review.slug, review.commitSha);
  for (const [path, data] of Object.entries(payload.files)) {
    await env.R2.put(`${prefix}${path}`, fromBase64(data));
  }
  const files = review.files.map((f) => ({ path: f.path, size: f.size, isScript: f.isScript }));
  const existing = await findSkill(userId, review.slug);
  const values = {
    name: review.name,
    description: review.description,
    source: review.source,
    repo: review.repo,
    path: review.path,
    commitSha: review.commitSha,
    r2Prefix: prefix,
    files,
    actionClasses: review.actionClasses,
    installedAt: new Date(),
  };
  if (existing) {
    await db.update(schema.skills).set(values).where(eq(schema.skills.id, existing.id)).run();
    if (existing.r2Prefix !== prefix) await deletePrefix(existing.r2Prefix);
  } else {
    await db
      .insert(schema.skills)
      .values({ id: `skl_${crypto.randomUUID()}`, userId, slug: review.slug, ...values })
      .run();
  }
  logEvent("info", "skills.installed", { userId, skill: review.slug, sha: review.commitSha, count: files.length });
  const row = await findSkill(userId, review.slug);
  if (!row) throw new Error("Skill install failed");
  return toSkill(row);
}

export async function removeSkill(userId: string, slug: string): Promise<boolean> {
  const existing = await findSkill(userId, slug);
  if (!existing) return false;
  await deletePrefix(existing.r2Prefix);
  await db.delete(schema.skills).where(eq(schema.skills.id, existing.id)).run();
  logEvent("info", "skills.removed", { userId, skill: slug });
  return true;
}
