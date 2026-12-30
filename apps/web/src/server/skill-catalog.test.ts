import { expect, it, vi } from "vite-plus/test";
import { testD1 } from "./test-d1";
import {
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
