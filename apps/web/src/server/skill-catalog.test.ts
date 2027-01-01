import { activity, deliverActivity } from "../../../../packages/harness/src/observability/activity";
import { adminAnalytics } from "./admin-analytics";
import { expect, it, vi } from "vite-plus/test";
import { testD1 } from "./test-d1";
import {
  adminSkills,
  catalogVersion,
  createDraft,
  listCatalog,
  publishSkill,
  saveSkill,
  publishedSkill,
  hideSkill,
} from "./skill-catalog";
vi.mock("./env", () => ({ env: {} }));
import { env } from "./env";

it("keeps drafts private and publishes a fixed version with missing results", async () => {
  env.DB = testD1().binding as unknown as D1Database;
  const pin = { repo: "acme/tools", path: "tools/demo", commitSha: "a".repeat(40) };
  expect(await listCatalog()).toEqual([]);
  const draft = await createDraft({
    ...pin,
    slug: "demo",
    name: "Demo",
    description: "Show files",
    files: [],
    actionClasses: [],
  });
  expect(await listCatalog()).toEqual([]);
  expect(await catalogVersion({ ...pin, commitSha: "b".repeat(40) })).toBeNull();
  expect(await publishSkill(draft.id, draft.revision)).toBeTruthy();
  expect(await listCatalog()).toMatchObject([{ ...pin, checks: [], publisher: "acme" }]);
});

it("rejects stale publication and keeps safety results for hidden versions", async () => {
  env.DB = testD1().binding as unknown as D1Database;
  const review = {
    repo: "Acme/tools",
    path: "skills/demo",
    commitSha: "a".repeat(40),
    slug: "demo",
    name: "Demo",
    description: "Read files",
    files: [],
    actionClasses: [],
  };
  const item = await createDraft(review);
  const edit = {
    name: "Demo",
    description: "Read files",
    topic: "Files",
    rank: 3,
    installs: 123,
    stars: 42,
    checks: [{ name: "Socket", result: "fail", reason: "Unsafe script" }],
  } as const;
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-12-30T23:59Z"));
    const saved = await saveSkill(item.id, item.revision, { ...edit, checks: [...edit.checks] });
    expect(saved).toMatchObject({
      installsAt: "2026-12-30",
      starsAt: "2026-12-30",
      checks: [{ date: "2026-12-30", result: "fail" }],
    });
    expect(await publishSkill(item.id, item.revision)).toBeNull();
    expect(await publishSkill(item.id, saved!.revision)).toBeNull();
    expect(await createDraft({ ...review, repo: "acme/tools" })).toEqual(saved);
    expect(await publishedSkill(item.id)).toBeNull();
    expect((await catalogVersion(review))?.checks[0]?.result).toBe("fail");
    expect((await createDraft({ ...review, commitSha: "b".repeat(40) })).checks).toEqual([]);
    vi.setSystemTime(new Date("2026-12-31T00:01Z"));
    const fixed = await saveSkill(item.id, saved!.revision, {
      ...edit,
      stars: 43,
      checks: [{ name: "Socket", result: "warn" }],
    });
    expect(fixed).toMatchObject({
      installsAt: "2026-12-30",
      starsAt: "2026-12-31",
      checks: [{ date: "2026-12-31", result: "warn" }],
    });
    const live = await publishSkill(item.id, fixed!.revision);
    expect(await publishedSkill(item.id)).toMatchObject({ topic: "Files", installs: 123, rank: 3 });
    expect(await hideSkill(item.id, live!.revision)).toMatchObject({ status: "off" });
    expect(await listCatalog()).toEqual([]);
    expect((await catalogVersion(review))?.checks[0]?.result).toBe("warn");
  } finally {
    vi.useRealTimers();
  }
});

it("replaces only the published version of the same folder and keeps its checks", async () => {
  env.DB = testD1().binding as unknown as D1Database;
  const review = {
    repo: "acme/tools",
    path: "demo",
    commitSha: "a".repeat(40),
    slug: "demo",
    name: "Demo",
    description: "Read files",
    files: [],
    actionClasses: [],
  };
  const first = await createDraft(review);
  const saved = await saveSkill(first.id, first.revision, {
    name: "Demo",
    description: "Read files",
    topic: "Files",
    rank: 1,
    installs: 22,
    stars: null,
    checks: [{ name: "Socket", result: "warn" }],
  });
  const prior = await publishSkill(first.id, saved!.revision);
  const other = await createDraft({ ...review, path: "other" });
  await publishSkill(other.id, other.revision);
  const next = await createDraft({ ...review, commitSha: "b".repeat(40) });
  expect(await publishSkill(next.id, next.revision + 1)).toBeNull();
  expect(await publishedSkill(first.id)).toBeTruthy();
  expect(await publishSkill(next.id, next.revision)).toBeTruthy();
  expect(await publishedSkill(first.id)).toBeNull();
  expect(await publishedSkill(other.id)).toBeTruthy();
  expect(await publishedSkill(next.id)).toBeTruthy();
  expect((await catalogVersion(review))?.checks[0]?.result).toBe("warn");
  expect(await publishSkill(first.id, prior!.revision)).toBeNull();
});

