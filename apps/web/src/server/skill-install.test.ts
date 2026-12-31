import { expect, it, vi } from "vite-plus/test";
import type { SkillReviewPayload } from "@duckbot/harness";
import { skillStopReason } from "../../../../packages/harness/src/skills/stop";
import * as github from "../../../../packages/harness/src/skills/github";
import { testD1 } from "./test-d1";

const { binding, d1 } = testD1();
const files = new Map<string, Uint8Array>();
const put = vi.fn(async (key: string, bytes: Uint8Array) => void files.set(key, bytes));
const R2 = {
  put,
  get: async (key: string) => ({ arrayBuffer: async () => files.get(key)?.buffer }),
  list: async ({ prefix }: { prefix: string }) => ({
    objects: [...files.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })),
    truncated: false,
  }),
  delete: async (keys: string[]) => keys.forEach((key) => files.delete(key)),
};
vi.mock("./env", () => ({ env: { DB: binding, R2 } }));
vi.mock("./bots", () => ({}));
vi.mock("@duckbot/harness", () => ({ ...github, skillStopReason, logEvent: vi.fn() }));
const { installSkill, listSkills, readSkillFile } = await import("./skills");
const { createDraft, saveSkill, publishSkill, hideSkill } = await import("./skill-catalog");

function payload(commitSha: string, updatesCommitSha: string | null): SkillReviewPayload {
  return {
    files: { "SKILL.md": btoa(commitSha) },
    review: {
      reviewId: "review",
      name: "Demo",
      description: "Demo Skill",
      slug: "demo",
      source: "github",
      repo: "Acme/skills",
      path: "demo",
      ref: null,
      commitSha,
      updatesCommitSha,
      changes: null,
      replacesSource: null,
      files: [{ path: "SKILL.md", size: 40, isScript: false, content: commitSha }],
      actionClasses: ["read"],
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    },
  };
}

it("keeps the installed Skill if a safety check fails while the update writes its files", async () => {
  d1.exec("INSERT INTO user(id,name,email) VALUES('u','A','a@example.test')");
  const old = "a".repeat(40);
  const next = payload("b".repeat(40), old);
  await installSkill("u", payload(old, null));
  const draft = await createDraft(next.review);
  put.mockImplementationOnce(async (key, bytes) => {
    files.set(key, bytes);
    await saveSkill(draft.id, draft.revision, { ...draft, checks: [{ name: "Socket", result: "fail" }] });
  });
  await expect(installSkill("u", next)).resolves.toBeNull();
  expect(await listSkills("u")).toMatchObject([{ commitSha: old }]);
  expect(await readSkillFile("u", "demo", "SKILL.md")).toMatchObject({ content: old });
  expect(files.size).toBe(1);
});

it("discards the files of a new Catalog install if the owner hides the version during the write", async () => {
  d1.exec("INSERT INTO user(id,name,email) VALUES('v','B','b@example.test')");
  const next = payload("c".repeat(40), null);
  const draft = await createDraft(next.review);
  const live = (await publishSkill(draft.id, draft.revision))!;
  next.review.catalog = live;
  const before = new Map(files);
  put.mockImplementationOnce(async (key, bytes) => {
    files.set(key, bytes);
    await hideSkill(live.id, live.revision);
  });
  await expect(installSkill("v", next)).resolves.toBeNull();
  expect(await listSkills("v")).toEqual([]);
  expect(files).toEqual(before);
});

it("blocks a GitHub update during staging and keeps the installed files until removal", async () => {
  const { stopSkill } = await import("./skill-catalog");
  d1.exec("INSERT INTO user(id,name,email) VALUES('w','C','c@example.test')");
  const old = "d".repeat(40);
  const next = payload("e".repeat(40), old);
  await installSkill("w", payload(old, null));
  const draft = await createDraft(next.review);
  const live = (await publishSkill(draft.id, draft.revision))!;
  put.mockImplementationOnce(async (key, bytes) => {
    files.set(key, bytes);
    await stopSkill(live.id, live.revision, "Unsafe script");
  });
  await expect(installSkill("w", next)).resolves.toBeNull();
  expect(await listSkills("w")).toMatchObject([{ commitSha: old, stopReason: "Unsafe script" }]);
  expect(await readSkillFile("w", "demo", "SKILL.md")).toMatchObject({ content: old });
  await expect(installSkill("w", next)).rejects.toThrow("Unsafe script");
  const fromCatalog = payload(live.commitSha, null);
  fromCatalog.review.catalog = live;
  await expect(installSkill("w", fromCatalog)).rejects.toThrow("Unsafe script");
  await expect(installSkill("w", payload(live.commitSha, null))).rejects.toThrow("Unsafe script");
  await expect(installSkill("w", payload(old, null), false, true)).rejects.toThrow("Unsafe script");
});
