import { zipSync, strToU8 } from "fflate";
import { it, expect } from "vite-plus/test";
import { SkillReviewInput, Slug } from "@duckbot/domain";
import {
  listRepositorySkills,
  buildSkillReview,
  readNewerSkill,
  skillFileChanges,
  skillFileText,
  slugify,
} from "./github";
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
      fetch: async (url, init) => {
        if ((url as string).startsWith("https://api.github.com/")) return new Response(null, { status: 429 });
        if (url === "https://github.com/acme/skills")
          return new Response(null, { status: 301, headers: { location: "https://github.com/newowner/skills" } });
        if ((url as string).startsWith("https://codeload.github.com/newowner/")) {
          // A Worker throws on "error" before it sends the request.
          expect(init?.redirect).toBe("manual");
          return new Response(new Uint8Array([...zip, ...strToU8(sha)]));
        }
        expect(url).toBe(`https://raw.githubusercontent.com/newowner/skills/${sha}/demo/SKILL.md`);
        return new Response("Test");
      },
    },
  );
  expect(review.repo).toBe("newowner/skills");
});

it("never follows a redirect from the archive address", async () => {
  const calls: string[] = [];
  await expect(
    buildSkillReview(
      { source: "github", repo: "acme/skills", path: "demo" },
      {
        fetch: async (url) => {
          calls.push(url as string);
          if ((url as string).startsWith("https://api.github.com/")) return new Response(null, { status: 429 });
          if (url === "https://github.com/acme/skills") return new Response(null);
          return new Response(null, { status: 302, headers: { location: "https://example.com/archive.zip" } });
        },
      },
    ),
  ).rejects.toThrow("GitHub limited requests");
  expect(calls.at(-1)).toBe("https://codeload.github.com/acme/skills/zip/HEAD");
});

it("lists root and nested Skills without reading files and reviews only the selected Skill", async () => {
  const sha = "b".repeat(40);
  const input = { source: "github" as const, repo: "acme/skills", path: "", ref: "dev" };
  const urls: string[] = [];
  const options = {
    fetch: async (url: RequestInfo | URL, init?: RequestInit) => {
      if (typeof url !== "string") throw new Error("Expected a URL string");
      expect(init?.body).toBeUndefined();
      expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
        accept: "application/vnd.github+json",
        "user-agent": "duckbot",
      });
      urls.push(url);
      if (url.includes("/commits/")) return Response.json({ sha });
      if (url.includes("/git/trees/"))
        return Response.json({
          tree: ["SKILL.md", "a/SKILL.md", "b/a/SKILL.md", "My Skill/SKILL.md", "a/readme.txt"].map((path) => ({
            type: "blob",
            path,
          })),
        });
      return new Response("Read me");
    },
  };
  const list = await listRepositorySkills(input, options);
  expect(list).toEqual({
    repo: input.repo,
    commitSha: sha,
    paths: ["", "a", "b/a", "My Skill"],
  });
  expect(urls).toEqual([
    "https://api.github.com/repos/acme/skills/commits/dev",
    "https://api.github.com/repos/acme/skills/git/trees/" + sha + "?recursive=1",
  ]);
  const selection = SkillReviewInput.parse({ ...input, expectedCommit: list.commitSha, path: list.paths[3] });
  expect((await buildSkillReview(selection, options)).review.path).toBe("My Skill");
  expect(urls.at(-1)).toBe(`https://raw.githubusercontent.com/acme/skills/${sha}/My%20Skill/SKILL.md`);
  const { review } = await buildSkillReview({ ...input, expectedCommit: sha }, options);
  expect(review.files.map((file) => file.path)).toEqual(["SKILL.md"]);
  await expect(buildSkillReview({ ...input, expectedCommit: "a".repeat(40) }, options)).rejects.toMatchObject({
    status: 409,
  });
});

it("refuses a moved repository even when its new owner serves the listed commit", async () => {
  const sha = "c".repeat(40);
  const urls: string[] = [];
  const read = buildSkillReview(
    { source: "github", repo: "acme/skills", path: "demo", expectedCommit: sha },
    {
      fetch: async (url) => {
        if (typeof url !== "string") throw new Error("Expected a URL string");
        urls.push(url);
        if (url.includes("/commits/"))
          return Response.json({ sha, html_url: "https://github.com/newowner/skills/commit/" + sha });
        return Response.json({ tree: [{ type: "blob", path: "demo/SKILL.md" }] });
      },
    },
  );
  await expect(read).rejects.toMatchObject({ status: 409 });
  expect(urls.some((url) => url.includes("raw.githubusercontent.com"))).toBe(false);
});
