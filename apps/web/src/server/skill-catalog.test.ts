import { expect, it, vi } from "vite-plus/test";
import { testD1 } from "./test-d1";
import { catalogVersion, createDraft, listCatalog, publishSkill } from "./skill-catalog";
vi.mock("./env", () => ({ env: {} }));
import { env } from "./env";

it("keeps drafts private and publishes only a fixed version with no failed check", async () => {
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
