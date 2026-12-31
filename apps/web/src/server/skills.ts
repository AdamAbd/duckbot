import {
  sameSkillOrigin,
  sameSkillPin,
  skillVersion,
  type Skill,
  type SkillChecks,
  type SkillFileText,
  type SkillOrigin,
  type SkillReview,
  type SkillReviewRequest,
  type SkillReviewInput,
  type SkillUpdate,
} from "@duckbot/domain";
import {
  buildSkillReview,
  reviewUpload,
  listRepositorySkills,
  errorFields,
  logEvent,
  readNewerSkill,
  skillFileChanges,
  skillFileText,
  skillR2Prefix,
  skillStopReason,
  SkillSourceError,
  SkillSourceMissingError,
  toBase64,
  type SkillReviewPayload,
} from "@duckbot/harness";
import { and, eq, sql } from "drizzle-orm";
import { botBySlug, botStub, chiefOfStaff, hubStub, NotFoundError } from "./bots";
import { db, schema } from "./db";
import { env } from "./env";
import { catalogUpdate, catalogVersion, publishedSkill } from "./skill-catalog";

/**
 * Skills: review (every file shown before install), install (pinned commit SHA, files in R2,
 * row in D1), update (review a published pin or the original GitHub source), remove. A different source
 * needs a confirmation of the User. Each uploaded script needs Approval.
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
    ref: row.ref,
    commitSha: row.commitSha,
    files: row.files as Skill["files"],
    actionClasses: row.actionClasses as Skill["actionClasses"],
    installedAt: row.installedAt.toISOString(),
  };
}

const originOf = ({ source, repo, path, ref }: SkillOrigin): SkillOrigin => ({ source, repo, path, ref });

/** The installed source as the input of a review. */
const inputOf = ({ source, repo, path, ref }: SkillRow): SkillReviewInput => {
  if (source === "upload") throw new SkillSourceError("Upload the files again to update this Skill.", 400);
  return {
    source,
    repo,
    path,
    ...(ref === null ? {} : { ref }),
  };
};

const sourceOptions = () => ({
  apiUrl: env.GITHUB_API_URL || undefined,
  rawUrl: env.GITHUB_RAW_URL || undefined,
});

export const repositorySkills = (input: SkillReviewInput) => listRepositorySkills(input, sourceOptions());

export async function listSkills(userId: string): Promise<Skill[]> {
  const rows = await db.select().from(schema.skills).where(eq(schema.skills.userId, userId)).all();
  const skills = await Promise.all(
    rows.map(async (row) => {
      const skill = toSkill(row);
      const reason = await skillStopReason(env.DB, skill);
      if (reason) {
        skill.stopReason = reason;
        // Only the exact installed version can supply the displayed checks.
        const version = await catalogVersion(skill).catch(() => null);
        if (version) skill.checks = version.checks;
      }
      return skill;
    }),
  );
  return skills.sort((a, b) => Number(!!b.stopReason) - Number(!!a.stopReason));
}

async function findSkill(userId: string, slug: string): Promise<SkillRow | undefined> {
  return db
    .select()
    .from(schema.skills)
    .where(and(eq(schema.skills.userId, userId), eq(schema.skills.slug, slug)))
    .get();
}

/** Read the complete installation for the private check. The file preview can omit text. */
export async function readSkillForShare(row: Pick<SkillRow, "r2Prefix" | "files">) {
  let manifest: string | null = null;
  const additionalText: string[] = [];
  try {
    for (const { path, size } of row.files as Skill["files"]) {
      const file = await env.R2.get(row.r2Prefix + path);
      const bytes = await file?.arrayBuffer();
      if (!bytes || bytes.byteLength !== size) return { manifest, additionalText: null };
      const text = new TextDecoder().decode(bytes);
      if (path === "SKILL.md") manifest = text;
      else additionalText.push(path, text);
    }
    return { manifest, additionalText };
  } catch {
    return { manifest, additionalText: null };
  }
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
  /** The source is not on GitHub. */
  missing: boolean;
}

