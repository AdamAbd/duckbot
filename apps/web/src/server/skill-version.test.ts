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
  expect(await catalogUpdate({ ...source, catalogId: live.id })).toBeNull();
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

it("keeps safe versions usable until another stop", async () => {
  await stop();
  const versions: AdminSkill[] = [];
  for (const letter of ["b", "c"]) {
    const draft = await createDraft({ ...source, commitSha: letter.repeat(40) });
    const checked = await check(draft, "pass");
    versions.push((await publishSkill(checked.id, checked.revision))!);
  }
  expect(await skillStopReason(env.DB, source)).toBe("Unsafe script");
  for (const version of versions) expect(await skillStopReason(env.DB, version)).toBeNull();
  const latest = versions[1]!;
  await stopSkill(latest.id, latest.revision, "New problem");
  for (const version of versions) expect(await skillStopReason(env.DB, version)).toBe("New problem");
});

it("keeps direct GitHub updates separate from a catalog installation of the same commit", async () => {
  env.DB = testD1().binding as unknown as D1Database;
  const draft = await createDraft(source);
  await publishSkill(draft.id, draft.revision);
  const direct = { ...source, ref: null, catalogId: null };
  expect(await catalogUpdate(direct)).toBeUndefined();
  expect(await catalogUpdate({ ...direct, catalogId: draft.id })).toBeNull();
});

it("restores only the checked replacement when an earlier stop still applies", async () => {
  await stop();
  const draft = await createDraft({ ...source, commitSha: "b".repeat(40) });
  const checked = await check(draft, "pass");
  const live = (await publishSkill(checked.id, checked.revision))!;
  const stopped = (await stopSkill(live.id, live.revision, "Check the replacement"))!;
  expect(await skillStopReason(env.DB, live)).toBe("Check the replacement");
  expect(await publishSkill(stopped.id, stopped.revision)).toMatchObject({ status: "live" });
  expect(await skillStopReason(env.DB, live)).toBeNull();
  expect(await skillStopReason(env.DB, source)).toBe("Unsafe script");
  expect(await skillStopReason(env.DB, { ...source, commitSha: "c".repeat(40) })).toBe("Unsafe script");
  expect(await catalogUpdate(source)).toMatchObject({ id: live.id });
});
