import { AdminBot, ReadyPublication, type ReadyDraft, type RouteBody } from "@duckbot/data";
import { buildSkillReview, skillStopReason } from "@duckbot/harness";
import { botBySlug, hubStub } from "./bots";
import { env } from "./env";
import { adminSkill } from "./skill-catalog";

type Row = {
  id: string;
  revision: string;
  version: number;
  draft: string;
  test: string | null;
  publication: string | null;
};
function unpack(row: Row) {
  return AdminBot.parse({
    ...row,
    live: row.publication !== null,
    draft: JSON.parse(row.draft),
    test: row.test && JSON.parse(row.test),
  });
}
export async function adminBots() {
  const rows = await env.DB.prepare(
    `SELECT * FROM ready_bots b WHERE version=(SELECT max(version) FROM ready_bots WHERE id=b.id)`,
  ).all<Row>();
  return rows.results.map(unpack);
}

// Only this projection is for Settings. Never include fixtures, expected answers or test results.
export async function publishedBots() {
  const rows = await env.DB.prepare(`SELECT id,version,publication FROM ready_bots b WHERE publication IS NOT NULL
    AND version=(SELECT max(version) FROM ready_bots WHERE id=b.id AND publication IS NOT NULL)`).all<
    Pick<Row, "id" | "version" | "publication">
  >();
  return rows.results.map(({ id, version, publication }) => ({
    id,
    version,
    ...ReadyPublication.parse(JSON.parse(publication!)),
  }));
}

async function safeText(owner: string, value: unknown) {
  const hub = await hubStub(owner);
  const fields: string[] = [];
  JSON.stringify(value, (_key, item: unknown) => {
    if (typeof item === "string") fields.push(item);
    return item;
  });
  const review = await hub.reviewBotShare({
    name: "Catalog",
    character: "chief-of-staff",
    instructions: fields.join("\n"),
    skills: [],
    routines: [],
  });
  return review.issues.length === 0;
}

async function checkedSkill(id: string) {
  const skill = await adminSkill(id);
  if (
    !skill ||
    skill.status !== "live" ||
    !skill.checks.length ||
    skill.checks.some((c) => c.result !== "pass") ||
    (await skillStopReason(env.DB, skill))
  )
    return null;
  const { repo, path, commitSha, slug, name, revision } = skill;
  const { files } = await buildSkillReview(
    { source: "github", repo, path, ref: commitSha, expectedCommit: commitSha },
    { exactPath: true, apiUrl: env.GITHUB_API_URL || undefined, rawUrl: env.GITHUB_RAW_URL || undefined },
  );
  const decode = (text: string) => new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));
  const manifest = files["SKILL.md"];
  if (!manifest) return null;
  return {
    id,
    revision,
    source: {
      source: "github" as const,
      repo,
      path,
      commitSha,
      slug,
      name,
      manifest: decode(manifest),
      additionalText: Object.entries(files)
        .filter(([file]) => file !== "SKILL.md")
        .map(([, value]) => decode(value)),
    },
  };
}

async function reviewDraft(owner: string, draft: ReadyDraft) {
  const pins = [];
  for (const id of draft.skills) {
    const pin = await checkedSkill(id);
    if (!pin) return null;
    pins.push(pin);
  }
  if (new Set(pins.map((p) => p.source.slug)).size !== pins.length) return null;
  const hub = await hubStub(owner);
  const { snapshot, issues } = await hub.reviewBotShare({
    name: draft.name,
    character: draft.character,
    instructions: draft.instructions,
    apps: draft.apps.map((app) => app.toolkit),
    skills: pins.map((p) => p.source),
    routines: draft.routines.map((r) => ({ ...r, watched: false, catchUp: "run-once" })),
  });
  if (issues.length) return null;
  return { snapshot, pins };
}

