import {
  skillVersion,
  type Skill,
  type SkillFileText,
  type SkillReview,
  type SkillReviewInput,
  type SkillUpdate,
} from "@duckbot/domain";
import {
  buildSkillReview,
  errorFields,
  logEvent,
  readNewerSkill,
  skillFileChanges,
  skillFileText,
  skillR2Prefix,
  toBase64,
  type SkillReviewPayload,
} from "@duckbot/harness";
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

/** Base64 bytes of the installed files, to compare them with another version. */
async function installedFiles(row: SkillRow): Promise<Record<string, string>> {
  const files = await Promise.all(
    (row.files as Skill["files"]).map(async ({ path }) => {
      const object = await env.R2.get(`${row.r2Prefix}${path}`);
      return object ? [[path, toBase64(new Uint8Array(await object.arrayBuffer()))] as const] : [];
    }),
  );
  return Object.fromEntries(files.flat());
}

/** One file of an installed Skill. Only a path from the install list opens. */
export async function readSkillFile(userId: string, slug: string, path: string): Promise<SkillFileText> {
  const row = await findSkill(userId, slug);
  const file = (row?.files as Skill["files"] | undefined)?.find((f) => f.path === path);
  const object = row && file ? await env.R2.get(`${row.r2Prefix}${file.path}`) : null;
  if (!object) throw new NotFoundError("Skill file not found");
  return { path, ...skillFileText(new Uint8Array(await object.arrayBuffer())) };
}

const HOUR_MS = 60 * 60_000;
/** GitHub gets at most one check for each Skill in this time, for all pages and Surfaces. */
const UPDATE_CHECK_MS = 6 * HOUR_MS;
const UPDATE_RETRY_MS = HOUR_MS / 2;
/** Checks at the same time. */
const UPDATE_CHECKS = 4;

interface UpdateCheck {
  nextAt: number;
  /** The newest commit that Duck Bot compared with the installed files. */
  seenSha: string | null;
  update: SkillUpdate | null;
}

async function checkUpdate(row: SkillRow): Promise<SkillUpdate | null> {
  // An installed version has its own key, so an update or a new installation starts again.
  const key = `skill-update:${row.id}:${row.commitSha}`;
  const last = await env.KV.get<UpdateCheck>(key, "json");
  if (last && Date.now() < last.nextAt) return last.update;
  const next: UpdateCheck = {
    nextAt: Date.now() + UPDATE_CHECK_MS,
    seenSha: last?.seenSha ?? null,
    update: last?.update ?? null,
  };
  try {
    const known = [row.commitSha, ...(last?.seenSha ? [last.seenSha] : [])];
    const newest = await readNewerSkill(
      { source: row.source, repo: row.repo, path: row.path },
      { ...sourceOptions(), known },
    );
    if (newest) {
      // Other files of the repository can change without a change in this Skill.
      const changes = skillFileChanges(await installedFiles(row), newest.files);
      const manifest = newest.review.files.find((f) => f.path === "SKILL.md")?.content ?? "";
      const { commitSha } = newest.review;
      next.seenSha = commitSha;
      next.update = changes.length
        ? { slug: row.slug, fromCommitSha: row.commitSha, commitSha, version: skillVersion(manifest), changes }
        : null;
    }
  } catch (error) {
    // Keep what the last check found. The installed Skill does not change.
    next.nextAt = Date.now() + UPDATE_RETRY_MS;
    logEvent("warn", "skills.update_check_failed", { userId: row.userId, skill: row.slug, ...errorFields(error) });
  }
  await env.KV.put(key, JSON.stringify(next), { expirationTtl: 7 * 24 * 3600 });
  return next.update;
}

/** Updates of the installed Skills. A Skill whose check fails has no update in the list. */
export async function listSkillUpdates(userId: string): Promise<SkillUpdate[]> {
  const rows = await db.select().from(schema.skills).where(eq(schema.skills.userId, userId)).all();
  const updates: SkillUpdate[] = [];
  const work = async () => {
    for (let row = rows.shift(); row; row = rows.shift()) {
      const update = await checkUpdate(row).catch(() => null);
      if (update) updates.push(update);
    }
  };
  await Promise.all(Array.from({ length: UPDATE_CHECKS }, work));
  return updates;
}

export async function reviewSkill(userId: string, input: SkillReviewInput): Promise<SkillReview> {
  const payload = await buildSkillReview(input, sourceOptions());
  const existing = await findSkill(userId, payload.review.slug);
  if (existing) {
    payload.review.updatesCommitSha = existing.commitSha;
    payload.review.changes = skillFileChanges(await installedFiles(existing), payload.files);
  }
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
  payload.review.changes = skillFileChanges(await installedFiles(existing), payload.files);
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

/** Null when the installed Skill changed after the review: an old review must not replace a newer version. */
export async function installSkill(userId: string, payload: SkillReviewPayload): Promise<Skill | null> {
  const { review } = payload;
  const existing = await findSkill(userId, review.slug);
  const installed = existing?.commitSha ?? null;
  if (installed !== review.updatesCommitSha && installed !== review.commitSha) return null;
  const prefix = skillR2Prefix(userId, review.slug, review.commitSha);
  for (const [path, data] of Object.entries(payload.files)) {
    await env.R2.put(`${prefix}${path}`, fromBase64(data));
  }
  const files = review.files.map((f) => ({ path: f.path, size: f.size, isScript: f.isScript }));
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
  // The row goes first: a Bot must never find a Skill without its files.
  await db.delete(schema.skills).where(eq(schema.skills.id, existing.id)).run();
  await deletePrefix(existing.r2Prefix);
  logEvent("info", "skills.removed", { userId, skill: slug });
  return true;
}
