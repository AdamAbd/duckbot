import { AdminSkill, CatalogSkill, SKILL_CHECKS, type CatalogEdit, type SkillReview } from "@duckbot/domain";
import { env } from "./env";

type Pin = Pick<CatalogSkill, "repo" | "path" | "commitSha">;
type Row = Pin & Pick<AdminSkill, "id" | "revision" | "status"> & { metadata: string };
const select = "SELECT id,repo,path,commit_sha AS commitSha,status,revision,metadata FROM skill_catalog";
const publicCatalog = `SELECT c.*,CASE WHEN (SELECT counted FROM catalog_settings WHERE id=1)=1
    THEN (SELECT count(DISTINCT e.user_id) FROM skill_catalog v JOIN admin_skill_events e ON e.catalog_id=v.id
      WHERE v.repo=c.repo AND v.path=c.path AND e.action='added') END AS installs
    FROM (${select}) c WHERE c.status='live'`;
const today = () => new Date().toISOString().slice(0, 10);

function unpack({ metadata, ...row }: Row) {
  return AdminSkill.parse({ ...JSON.parse(metadata), ...row });
}
const metadata = AdminSkill.omit({
  id: true,
  repo: true,
  path: true,
  commitSha: true,
  status: true,
  revision: true,
  counts: true,
});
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
/** Undefined keeps direct sources on GitHub. Null means there is no published update. */
export async function catalogUpdate(pin: Pin & { catalogId?: string | null }) {
  const repo = pin.repo.toLowerCase();
  if (!pin.catalogId) {
    const stop = await env.DB.prepare("SELECT 1 FROM skill_stops WHERE repo=? AND path=?").bind(repo, pin.path).first();
    if (!stop) return undefined;
  }
  const live = await publicSkill("c.repo=? AND c.path=?", repo, pin.path);
  return live && live.commitSha !== pin.commitSha ? live : null;
}
export function adminSkill(id: string) {
  return find("id=?", id);
}

function publicEntry(row: Row, installs?: number | null) {
  const entry = unpack(row);
  return installs == null ? entry : { ...entry, installs, installsAt: today() };
}

async function publicSkill(where: string, ...values: string[]) {
  const row = await env.DB.prepare(publicCatalog + " AND " + where)
    .bind(...values)
    .first<Row & { installs: number | null }>();
  if (!row) return null;
  const { installs, ...fields } = row;
  return CatalogSkill.parse(publicEntry(fields, installs));
}

