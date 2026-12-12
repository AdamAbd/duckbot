import { zipSync, strToU8 } from "fflate";
import { it, expect } from "vite-plus/test";
import { buildSkillReview } from "./github";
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
