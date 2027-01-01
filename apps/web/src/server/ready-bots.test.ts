import { readFileSync } from "node:fs";
import { drafts } from "../../e2e/screens/catalog-drafts";
import { makeReview } from "../../../../packages/harness/src/skills/github";
import { scriptedCatalogTest } from "../../../../packages/harness/src/testing/scripted-catalog";
import { expect, it, vi, beforeEach } from "vite-plus/test";
import { SharedBot, type AdminBot, ReadyDraft } from "@duckbot/data";
import { reviewShare, type ShareSource } from "../../../../packages/harness/src/hub/share-review";
import { adminBots, changeReadyBot, publishedBots, readyForCopy } from "./ready-bots";
import { createDraft, publishSkill, saveSkill, stopSkill } from "./skill-catalog";
import { env } from "./env";
import { testD1 } from "./test-d1";

function localSkill(path: string) {
  const bytes = readFileSync(new URL("../../../../" + path + "/SKILL.md", import.meta.url));
  return makeReview(
    new Map([["SKILL.md", bytes]]),
    {
      source: "github",
      repo: "adamabd/duckbot",
      ref: null,
      path,
      commitSha: "a".repeat(40),
    },
    "missing-name",
  );
}

vi.mock("./env", () => ({ env: {} }));
vi.mock("@duckbot/harness", async () => ({
  ...(await import("../../../../packages/harness/src/skills/stop")),
  buildSkillReview: async ({ repo, path }: { repo: string; path: string }) =>
    repo === "adamabd/duckbot" ? localSkill(path) : { files: { "SKILL.md": btoa("Read reports") } },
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
      testCatalogExample: owner === "owner" ? scriptedCatalogTest : undefined,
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
  expect(await readyForCopy(published.id, published.version)).toMatchObject({
    snapshot: published.snapshot,
    changes: "Read reports.",
    version: 1,
  });
  expect(await readyForCopy(published.id, published.version + 1)).toBeNull();
  await stopSkill(skill.id, checked!.revision, "Unsafe");
  expect(await readyForCopy(published.id, published.version)).toBeNull();
  expect(await publish(another!)).toBeNull();
});

it("keeps three starting Bots and two Bots in each topic in catalog order", () => {
  expect(drafts.map(({ topic }) => topic)).toEqual([
    "Start here",
    "Start here",
    "Start here",
    "Email and calendar",
    "Email and calendar",
    "Code",
    "Code",
    "Home and money",
    "Home and money",
  ]);
});

it.each(drafts)("tests all $name examples in Admin with checked Catalog versions", async (fields) => {
  expect(fields.examples.length).toBeGreaterThanOrEqual(2);
  expect(fields.skills.length).toBeGreaterThan(0);
  const ids = [];
  for (const slug of fields.skills) {
    const { review } = localSkill("catalog/skills/" + slug);
    expect(review).toMatchObject({ slug, actionClasses: ["read"], files: [{ path: "SKILL.md", isScript: false }] });
    const skill = await createDraft(review);
    const checked = await saveSkill(skill.id, skill.revision, {
      name: slug,
      description: slug,
      topic: skill.topic,
      installs: 0,
      stars: null,
      rank: skill.rank,
      checks: [{ name: "Socket", result: "pass" }],
    });
    expect(await publishSkill(skill.id, checked!.revision)).toMatchObject({ status: "live" });
    ids.push(skill.id);
  }
  const created = await create({ ...fields, skills: ids });
  const tested = await run(created!);
  expect(tested?.test?.results).toMatchObject(fields.examples.map(() => ({ passed: true })));
  expect(await publishedBots()).toEqual([]);
  // Exercise the publication gate in the isolated test database only.
  expect(await publish(tested!)).toMatchObject({ live: true });
  const [card] = await publishedBots();
  expect(card?.snapshot.skills.map((s) => s.slug)).toEqual(fields.skills);
  expect(card?.details).toBe(fields.details);
  expect(card?.questions).toEqual(fields.examples.map((e) => e.question));
});

it("turns off all published versions even while the owner edits a newer draft", async () => {
  const first = (await publish((await run((await create(draft))!))!))!;
  const { id, revision } = first;
  const next = (await changeReadyBot("owner", { action: "save", id, revision, draft }))!;
  expect(await changeReadyBot("owner", { action: "off", id, revision })).toBeNull();
  const tested = (await run(next))!;
  const off = await changeReadyBot("owner", { action: "off", id, revision: tested.revision });
  expect(off).toMatchObject({ off: true });
  expect(await publishedBots()).toEqual([]);
  expect(await readyForCopy(id, 1)).toBeNull();
  expect(await publish(tested)).toBeNull();
  expect(await publish(off!)).toMatchObject({ off: false, version: 2 });
  expect(await publishedBots()).toMatchObject([{ id, version: 2 }]);
});

it("counts distinct Users and seven UTC dates independently of the number of copies", async () => {
  const { id } = (await publish((await run((await create(draft))!))!))!;
  const sql = async (query: string) => env.DB.prepare(query).run();
  await sql(
    "INSERT INTO user(id,name,email) VALUES('one','Private','one@example.test'),('two','Other','two@example.test')",
  );
  await env.DB.prepare(`INSERT INTO bots(id,user_id,slug,name,role,copy_of) VALUES
  ('a','one','a','Private','specialist',?1),('b','one','b','Private','specialist',?1||'a'),
  ('c','two','c','Private','specialist',?1)`)
    .bind("ready:" + id + ":")
    .run();
  await sql("UPDATE bots SET last_message_at=unixepoch('now','-6 days')*1000 WHERE user_id='one'");
  await sql("UPDATE bots SET last_message_at=unixepoch('now','-7 days')*1000 WHERE user_id='two'");
  await sql("DELETE FROM bots WHERE id='a'");
  expect(await adminBots()).toMatchObject([{ added: 2, used: 1, removed: 1, holders: 2 }]);
  await sql("DELETE FROM bots WHERE id='b'");
  expect(await adminBots()).toMatchObject([{ added: 2, used: 1, removed: 1, holders: 1 }]);
  expect(JSON.stringify(await adminBots())).not.toContain("Private");
});