async function checkUpdate(row: SkillRow): Promise<UpdateCheck | null> {
  const entry = await catalogUpdate(row);
  if (entry === null) return null;
  // Each installation has its own key. The same commit can come from another branch or repository.
  const key = `skill-check:${row.id}:${row.installedAt.getTime()}:${entry?.commitSha ?? "source"}`;
  const last = await env.KV.get<UpdateCheck>(key, "json");
  if (last && Date.now() < last.nextAt) return last;
  const next: UpdateCheck = {
    nextAt: Date.now() + UPDATE_CHECK_MS,
    seenSha: last?.seenSha ?? null,
    update: last?.update ?? null,
    missing: false,
  };
  try {
    const known = [row.commitSha, ...(last?.seenSha ? [last.seenSha] : [])];
    const input = inputOf(row);
    if (entry) input.ref = input.expectedCommit = entry.commitSha;
    const newest = await readNewerSkill(input, { ...sourceOptions(), known });
    if (newest) {
      // Other files of the repository can change without a change in this Skill.
      const changes = skillFileChanges(await installedFiles(row), newest.files);
      const manifest = newest.review.files.find((f) => f.path === "SKILL.md")?.content ?? "";
      const { commitSha } = newest.review;
      next.seenSha = commitSha;
      next.update =
        entry || changes.length
          ? { slug: row.slug, fromCommitSha: row.commitSha, commitSha, version: skillVersion(manifest), changes }
          : null;
    }
  } catch (error) {
    // Keep what the last check found. The installed Skill does not change.
    next.nextAt = Date.now() + UPDATE_RETRY_MS;
    next.missing = last?.missing ?? false;
    if (error instanceof SkillSourceMissingError) {
      // When the source is back, the next check must compare its files again.
      next.missing = true;
      next.update = next.seenSha = null;
    }
    logEvent("warn", "skills.update_check_failed", { userId: row.userId, skill: row.slug, ...errorFields(error) });
  }
  await env.KV.put(key, JSON.stringify(next), { expirationTtl: 7 * 24 * 3600 });
  return next;
}

/** Updates and missing sources of the installed Skills. A Skill whose check fails is in no list. */
export async function checkSkills(userId: string): Promise<SkillChecks> {
  const rows = await db.select().from(schema.skills).where(eq(schema.skills.userId, userId)).all();
  const checks: SkillChecks = { updates: [], missing: [] };
  const work = async () => {
    for (let row = rows.shift(); row; row = rows.shift()) {
      if (row.source === "upload") continue;
      const check = await checkUpdate(row).catch(() => null);
      if (check?.update && !(await skillStopReason(env.DB, { ...row, commitSha: check.update.commitSha })))
        checks.updates.push(check.update);
      if (check?.missing) checks.missing.push({ slug: row.slug, fromCommitSha: row.commitSha });
    }
  };
  await Promise.all(Array.from({ length: UPDATE_CHECKS }, work));
  return checks;
}

/** For the apps that do not know `missing`. */
export async function listSkillUpdates(userId: string): Promise<SkillUpdate[]> {
  return (await checkSkills(userId)).updates;
}

/** Adds what changes in the installed Skill, also when the files come from another source. */
async function compare({ review, files }: SkillReviewPayload, existing: SkillRow): Promise<void> {
  review.updatesCommitSha = existing.commitSha;
  review.replacesSource = sameSkillOrigin(existing, review) ? null : originOf(existing);
  review.changes = skillFileChanges(await installedFiles(existing), files);
}

async function requireAllowedSkill(review: SkillReview) {
  const reason = await skillStopReason(env.DB, review);
  if (reason) throw new SkillSourceError("Duck Bot stopped this Skill. " + reason, 400);
}

/** No matching version means there are no results. A failed read must stop the request. */
async function safetyChecks(review: SkillReview) {
  if (review.source === "upload") return [];
  await requireAllowedSkill(review);
  try {
    const entry = await catalogVersion({ repo: review.repo, path: review.path, commitSha: review.commitSha });
    return entry ? entry.checks : [];
  } catch {
    throw new SkillSourceError("Could not load the safety checks. Review the Skill again.", 502);
  }
}

