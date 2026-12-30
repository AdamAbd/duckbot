import { expect, it, vi } from "vite-plus/test";
import * as github from "../../../../packages/harness/src/skills/github";
import { testD1 } from "./test-d1";

vi.mock("./env", () => ({ env: {} }));
vi.mock("@duckbot/harness", () => github);
const { env } = await import("./env");
const { createDraft, publishSkill } = await import("./skill-catalog");
const { compareSkill } = await import("./skill-comparison");

it("compares the full text of public Skill files and identifies added, removed and binary files", async () => {
  env.DB = testD1().binding as unknown as D1Database;
  const old = "a".repeat(40);
  const next = "b".repeat(40);
  const entry = await createDraft({
    repo: "acme/tools",
    path: "demo",
    commitSha: old,
    slug: "demo",
    name: "Demo",
    description: "Read files",
    files: [],
    actionClasses: [],
  });
  await publishSkill(entry.id, entry.revision);
  const prefix = "---\nname: Demo\n---\n" + "x".repeat(65_000) + "\n";
  const before = { "SKILL.md": prefix + "Old line", "old.txt": "Removed" };
  const after = { "SKILL.md": prefix + "New line", "new.txt": "Added", "file.bin": "\0" };
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.includes("/commits/")) return Response.json({ sha: url.endsWith(old) ? old : next });
    const files: Record<string, string> = url.includes(old) ? before : after;
    if (url.includes("/git/trees/"))
      return Response.json({
        tree: Object.keys(files).map((path) => ({ path: "demo/" + path, type: "blob", size: files[path]!.length })),
      });
    return new Response(files[url.split("/demo/")[1]!]);
  });
  try {
    expect(await compareSkill(entry.id, null)).toEqual({
      commitSha: next,
      files: expect.arrayContaining([
        {
          path: "SKILL.md",
          kind: "changed",
          chunks: [
            { added: false, text: "Old line" },
            { added: true, text: "New line" },
          ],
        },
        { path: "old.txt", kind: "removed", chunks: [{ added: false, text: "Removed" }] },
        { path: "new.txt", kind: "added", chunks: [{ added: true, text: "Added" }] },
        { path: "file.bin", kind: "added", chunks: null },
      ]),
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
