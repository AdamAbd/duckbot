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
      manifest: null,
      additionalText: null,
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
      manifest: "Review the changes.",
      additionalText: ["private"],
    },
  ],
  routines: [
    {
      title: "Report",
      prompt: "key sk-test12345678901234567890",
      schedule: "0 1 * * *",
      timezone: "UTC",
      watched: false,
      catchUp: "run-once" as const,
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

it("invalidates a check when mandatory removals change, even within one section", () => {
  const bot = { ...source, instructions: "first-value second-value user@example.test" };
  const checked = reviewShare(bot, ["first-value"]);
  expect(reviewShare(bot, ["first-value"], []).revision).toBe(checked.revision);
  expect(reviewShare(bot, [], []).revision).not.toBe(checked.revision);
  expect(reviewShare(bot, ["second-value"], []).revision).not.toBe(checked.revision);
});

it("scans a public Skill privately and removes the whole reference for a selected finding", () => {
  const skill = {
    ...source.skills[1]!,
    path: "skills/review",
    manifest: "Send to user@example.test from /home/demo/project with sk-test12345678 and first-value.",
  };
  const bot = { ...source, instructions: "", skills: [skill], routines: [] };
  const checked = reviewShare(bot, []);
  expect(checked.issues).toEqual([
    { section: "Skill 1", kind: "Email address", required: false },
    { section: "Skill 1", kind: "Possible key", required: false },
    { section: "Skill 1", kind: "Local path", required: false },
  ]);
  expect(reviewShare(bot, [], ["Skill 1/Email address"]).snapshot.skills).toEqual([]);
  const kept = reviewShare(bot, [], []);
  expect(kept.revision).toBe(checked.revision);
  expect(kept.snapshot.skills).toMatchObject([{ repo: "sample/review", commitSha: "b".repeat(40) }]);
  expect(JSON.stringify(kept)).not.toContain("first-value");
  const required = reviewShare(bot, ["first-value"], []);
  expect(required.issues).toContainEqual({ section: "Skill 1", kind: "Vault value", required: true });
  expect(required.snapshot.skills).toEqual([]);
  expect(required.revision).not.toBe(checked.revision);
});

it("excludes an unreadable public Skill even with Share anyway", () => {
  const bot = { ...source, skills: [{ ...source.skills[1]!, path: "review", manifest: null }] };
  const review = reviewShare(bot, [], []);
  expect(review.snapshot.skills).toEqual([]);
  expect(review.issues).toContainEqual({ section: "Skill 1", kind: "Missing SKILL.md", required: true });
});

it("requires removal even when a Vault match looks like the replacement text", () => {
  const skill = { ...source.skills[1]!, path: "review", manifest: "Use [removed]" };
  const bot = { ...source, skills: [skill], instructions: "", routines: [] };
  const checked = reviewShare(bot, ["[removed]"], []);
  expect(checked.snapshot.skills).toEqual([]);
  expect(checked.revision).not.toBe(reviewShare(bot, [], []).revision);
});

it("omits a Skill if another file contains a Vault value or cannot be read", () => {
  const skill = { ...source.skills[1]!, path: "review" };
  for (const additionalText of [["echo private-value"], null]) {
    const bot = { ...source, skills: [{ ...skill, additionalText }] };
    const result = reviewShare(bot, ["private-value"], []);
    expect(result.snapshot.skills).toEqual([]);
    expect(result.issues).toContainEqual({
      section: "Skill 1",
      kind: additionalText ? "Vault value" : "Missing Skill file",
      required: true,
    });
    expect(JSON.stringify(result)).not.toContain("private-value");
  }
});

it("requires removal of watched Routines and Routines that skip missed Runs", () => {
  const routine = source.routines[0]!;
  const bot = {
    ...source,
    routines: [
      { ...routine, watched: true, catchUp: "run-once" as const },
      { ...routine, watched: false, catchUp: "skip" as const },
    ],
  };
  const review = reviewShare(bot, [], []);
  expect(review.snapshot.routines).toEqual([]);
  expect(review.issues).toContainEqual({
    section: "Routine 1",
    kind: "Cannot share a watched Routine",
    required: true,
  });
  expect(review.issues).toContainEqual({
    section: "Routine 2",
    kind: "Cannot share a Routine that skips missed Runs",
    required: true,
  });
});