async function prepareReview(userId: string, input: SkillReviewRequest): Promise<SkillReviewPayload> {
  if (input.source === "catalog") {
    const entry = await publishedSkill(input.id);
    if (!entry || input.expectedCommit !== entry.commitSha)
      throw new SkillSourceError("The catalog changed. Open Skills again.", 409);
    const { repo, path, commitSha } = entry;
    const payload = await buildSkillReview(
      { source: "github", repo, path, ref: commitSha, expectedCommit: commitSha },
      { ...sourceOptions(), exactPath: true },
    );
    // The commit identifies the version. The source remains the default branch.
    payload.review.ref = null;
    payload.review.catalog = entry;
    return payload;
  }
  if (input.source === "bot") {
    const bot = await chiefOfStaff(userId);
    if (bot.role !== "chief-of-staff") throw new NotFoundError("Chief of Staff not found");
    const stub = await botStub(userId, bot.id);
    const draft = await stub.makeSkill(input.task, bot.name);
    if (!draft)
      throw new SkillSourceError(
        "The Bot could not make a safe Skill. Check your Model and describe the task without Secrets.",
        400,
      );
    return draft;
  }
  return input.source === "upload"
    ? await reviewUpload(input)
    : await buildSkillReview(input, {
        ...sourceOptions(),
        exactPath: input.source === "github" && !!input.path,
      });
}

export async function reviewSkill(userId: string, input: SkillReviewRequest): Promise<SkillReview> {
  const payload = await prepareReview(userId, input);
  if (payload.review.catalog) await requireAllowedSkill(payload.review);
  if ("copy" in input && input.copy) {
    const { bot, slug } = input.copy;
    const { stub } = await botBySlug(userId, bot);
    const pending = (await stub.getSettings()).copy?.skills.find((skill) => skill.slug === slug);
    // A new manifest name does not change the slug that the maker kept on update.
    if (!pending || !sameSkillPin(pending, { ...payload.review, slug: pending.slug }))
      throw new SkillSourceError("Check the source of this Skill again.", 409);
    payload.review.slug = pending.slug;
  }
  if (payload.review.source !== "upload")
    payload.review.checks = payload.review.catalog?.checks ?? (await safetyChecks(payload.review));
  const existing = await findSkill(userId, payload.review.slug);
  if (existing) await compare(payload, existing);
  if (!(await (await hubStub(userId)).saveSkillReview(payload)))
    throw new SkillSourceError("Check your Vault and remove Secret values from the Skill.", 400);
  if (payload.review.source !== "upload")
    logEvent("info", "skills.reviewed", { userId, skill: payload.review.slug, sha: payload.review.commitSha });
  return payload.review;
}

