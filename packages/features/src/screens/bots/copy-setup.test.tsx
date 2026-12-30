// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { Providers, fakeClient, stubDom } from "../settings/test-utils";
import { CopiedSkills } from "./copy-setup";

beforeAll(stubDom);
afterEach(cleanup);

it("reviews the new Skill of a Bot Copy without replacing the installed version", async () => {
  const skill = {
    name: "Weekly report",
    slug: "weekly-report",
    source: "github" as const,
    repo: "acme/skills",
    path: "weekly-report",
    commitSha: "b".repeat(40),
  };
  const reviewSkill = vi.fn(async () => ({
    ...skill,
    reviewId: "rev_2",
    actionClasses: ["execute"],
    files: [{ path: "SKILL.md", content: "Run the new report." }],
  }));
  const installSkill = vi.fn();
  const client = fakeClient({
    listSkills: async () => [{ ...skill, commitSha: "a".repeat(40) }],
    reviewSkill,
    installSkill,
  });
  render(
    <Providers client={client}>
      <CopiedSkills bot="copy" skills={[skill]} />
    </Providers>,
  );
  await screen.findByText(/Your Skill stays unchanged/);
  fireEvent.click(screen.getByRole("button", { name: "Review" }));
  expect(await screen.findByText("Action Classes · Run code")).toBeTruthy();
  expect(screen.getByText("Run the new report.")).toBeTruthy();
  expect(reviewSkill).toHaveBeenCalledWith(
    expect.objectContaining({
      ref: skill.commitSha,
      expectedCommit: skill.commitSha,
      copy: { bot: "copy", slug: skill.slug },
    }),
  );
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Enable" }).disabled).toBe(true);
  expect(installSkill).not.toHaveBeenCalled();
});
