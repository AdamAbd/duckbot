import { expect, it, vi, beforeEach } from "vite-plus/test";
import { SharedBot, type AdminBot, type ReadyDraft } from "@duckbot/data";
import { reviewShare, type ShareSource } from "../../../../packages/harness/src/hub/share-review";
import { changeReadyBot, publishedBots, readyForCopy } from "./ready-bots";
import { createDraft, publishSkill, saveSkill, stopSkill } from "./skill-catalog";
import { env } from "./env";
import { testD1 } from "./test-d1";

vi.mock("./env", () => ({ env: {} }));
vi.mock("@duckbot/harness", async () => ({
  ...(await import("../../../../packages/harness/src/skills/stop")),
  buildSkillReview: async () => ({ files: { "SKILL.md": btoa("Read reports") } }),
}));
vi.mock("./bots", () => ({
  hubStub: async (owner: string) => ({
    reviewBotShare: (source: ShareSource) => {
      expect(owner).toBe("owner");
      return reviewShare(source, ["private-value"]);
    },
  }),
  botBySlug: async (owner: string) => ({
    stub: {
      testCatalogExample: async () => ({ answer: "Test answer", passed: owner === "owner" }),
    },
  }),
}));
beforeEach(() => {
  env.DB = testD1().binding as unknown as D1Database;
});
const draft: ReadyDraft = {
  name: "Reports",
  description: "Read reports",
  character: "code-bot",
  instructions: "Read the sample report.",
  skills: [],
  limits: ["Only reads"],
  routines: [],
  topic: "Code",
  place: 1,
  apps: [
    { toolkit: "github", need: "Needed" },
    { toolkit: "gmail", need: "Optional" },
  ],
  examples: [{ question: "Read this report", expected: "Test answer", fixture: "test fixture" }],
};
const create = (fields: ReadyDraft) => changeReadyBot("owner", { action: "create", draft: fields });
const run = ({ id, revision }: AdminBot) => changeReadyBot("owner", { action: "test", id, revision });
const publish = ({ id, revision }: AdminBot) =>
  changeReadyBot("owner", { action: "publish", id, revision, changes: "Read reports." });

it("keeps owner data out of a fixed published version while the next draft changes", async () => {
  expect(await create({ ...draft, limits: ["private-value"] })).toBeNull();
  const original = await create(draft);
  expect(await publish(original!)).toBeNull();
  const tested = await run(original!);
  const live = await publish(tested!);
  const { id, revision } = live!;
  const next = await changeReadyBot("owner", { action: "save", id, revision, draft: { ...draft, name: "Changed" } });
  expect(next).toMatchObject({ version: 2, live: false, test: null });
  expect(await publish(next!)).toBeNull();
  const catalog = await publishedBots();
  expect(catalog).toMatchObject([
    { id, version: 1, topic: "Code", place: 1, apps: draft.apps, questions: ["Read this report"] },
  ]);
  expect(SharedBot.parse(catalog[0]!.snapshot)).toMatchObject({ name: "Reports", apps: ["github", "gmail"] });
  expect(JSON.stringify(catalog)).not.toMatch(/Test answer|test fixture|Changed/);
});

it("requires a checked public Skill and checks the stop again at publication", async () => {
  const skill = await createDraft({
    name: "Reports",
    slug: "reports",
    repo: "acme/tools",
    path: "reports",
    commitSha: "a".repeat(40),
    files: [],
    actionClasses: [],
    description: "Read reports",
  });
  const live = await publishSkill(skill.id, skill.revision);
  const original = await create({ ...draft, skills: [skill.id] });
  const tested = await run(original!);
  expect(await publish(tested!)).toBeNull();
  const checked = await saveSkill(skill.id, live!.revision, {
    name: skill.name,
    description: skill.description,
    topic: skill.topic,
    installs: 0,
    stars: null,
    rank: 1,
    checks: [{ name: "Socket", result: "pass" }],
  });
  const passed = await run(tested!);
  const another = await run((await create({ ...draft, skills: [skill.id] }))!);
  expect(await publish(passed!)).toMatchObject({ live: true });
  expect((await publishedBots())[0]?.snapshot.skills).toMatchObject([
    { source: "github", repo: "acme/tools", path: "reports", commitSha: skill.commitSha },
  ]);
  const published = (await publishedBots())[0]!;
  expect(await readyForCopy(published.id, published.version)).toEqual(published.snapshot);
  expect(await readyForCopy(published.id, published.version + 1)).toBeNull();
  await stopSkill(skill.id, checked!.revision, "Unsafe");
  expect(await readyForCopy(published.id, published.version)).toBeNull();
  expect(await publish(another!)).toBeNull();
});