export async function reviewSkillUpdate(userId: string, slug: string): Promise<SkillReview> {
  const existing = await findSkill(userId, slug);
  if (!existing) throw new NotFoundError("Skill not found");
  const input = inputOf(existing);
  const entry = await catalogUpdate(existing);
  if (entry === null) throw new SkillSourceError("The catalog has no update for this Skill.", 409);
  if (entry) input.ref = input.expectedCommit = entry.commitSha;
  const payload = await buildSkillReview(input, { ...sourceOptions(), exactPath: true });
  if (entry) {
    payload.review.catalog = entry;
    payload.review.ref = existing.ref;
  }
  payload.review.slug = existing.slug;
  payload.review.checks = await safetyChecks(payload.review);
  await compare(payload, existing);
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

/** D1 evaluates the checks in the same statement that makes the staged files available. */
function installAllowed(review: SkillReview) {
  if (review.source === "upload") return sql`1`;
  const pin = sql`c.repo = ${review.repo.toLowerCase()} AND c.path = ${review.path} AND c.commit_sha = ${review.commitSha}`;
  const safe = sql`NOT EXISTS (
    SELECT 1 FROM skill_stops WHERE repo = ${review.repo.toLowerCase()} AND path = ${review.path}
      AND NOT EXISTS (SELECT 1 FROM skill_catalog c WHERE ${pin} AND c.safe_after_stop=1)
  ) AND NOT EXISTS (
    SELECT 1 FROM skill_catalog c, json_each(c.metadata, '$.checks') verdict
    WHERE ${pin} AND json_extract(verdict.value, '$.result') = 'fail'
  )`;
  if (!review.catalog) return safe;
  return sql`${safe} AND EXISTS (
    SELECT 1 FROM skill_catalog c WHERE ${pin} AND c.id = ${review.catalog.id} AND c.status = 'live'
  )`;
}

/**
 * Null when the installed Skill changed after the review: an old review must not replace a newer version.
 * `confirmSourceChange`: the User saw `replacesSource` and confirmed it.
 */
export async function installSkill(
  userId: string,
  payload: SkillReviewPayload,
  confirmSourceChange = false,
  keepInstalled = false,
): Promise<Skill | null> {
  const { review } = payload;
  // A review from before Duck Bot saved the branch does not say which one it read.
  if (review.ref === undefined) return null;
  const existing = await findSkill(userId, review.slug);
  const checks = await safetyChecks(review);
  const failed = [...checks, ...(review.checks ?? [])].find((check) => check.result === "fail");
  if (failed)
    throw new SkillSourceError(
      `${failed.name} failed the safety check. ${failed.reason || "You cannot install this version."}`,
      400,
    );
  if (review.catalog) {
    const current = await publishedSkill(review.catalog.id);
    if (
      !current ||
      current.commitSha !== review.commitSha ||
      current.repo !== review.repo.toLowerCase() ||
      current.path !== review.path
    )
      throw new SkillSourceError("The catalog changed. Review the Skill again.", 409);
  }
  if (keepInstalled && existing) return sameSkillPin(existing, review) ? toSkill(existing) : null;
  const installed = existing?.commitSha ?? null;
  if (installed !== review.updatesCommitSha && installed !== review.commitSha) return null;
  if (existing && !sameSkillOrigin(existing, review)) {
    // The User must confirm the source that is installed now, not an earlier one.
    if (!review.replacesSource || !sameSkillOrigin(existing, review.replacesSource)) return null;
    if (!confirmSourceChange)
      throw new SkillSourceError(
        "This Skill has a different source than the installed one. Update the app to confirm it, or remove the installed Skill first.",
        400,
      );
  }
  const prefix = skillR2Prefix(userId, review.slug, review.commitSha);
  try {
    for (const [path, data] of Object.entries(payload.files)) {
      await env.R2.put(`${prefix}${path}`, fromBase64(data));
    }
  } catch (error) {
    await deletePrefix(prefix);
    throw error;
  }
  const files = review.files.map((f) => ({ path: f.path, size: f.size, isScript: f.isScript }));
  const values = {
    name: review.name,
    description: review.description,
    source: review.source,
    repo: review.repo,
    path: review.path,
    ref: review.ref,
    catalogId: review.catalog?.id ?? null,
    commitSha: review.commitSha,
    r2Prefix: prefix,
    files,
    actionClasses: review.actionClasses,
    installedAt: new Date(),
  };
  const allowed = installAllowed(review);
  const write = existing
    ? await db
        .update(schema.skills)
        .set(values)
        .where(and(eq(schema.skills.id, existing.id), eq(schema.skills.r2Prefix, existing.r2Prefix), allowed))
        .run()
    : await db.run(sql`
        INSERT INTO skills (id, user_id, slug, name, description, source, repo, path, ref, catalog_id, commit_sha,
                            r2_prefix, files, action_classes, installed_at)
        SELECT ${"skl_" + crypto.randomUUID()}, ${userId}, ${review.slug}, ${review.name}, ${review.description},
               ${review.source}, ${review.repo}, ${review.path}, ${review.ref}, ${values.catalogId}, ${review.commitSha},
               ${prefix}, ${JSON.stringify(files)}, ${JSON.stringify(review.actionClasses)}, ${values.installedAt.getTime()}
        WHERE ${allowed}
        ON CONFLICT(user_id, slug) DO NOTHING
      `);
  if (write.meta.changes === 0) {
    await deletePrefix(prefix);
    return null;
  }
  if (existing) await deletePrefix(existing.r2Prefix);
  if (payload.review.source !== "upload")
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
  if (existing.source !== "upload") logEvent("info", "skills.removed", { userId, skill: slug });
  return true;
}
