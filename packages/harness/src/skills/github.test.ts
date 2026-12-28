import { zipSync, strToU8 } from "fflate";
import { it, expect } from "vite-plus/test";
import { Slug } from "@duckbot/domain";
import { buildSkillReview, readNewerSkill, skillFileChanges, skillFileText, slugify } from "./github";
it.each([
  ["ponytail", "", "skills/ponytail"],
  ["skills", "grill-me", "skills/productivity/grill-me"],
])("resolves nested Skills in %s after an API rate limit", async (repo, path, folder) => {
  const sha = "a".repeat(40);
  const zip = zipSync({
    ["repo-HEAD/" + folder + "/SKILL.md"]: strToU8("test"),
    "repo-HEAD/skills/other/SKILL.md": strToU8("other"),
  });
  zip[zip.length - 2] = 40;
  const { review } = await buildSkillReview(
    { source: "github", repo: "owner/" + repo, path },
    {
      fetch: async (url) => {
        if (typeof url === "string" && url.startsWith("https://api.github.com/"))
          return new Response(null, { status: 403 });
        if (typeof url === "string" && url.startsWith("https://codeload.github.com/"))
          return new Response(new Uint8Array([...zip, ...strToU8(sha)]));
        if (url === "https://github.com/owner/" + repo) return new Response(null);
        expect(url).toBe("https://raw.githubusercontent.com/owner/" + repo + "/" + sha + "/" + folder + "/SKILL.md");
        return new Response("---\nname: example\ndescription: Test\n---\nTest");
      },
    },
  );
  expect(review.path).toBe(folder);
  expect(review.commitSha).toBe(sha);
  expect(review.files).toHaveLength(1);
});

it("keeps network errors actionable and hides upstream details", async () => {
  await expect(
    buildSkillReview(
      { source: "github", repo: "owner/repo", path: "" },
      {
        fetch: async () => {
          throw new TypeError("private network details");
        },
      },
    ),
  ).rejects.toMatchObject({
    name: "SkillSourceError",
    message: "Could not read this Skill from GitHub. Check the folder link and try again.",
  });
});

it("reads no files when the newest commit is known", async () => {
  const sha = "a".repeat(40);
  const urls: string[] = [];
  const newest = await readNewerSkill(
    { source: "github", repo: "acme/skills", path: "demo" },
    {
      known: [sha],
      fetch: async (url) => {
        urls.push(url as string);
        return Response.json({ sha });
      },
    },
  );
  expect(newest).toBeNull();
  expect(urls).toHaveLength(1);
});

it("lists new, changed and removed files", () => {
  expect(skillFileChanges({ a: "1", b: "1", c: "1" }, { a: "1", b: "2", d: "1" })).toEqual([
    { path: "b", kind: "changed" },
    { path: "d", kind: "added" },
    { path: "c", kind: "removed" },
  ]);
});

it("gives no text for a binary file and limits a long one", () => {
  expect(skillFileText(new Uint8Array([0xff, 0xfe]))).toEqual({ content: null, truncated: false });
  expect(skillFileText(strToU8("a\0b"))).toEqual({ content: null, truncated: false });
  const long = skillFileText(strToU8("x".repeat(70_000)));
  expect([long.content?.length, long.truncated]).toEqual([64_000, true]);
});

it.each(["review", "Über Skill!", "日本語", "a".repeat(63) + " long name", "-x-"])("gives %j a valid slug", (name) => {
  expect(Slug.safeParse(slugify(name)).success).toBe(true);
});

it("tells a missing ref from a limit of GitHub, also in the archive", async () => {
  const review = buildSkillReview(
    { source: "github", repo: "acme/skills", path: "demo", ref: "v9" },
    {
      fetch: async (url) => {
        const { hostname } = new URL(url as string);
        return new Response(null, {
          status: hostname === "github.com" ? 200 : hostname === "api.github.com" ? 403 : 404,
        });
      },
    },
  );
  await expect(review).rejects.toMatchObject({ name: "SkillSourceError", status: 404 });
});

it("shows the new repository of a Skill that moved, also after an API rate limit", async () => {
  const sha = "a".repeat(40);
  const zip = zipSync({ "skills-HEAD/demo/SKILL.md": strToU8("test") });
  zip[zip.length - 2] = 40;
  const { review } = await buildSkillReview(
    { source: "github", repo: "acme/skills", path: "demo" },
    {
      fetch: async (url) => {
        if ((url as string).startsWith("https://api.github.com/")) return new Response(null, { status: 429 });
        if (url === "https://github.com/acme/skills")
          return new Response(null, { status: 301, headers: { location: "https://github.com/newowner/skills" } });
        if ((url as string).startsWith("https://codeload.github.com/newowner/"))
          return new Response(new Uint8Array([...zip, ...strToU8(sha)]));
        expect(url).toBe(`https://raw.githubusercontent.com/newowner/skills/${sha}/demo/SKILL.md`);
        return new Response("Test");
      },
    },
  );
  expect(review.repo).toBe("newowner/skills");
});
