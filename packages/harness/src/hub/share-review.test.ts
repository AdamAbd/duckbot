import { expect, it } from "vite-plus/test";
import { reviewShare } from "./share-review";

const source = {
  name: "Helper",
  character: "code-bot" as const,
  instructions: "Email user@example.test. Use test-vault-value.",
  lastReplyPreview: "private",
  skills: [
    {
      source: "upload" as const,
      name: "private",
      slug: "private",
      repo: "Upload",
      path: "",
      commitSha: "a".repeat(40),
    },
    {
      source: "github" as const,
      name: "Review",
      slug: "review",
      repo: "sample/review",
      path: "/Users/me/project",
      commitSha: "b".repeat(40),
      files: ["private"],
    },
  ],
  routines: [
    {
      title: "Report",
      prompt: "key sk-test12345678901234567890",
      schedule: "0 1 * * *",
      timezone: "UTC",
      targetChannelId: "private",
      status: "active",
    },
  ],
};

it("checks each section, excludes private Skills and never allows a Vault value through Share anyway", () => {
  const review = reviewShare(source, ["test-vault-value"]);
  expect(review.issues.map((item) => item.kind)).toEqual(
    expect.arrayContaining(["Email address", "Local path", "Possible key", "Private Skill", "Vault value"]),
  );
  expect(reviewShare(source, ["test-vault-value"], []).snapshot.instructions).toBe(
    "Email user@example.test. Use [removed].",
  );
  expect(review.snapshot).toEqual({
    name: "Helper",
    character: "code-bot",
    instructions: "Email [removed]. Use [removed].",
    skills: [],
    routines: [{ title: "Report", prompt: "key [removed]", schedule: "0 1 * * *", timezone: "UTC" }],
  });
  expect(source.instructions).toContain("user@example.test");
});

it("pins a public Skill, keeps only selected text and invalidates a stale check", () => {
  const skill = { ...source.skills[1]!, path: "skills/review", source: "github" as const };
  const copy = reviewShare({ ...source, skills: [skill] }, [], ["Instructions/Email address"]);
  expect(copy.snapshot.instructions).toBe("Email [removed]. Use test-vault-value.");
  expect(copy.snapshot.routines[0]?.prompt).toBe(source.routines[0]?.prompt);
  expect(copy.snapshot.skills).toEqual([
    {
      source: "github",
      slug: "review",
      name: "Review",
      path: "skills/review",
      repo: "sample/review",
      commitSha: "b".repeat(40),
    },
  ]);
  expect(copy.revision).not.toBe(
    reviewShare({ ...source, skills: [{ ...skill, commitSha: "c".repeat(40) }] }, []).revision,
  );
});
