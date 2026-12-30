import { AdminSkill, CatalogSkill, type CatalogEdit, type SkillReview } from "@duckbot/domain";
import { env } from "./env";

type Pin = Pick<CatalogSkill, "repo" | "path" | "commitSha">;
type Row = Pin & Pick<AdminSkill, "id" | "revision" | "status"> & { metadata: string };
const select = "SELECT id,repo,path,commit_sha AS commitSha,status,revision,metadata FROM skill_catalog";
const today = () => new Date().toISOString().slice(0, 10);

function unpack({ metadata, ...row }: Row) {
  return AdminSkill.parse({ ...JSON.parse(metadata), ...row });
}
const metadata = AdminSkill.omit({ id: true, repo: true, path: true, commitSha: true, status: true, revision: true });
function pack(entry: AdminSkill) {
  return JSON.stringify(metadata.parse(entry));
}
async function find(where: string, ...values: string[]) {
  const row = await env.DB.prepare(select + " WHERE " + where)
    .bind(...values)
    .first<Row>();
  return row ? unpack(row) : null;
}
async function byPin({ repo, path, commitSha }: Pin) {
  return find("repo=? AND path=? AND commit_sha=?", repo.toLowerCase(), path, commitSha);
}
/** Safety checks apply to a fixed source even if the owner hides the listing. */
export async function catalogVersion(pin: Pin) {
  const row = await byPin(pin);
  return row ? CatalogSkill.parse(row) : null;
}
export async function publishedSkill(id: string) {
  const row = await find("id=? AND status='live'", id);
  return row ? CatalogSkill.parse(row) : null;
}
export async function adminSkills(liveOnly = false) {
  const rows = await env.DB.prepare(select + (liveOnly ? " WHERE status='live'" : "")).all<Row>();
  return rows.results
    .map(unpack)
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
export async function listCatalog() {
  return (await adminSkills(true)).map((row) => CatalogSkill.parse(row));
}

export async function createDraft(
  review: Pin & Pick<SkillReview, "slug" | "name" | "description" | "files" | "actionClasses">,
) {
  const { repo, path, commitSha, slug, files, actionClasses } = review;
  const draft = AdminSkill.parse({
    id: crypto.randomUUID(),
    repo: repo.toLowerCase(),
    path,
    commitSha,
    slug,
    publisher: repo.split("/")[0],
    name: review.name.trim().slice(0, 100) || slug,
    description: review.description.trim().slice(0, 320) || review.name.trim().slice(0, 320) || slug,
    topic: "Code",
    rank: (await listCatalog()).length + 1,
    checks: [],
    status: "draft",
    revision: 1,
    installs: 0,
    installsAt: today(),
    stars: null,
    starsAt: null,
    fileCount: files.length,
    bytes: files.reduce((sum, file) => sum + file.size, 0),
    actions: actionClasses,
  });
  await env.DB.prepare(
    "INSERT INTO skill_catalog(id,repo,path,commit_sha,status,revision,metadata) VALUES(?,?,?,?,'draft',1,?) ON CONFLICT(repo,path,commit_sha) DO NOTHING",
  )
    .bind(draft.id, draft.repo, path, commitSha, pack(draft))
    .run();
  // Reopening the same pin must never clear the checks.
  return (await byPin(draft))!;
}

async function change(id: string, revision: number, apply: (entry: AdminSkill) => AdminSkill | null) {
  const entry = await find("id=?", id);
  if (!entry || entry.revision !== revision) return null;
  const next = apply(entry);
  if (!next) return null;
  const write = await env.DB.prepare(
    "UPDATE skill_catalog SET status=?,metadata=?,revision=revision+1 WHERE id=? AND revision=?",
  )
    .bind(next.status, pack(next), id, revision)
    .run();
  return write.meta.changes === 1 ? { ...next, revision: revision + 1 } : null;
}

export async function publishSkill(id: string, revision: number): Promise<AdminSkill | null> {
  const entry = await find("id=?", id);
  if (!entry || entry.revision !== revision || entry.checks.some((check) => check.result === "fail")) return null;
  // Change both rows in one statement. The revision guard also protects the old listing from stale requests.
  const result = await env.DB.prepare(`UPDATE skill_catalog
 SET status=CASE WHEN id=? THEN 'live' ELSE 'off' END, revision=revision+1
 WHERE repo=? AND path=? AND (id=? OR status='live')
 AND EXISTS(SELECT 1 FROM skill_catalog AS target WHERE target.id=? AND target.revision=?)`)
    .bind(id, entry.repo, entry.path, id, id, revision)
    .run();
  return result.meta.changes ? { ...entry, status: "live", revision: revision + 1 } : null;
}
export function hideSkill(id: string, revision: number) {
  return change(id, revision, (entry) => (entry.status === "live" ? { ...entry, status: "off" } : null));
}
export function saveSkill(id: string, revision: number, fields: CatalogEdit) {
  return change(id, revision, (entry) => {
    const day = today();
    const checks = fields.checks.map((check) => {
      const before = entry.checks.find((old) => old.name === check.name);
      return { ...check, date: before?.result === check.result && before.reason === check.reason ? before.date : day };
    });
    return {
      ...entry,
      ...fields,
      checks,
      status: entry.status === "live" && checks.some((check) => check.result === "fail") ? "off" : entry.status,
      installsAt: fields.installs === entry.installs ? entry.installsAt : day,
      starsAt: fields.stars === null ? null : fields.stars === entry.stars ? entry.starsAt : day,
    };
  });
}

/** Invalidate each editor of this source in the same transaction as the stop. */
export async function stopSkill(id: string, revision: number, reason: string): Promise<AdminSkill | null> {
  const entry = await find("id=?", id);
  if (!entry || entry.revision !== revision || (entry.status !== "live" && entry.status !== "off")) return null;
  const stopReason = AdminSkill.shape.stopReason.unwrap().safeParse(reason);
  if (!stopReason.success) return null;
  const stopped = { ...entry, status: "stopped" as const, stopReason: stopReason.data, revision: revision + 1 };
  const [, write] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO skill_stops(repo,path,reason,safe_commit)
      SELECT repo,path,?,NULL FROM skill_catalog WHERE id=? AND revision=?
      ON CONFLICT(repo,path) DO UPDATE SET reason=excluded.reason,safe_commit=NULL`).bind(
      stopped.stopReason,
      id,
      revision,
    ),
    env.DB.prepare(`UPDATE skill_catalog SET revision=revision+1,
      status=CASE WHEN id=? THEN 'stopped' WHEN status IN ('live','stopped') THEN 'off' ELSE status END,
      metadata=CASE WHEN id=? THEN ? ELSE json_remove(metadata,'$.stopReason') END
      WHERE repo=? AND path=? AND EXISTS(SELECT 1 FROM skill_catalog AS target WHERE target.id=? AND target.revision=?)
      RETURNING id`).bind(id, id, pack(stopped), entry.repo, entry.path, id, revision),
  ]);
  return write?.results.length ? stopped : null;
}
