import { SKILL_CHECKS, type AdminSkill } from "@duckbot/domain";
import { expect, it, vi } from "vite-plus/test";
import { skillStopReason } from "../../../../packages/harness/src/skills/stop";
import { testD1 } from "./test-d1";
import {
  adminSkills,
  catalogUpdate,
  createDraft,
  hideSkill,
  listCatalog,
  publishSkill,
  saveSkill,
  stopSkill,
} from "./skill-catalog";
vi.mock("./env", () => ({ env: {} }));
import { env } from "./env";

const source = {
  repo: "acme/tools",
  path: "demo",
  commitSha: "a".repeat(40),
  slug: "demo",
  name: "Demo",
  description: "Read files",
  files: [],
  actionClasses: [],
};

async function stop() {
  env.DB = testD1().binding as unknown as D1Database;
  const draft = await createDraft(source);
  const live = (await publishSkill(draft.id, draft.revision))!;
  return (await stopSkill(live.id, live.revision, "Unsafe script"))!;
}

async function check(entry: AdminSkill, result: "pass" | "warn") {
  return (await saveSkill(entry.id, entry.revision, {
    ...entry,
    checks: SKILL_CHECKS.map((name) => ({ name, result })),
  }))!;
}

it("requires every result to pass to turn a stopped Skill back on", async () => {
  const stopped = await stop();
  expect(await hideSkill(stopped.id, stopped.revision)).toBeNull();
  expect(await publishSkill(stopped.id, stopped.revision)).toBeNull();
  const warned = await check(stopped, "warn");
  expect(await publishSkill(warned.id, warned.revision)).toBeNull();
  const passed = await check(warned, "pass");
  const live = (await publishSkill(passed.id, passed.revision))!;
  expect(live.status).toBe("live");
  expect(await skillStopReason(env.DB, source)).toBeNull();
  expect((await adminSkills())[0]?.stopReason).toBeUndefined();
  expect(await catalogUpdate({ ...source, commitSha: "c".repeat(40) })).toBeUndefined();
  const hidden = (await hideSkill(live.id, live.revision))!;
  expect(await listCatalog()).toEqual([]);
  expect(await catalogUpdate(source)).toBeNull();
  expect(await publishSkill(hidden.id, hidden.revision)).toMatchObject({ status: "live" });
});

it("offers a safe replacement to all stopped pins and keeps old commits blocked", async () => {
  const stopped = await stop();
  const next = await createDraft({ ...source, commitSha: "b".repeat(40) });
  expect(await publishSkill(next.id, next.revision)).toBeNull();
  const safe = await check(next, "pass");
  expect(await publishSkill(next.id, safe.revision)).toMatchObject({ status: "live" });
  expect(await publishSkill(stopped.id, stopped.revision)).toBeNull();
  expect(await skillStopReason(env.DB, source)).toBe("Unsafe script");
  expect(await skillStopReason(env.DB, next)).toBeNull();
  expect(await catalogUpdate(source)).toMatchObject({ id: next.id });
  expect(await catalogUpdate({ ...source, commitSha: "c".repeat(40) })).toMatchObject({ id: next.id });
  expect(await catalogUpdate(next)).toBeNull();
  expect(await listCatalog()).toMatchObject([{ id: next.id }]);
});