it("switches every live Skill together and counts only catalog versions without private content", async () => {
  const { d1, binding } = testD1();
  env.DB = binding as unknown as D1Database;
  d1.exec("INSERT INTO user(id,name,email) VALUES('private-user','private-name','private@example.test')");
  d1.exec("CREATE TABLE d1_migrations(name TEXT, applied_at TEXT)");
  d1.exec("INSERT INTO d1_migrations VALUES('0021_admin_activity.sql','2026-01-01')");
  const sha = "d".repeat(40);
  const ids: string[] = [];
  for (const name of ["First", "Second"]) {
    const draft = await createDraft({
      repo: "acme/demo",
      path: name,
      commitSha: sha,
      name,
      description: "Description",
      slug: name.toLowerCase(),
      files: [],
      actionClasses: [],
    });
    const saved = await saveSkill(draft.id, draft.revision, {
      name,
      description: "Description",
      topic: "Code",
      rank: draft.rank,
      installs: 500,
      stars: null,
      checks: [],
    });
    await publishSkill(draft.id, saved!.revision);
    ids.push(draft.id);
  }
  const install = d1.prepare(
    "INSERT INTO skills (id,user_id,slug,name,source,repo,path,commit_sha,r2_prefix,files,action_classes) VALUES(?,'private-user',?,'private-title',?,'acme/demo',?,?,'private-files','[]','[]')",
  );
  install.run("1", "demo", "github", "First", sha);
  install.run("2", "private-upload", "upload", "Second", sha);
  install.run("3", "private-github", "github", "private-folder", sha);
  const run = activity(Date.now(), { botId: "private-bot", runId: "private-run", failed: true });
  if (!("digest" in run)) throw new Error("Missing Run");
  for (const failed of [false, true, false]) {
    await deliverActivity(
      env.DB,
      "private-user",
      { ...run, failed, catalogs: [ids[0]!, "private-id"], features: ["Skills"] },
      async () => {
        throw new Error("Unexpected retry");
      },
    );
  }
  d1.exec("DELETE FROM skills");
  expect(await listCatalog()).toMatchObject([{ installs: 500 }, { installs: 500 }]);
  d1.exec("INSERT INTO catalog_settings(id,counted) VALUES(1,1)");
  expect(await listCatalog()).toMatchObject([{ installs: 1 }, { installs: 0 }]);
  expect(await publishedSkill(ids[0]!)).toMatchObject({ installs: 1 });
  const rows = await adminSkills();
  expect(rows).toMatchObject([
    { installs: 500, counts: { added: 1, removed: 1, used: 1, runs: 1, failed: 1, counted: true } },
    { counts: { added: 0, removed: 0 } },
  ]);
  expect(rows[0]).toMatchObject({
    counts: { addedWeek: 1, removedWeek: 1, runsWeek: 1, failedWeek: 1, previousRuns: 0, previousFailed: 0 },
  });
  d1.exec("UPDATE admin_skill_events SET date=date('now','-7 days')");
  expect((await adminSkills())[0]).toMatchObject({
    counts: { addedWeek: 0, removedWeek: 0, used: 0, runsWeek: 0, failedWeek: 0, previousRuns: 1, previousFailed: 1 },
  });
  d1.exec("UPDATE admin_skill_events SET date=date('now','-14 days')");
  expect((await adminSkills())[0]).toMatchObject({ counts: { previousRuns: 0, previousFailed: 0 } });
  d1.exec("UPDATE admin_skill_events SET date=date('now')");
  const report = await adminAnalytics(env.DB, 7);
  expect(report.topSkills).toEqual([{ label: "First", count: 1 }]);
  const events = d1.prepare("SELECT catalog_id,action,digest FROM admin_skill_events").all();
  expect(events).toHaveLength(3);
  expect(JSON.stringify([report, rows, events])).not.toContain("private-");
  d1.exec("UPDATE catalog_settings SET counted=0");
  expect(await listCatalog()).toMatchObject([{ installs: 500 }, { installs: 500 }]);
  d1.exec("DELETE FROM user");
  expect(d1.prepare("SELECT * FROM admin_skill_events").all()).toEqual([]);
});