export function publishedSkill(id: string) {
  return publicSkill("c.id=?", id);
}
export async function adminSkills(liveOnly = false) {
  // Group all published versions by folder. Read the switch and the counts in one snapshot.
  const query = liveOnly
    ? publicCatalog
    : `WITH events AS (
        SELECT *, date BETWEEN date('now','-6 days') AND date('now') AS this_week,
          date BETWEEN date('now','-13 days') AND date('now','-7 days') AS previous_week
        FROM admin_skill_events
      ), totals AS (SELECT v.repo,v.path,
      count(DISTINCT CASE WHEN e.action='added' THEN e.user_id END) AS added,
      count(DISTINCT CASE WHEN e.action='removed' THEN e.user_id END) AS removed,
      count(DISTINCT CASE WHEN e.action='used' AND e.this_week THEN e.user_id END) AS used,
      count(DISTINCT CASE WHEN e.action='used' THEN e.digest END) AS runs,
      count(DISTINCT CASE WHEN e.action='added' AND e.this_week THEN e.user_id END) AS addedWeek,
      count(DISTINCT CASE WHEN e.action='removed' AND e.this_week THEN e.user_id END) AS removedWeek,
      count(DISTINCT CASE WHEN e.action='used' AND e.this_week THEN e.digest END) AS runsWeek,
      count(DISTINCT CASE WHEN e.failed=1 AND e.this_week THEN e.digest END) AS failedWeek,
      count(DISTINCT CASE WHEN e.action='used' AND e.previous_week THEN e.digest END) AS previousRuns,
      count(DISTINCT CASE WHEN e.failed=1 AND e.previous_week THEN e.digest END) AS previousFailed,
      count(DISTINCT CASE WHEN e.failed=1 THEN e.digest END) AS failed
      FROM skill_catalog v JOIN events e ON e.catalog_id=v.id GROUP BY v.repo,v.path)
    SELECT c.*,t.added,t.removed,t.used,t.runs,t.failed,t.addedWeek,t.removedWeek,t.runsWeek,t.failedWeek,t.previousRuns,t.previousFailed,(SELECT counted FROM catalog_settings WHERE id=1) AS counted
    FROM (${select}) c LEFT JOIN totals t ON c.repo=t.repo AND c.path=t.path`;
  type Counts = Omit<NonNullable<AdminSkill["counts"]>, "counted">;
  const rows = await env.DB.prepare(query).all<
    Row & Partial<Counts> & { installs?: number | null; counted?: number }
  >();
  return rows.results
    .map((row) => {
      if (liveOnly) {
        const { installs, ...entry } = row;
        return publicEntry(entry, installs);
      }
      return {
        ...unpack(row),
        counts: {
          counted: !!row.counted,
          added: row.added ?? 0,
          removed: row.removed ?? 0,
          used: row.used ?? 0,
          runs: row.runs ?? 0,
          failed: row.failed ?? 0,
          addedWeek: row.addedWeek ?? 0,
          removedWeek: row.removedWeek ?? 0,
          runsWeek: row.runsWeek ?? 0,
          failedWeek: row.failedWeek ?? 0,
          previousRuns: row.previousRuns ?? 0,
          previousFailed: row.previousFailed ?? 0,
        },
      };
    })
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
export async function listCatalog() {
  return (await adminSkills(true)).map((row) => CatalogSkill.parse(row));
}

export async function createDraft(
  review: Pin & Pick<SkillReview, "slug" | "name" | "description" | "files" | "actionClasses">,
) {
  const { repo, path, commitSha, slug, files, actionClasses } = review;
  const previous = await find("repo=? AND path=? AND status IN ('live','stopped')", repo.toLowerCase(), path);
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
    ...(previous && {
      name: previous.name,
      description: previous.description,
      topic: previous.topic,
      rank: previous.rank,
      installs: previous.installs,
      installsAt: previous.installsAt,
      stars: previous.stars,
      starsAt: previous.starsAt,
    }),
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
  const passed = SKILL_CHECKS.every((name) =>
    entry.checks.some((check) => check.name === name && check.result === "pass"),
  );
  const { repo, path } = entry;
  const guard = "EXISTS(SELECT 1 FROM skill_catalog AS target WHERE target.id=? AND target.revision=?)";
  const restore = entry.status === "stopped";
  if (restore && !passed) return null;
  const results = await env.DB.batch([
    ...(restore
      ? [
          // A replacement can lift only its own stop. Keep the earlier rule for all other commits.
          env.DB.prepare(
            `DELETE FROM skill_stops WHERE repo=? AND path=? AND previous_reason IS NULL AND ${guard}`,
          ).bind(repo, path, id, revision),
          env.DB.prepare(`UPDATE skill_stops SET reason=previous_reason, previous_reason=NULL
            WHERE repo=? AND path=? AND previous_reason IS NOT NULL AND ${guard}`).bind(repo, path, id, revision),
        ]
      : []),
    env.DB.prepare(`UPDATE skill_catalog
      SET status=CASE WHEN id=? THEN 'live' ELSE 'off' END,
          safe_after_stop=CASE WHEN id=? THEN EXISTS(
            SELECT 1 FROM skill_stops WHERE repo=? AND path=?
          ) ELSE safe_after_stop END,
          metadata=json_remove(metadata,'$.stopReason'), revision=revision+1
      WHERE repo=? AND path=? AND (id=? OR status IN ('live','stopped'))
      AND ${guard}
      AND (?=1 OR NOT EXISTS(SELECT 1 FROM skill_stops WHERE repo=? AND path=?))
      RETURNING id`).bind(id, id, repo, path, repo, path, id, id, revision, Number(passed), repo, path),
  ]);
  if (!results.at(-1)?.results.length) return null;
  return { ...entry, stopReason: undefined, status: "live", revision: revision + 1 };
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
    env.DB.prepare(`INSERT INTO skill_stops(repo,path,reason)
      SELECT repo,path,? FROM skill_catalog WHERE id=? AND revision=?
      ON CONFLICT(repo,path) DO UPDATE SET previous_reason=skill_stops.reason, reason=excluded.reason`).bind(
      stopped.stopReason,
      id,
      revision,
    ),
    env.DB.prepare(`UPDATE skill_catalog SET revision=revision+1, safe_after_stop=0,
      status=CASE WHEN id=? THEN 'stopped' WHEN status IN ('live','stopped') THEN 'off' ELSE status END,
      metadata=CASE WHEN id=? THEN ? ELSE json_remove(metadata,'$.stopReason') END
      WHERE repo=? AND path=? AND EXISTS(SELECT 1 FROM skill_catalog AS target WHERE target.id=? AND target.revision=?)
      RETURNING id`).bind(id, id, pack(stopped), entry.repo, entry.path, id, revision),
  ]);
  return write?.results.length ? stopped : null;
}
