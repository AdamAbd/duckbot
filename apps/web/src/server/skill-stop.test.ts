import { expect, it, vi } from "vite-plus/test";
import { CatalogChange } from "@duckbot/domain";
import { skillStopReason } from "../../../../packages/harness/src/skills/stop";
import { testD1 } from "./test-d1";
import { adminSkills, createDraft, listCatalog, publishSkill, stopSkill } from "./skill-catalog";
vi.mock("./env", () => ({ env: {} }));
import { env } from "./env";

it("stops each version of a folder and rejects stale or empty stops", async () => {
  env.DB = testD1().binding as unknown as D1Database;
  const pin = { repo: "Acme/tools", path: "tools/demo", commitSha: "a".repeat(40) };
  const draft = await createDraft({
    ...pin,
    slug: "demo",
    name: "Demo",
    description: "Show files",
    files: [],
    actionClasses: [],
  });
  const live = (await publishSkill(draft.id, draft.revision))!;
  const reason = "Unsafe script";
  expect(CatalogChange.safeParse({ action: "stop", id: live.id, revision: live.revision, reason: " " }).success).toBe(
    false,
  );
  expect(await stopSkill(live.id, draft.revision, reason)).toBeNull();
  expect(await skillStopReason(env.DB, pin)).toBeNull();
  expect(await stopSkill(live.id, live.revision, reason)).toMatchObject({ status: "stopped", stopReason: reason });
  expect(await adminSkills()).toMatchObject([{ status: "stopped", stopReason: reason }]);
  expect(await listCatalog()).toEqual([]);
  expect(await skillStopReason(env.DB, pin)).toBe(reason);
  expect(await skillStopReason(env.DB, { ...pin, commitSha: "b".repeat(40) })).toBe(reason);
  expect(await skillStopReason(env.DB, { ...pin, path: "other" })).toBeNull();
  expect(await skillStopReason({} as D1Database, pin)).toBeTruthy();
});