async function release(owner: string, bot: AdminBot, changes: string) {
  const { draft, test } = bot;
  if (!test || test.results.length !== draft.examples.length || !test.results.every((result) => result.passed))
    return null;
  const checked = await reviewDraft(owner, draft);
  if (!checked || !(await safeText(owner, [draft, changes]))) return null;
  const { pins, snapshot } = checked;
  const publication = ReadyPublication.parse({
    ...draft,
    snapshot,
    changes,
    questions: draft.examples.map((e) => e.question),
  });
  // Recheck the exact Skill rows in the same write. A stop or edit changes their revision.
  const guards = pins
    .map(() => " AND EXISTS (SELECT 1 FROM skill_catalog WHERE id=? AND revision=? AND status='live')")
    .join("");
  return env.DB.prepare(
    "UPDATE ready_bots SET publication=? WHERE id=? AND revision=? AND publication IS NULL" + guards + " RETURNING *",
  )
    .bind(JSON.stringify(publication), bot.id, bot.revision, ...pins.flatMap((pin) => [pin.id, pin.revision]))
    .first<Row>();
}

async function insert(id: string, version: number, draft: ReadyDraft) {
  return env.DB.prepare(
    "INSERT INTO ready_bots(id,version,revision,draft) VALUES(?,?,?,?) ON CONFLICT DO NOTHING RETURNING *",
  )
    .bind(id, version, crypto.randomUUID(), JSON.stringify(draft))
    .first<Row>();
}

async function change(owner: string, input: RouteBody<"changeReadyBot">) {
  if ("draft" in input && !(await safeText(owner, input.draft))) return null;
  if (input.action === "create") return insert(crypto.randomUUID(), 1, input.draft);
  const { id, revision } = input;
  const row = await env.DB.prepare("SELECT * FROM ready_bots WHERE id=? AND revision=?")
    .bind(id, revision)
    .first<Row>();
  if (!row) return null;
  const bot = unpack(row);
  if (input.action === "save") {
    if (bot.live) return insert(id, bot.version + 1, input.draft);
    return env.DB.prepare(
      "UPDATE ready_bots SET draft=?,revision=?,test=NULL WHERE id=? AND revision=? AND publication IS NULL RETURNING *",
    )
      .bind(JSON.stringify(input.draft), crypto.randomUUID(), id, revision)
      .first<Row>();
  }
  if (bot.live) return null;
  if (input.action === "publish") return release(owner, bot, input.changes);
  const { draft } = bot;
  if (!(await safeText(owner, draft))) return null;
  // Invalidate any previous pass before starting even if this request later times out.
  const next = crypto.randomUUID();
  const locked = await env.DB.prepare(
    "UPDATE ready_bots SET test=NULL,revision=? WHERE id=? AND revision=? AND publication IS NULL RETURNING id",
  )
    .bind(next, id, revision)
    .first();
  if (!locked) return null;
  const { stub } = await botBySlug(owner, "chief-of-staff");
  const results = [];
  const checked = await reviewDraft(owner, draft);
  const instructions = [draft.instructions, ...(checked?.pins.map((pin) => pin.source.manifest) ?? [])].join("\n\n");
  for (const example of draft.examples) {
    let blocked = !checked;
    for (const pin of checked?.pins ?? []) {
      if (await skillStopReason(env.DB, pin.source)) blocked = true;
    }
    results.push(
      blocked
        ? { answer: "Check each Skill before you run the test.", passed: false }
        : await stub.testCatalogExample(instructions, example),
    );
  }
  return env.DB.prepare(
    "UPDATE ready_bots SET test=?,revision=? WHERE id=? AND revision=? AND publication IS NULL RETURNING *",
  )
    .bind(JSON.stringify({ at: new Date().toISOString(), results }), crypto.randomUUID(), id, next)
    .first<Row>();
}

export async function changeReadyBot(owner: string, input: RouteBody<"changeReadyBot">) {
  const row = await change(owner, input);
  return row && unpack(row);
}

/** Recheck the published pins. A Skill can stop after the User opens the catalog. */
export async function readyForCopy(id: string, version: number) {
  const row = await env.DB.prepare(
    "SELECT publication,version FROM ready_bots WHERE id=? AND publication IS NOT NULL ORDER BY version DESC LIMIT 1",
  )
    .bind(id)
    .first<Pick<Row, "publication" | "version">>();
  if (!row?.publication || row.version !== version) return null;
  const bot = ReadyPublication.parse(JSON.parse(row.publication));
  for (const skill of bot.snapshot.skills) if (await skillStopReason(env.DB, skill)) return null;
  return bot.snapshot;
}
