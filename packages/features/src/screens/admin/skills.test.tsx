// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { Providers, fakeClient, stubDom } from "../settings/test-utils";
import { AdminSkills } from "./skills.web";

beforeAll(stubDom);
afterEach(cleanup);

it("keeps the GitHub link when the repository has no Skill", async () => {
  const call = vi.fn().mockResolvedValue([]);
  const listRepositorySkills = vi.fn().mockResolvedValue({ repo: "acme/site", commitSha: "a".repeat(40), paths: [] });
  render(
    <Providers client={fakeClient({ call, listRepositorySkills })}>
      <AdminSkills />
    </Providers>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Add a Skill" }));
  const link = await screen.findByRole("textbox", { name: "GitHub link" });
  fireEvent.change(link, { target: { value: "github.com/acme/site" } });
  fireEvent.click(screen.getByRole("button", { name: "Find Skills" }));
  expect((await screen.findByRole("alert")).textContent).toContain("SKILL.md");
  expect((link as HTMLInputElement).value).toBe("github.com/acme/site");
  expect(call).toHaveBeenCalledTimes(1);
});

it("filters the catalog by status and searches publisher names locally", async () => {
  const call = vi.fn().mockResolvedValue(
    ["live", "draft", "off"].map((status, i) => ({
      id: status,
      name: "Skill " + i,
      publisher: "publisher-" + i,
      status,
      topic: "Files",
      checks: [],
      rank: 1,
      installs: 0,
    })),
  );
  render(
    <Providers client={fakeClient({ call })}>
      <AdminSkills />
    </Providers>,
  );
  await screen.findByText("Skill 0");
  for (const [index, name] of ["Live", "Drafts", "Off"].entries()) {
    fireEvent.click(screen.getByRole("tab", { name }));
    expect(screen.getByText("Skill " + index)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Skill / })).toHaveLength(1);
  }
  fireEvent.click(screen.getByRole("tab", { name: "All" }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Publisher-1" } });
  expect(screen.getAllByRole("button", { name: /^Skill / })).toHaveLength(1);
  expect(screen.getByText("Skill 1")).toBeTruthy();
  expect(call).toHaveBeenCalledTimes(1);
});
