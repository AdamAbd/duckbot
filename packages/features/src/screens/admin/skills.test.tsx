// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
      installsAt: "2026-12-18",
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

it("warns when a live Skill loses a result and still saves the remaining checks", async () => {
  const checks = ["Gen Agent Trust Hub", "Socket", "Snyk"].map((name) => ({
    name,
    result: "pass",
    date: "2026-12-30",
  }));
  const entry = {
    id: "demo",
    revision: 2,
    status: "live",
    name: "Demo",
    description: "Read files",
    publisher: "acme",
    repo: "acme/tools",
    path: "demo",
    commitSha: "a".repeat(40),
    actions: ["read"],
    fileCount: 1,
    bytes: 45,
    topic: "Files",
    rank: 1,
    installs: 23,
    installsAt: "2026-12-18",
    stars: null,
    checks,
  };
  const call = vi.fn().mockResolvedValue([entry]);
  render(
    <Providers client={fakeClient({ call })}>
      <AdminSkills />
    </Providers>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Demo" }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getAllByText("30 Dec 2026")).toHaveLength(3);
  const control = screen.getByRole("combobox", { name: "Snyk" });
  fireEvent.mouseDown(control);
  fireEvent.click(control);
  const option = await screen.findByRole("option", { name: "Select result" });
  fireEvent.pointerMove(option);
  fireEvent.mouseMove(option);
  fireEvent.click(option);
  expect((await screen.findByRole("alert")).textContent).toContain("No result from Snyk");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(call).toHaveBeenCalledWith("changeCatalog", {
      body: expect.objectContaining({
        action: "save",
        fields: expect.objectContaining({
          checks: [
            { name: "Gen Agent Trust Hub", result: "pass" },
            { name: "Socket", result: "pass" },
          ],
        }),
      }),
    }),
  );
});

it("defaults to hiding and requires a reason before a global stop", async () => {
  const checks = ["Gen Agent Trust Hub", "Socket", "Snyk"].map((name) => ({
    name,
    result: "pass",
    date: "2026-12-30",
  }));
  const entry = {
    id: "demo",
    revision: 2,
    status: "live",
    name: "Demo",
    description: "Read files",
    publisher: "acme",
    repo: "acme/tools",
    path: "demo",
    commitSha: "a".repeat(40),
    actions: ["read"],
    fileCount: 1,
    bytes: 45,
    topic: "Files",
    rank: 1,
    installs: 23,
    installsAt: "2026-12-18",
    stars: null,
    checks,
  };
  const call = vi.fn().mockResolvedValue([entry]);
  render(
    <Providers client={fakeClient({ call })}>
      <AdminSkills />
    </Providers>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Demo" }));
  fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
  expect((await screen.findByRole<HTMLInputElement>("radio", { name: /Turn off for new Users/ })).checked).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: /Stop for everyone/ }));
  const stop = screen.getByRole<HTMLButtonElement>("button", { name: "Stop for everyone" });
  expect(stop.disabled).toBe(true);
  fireEvent.change(screen.getByRole("textbox", { name: "Reason that Users see" }), {
    target: { value: "Unsafe script" },
  });
  fireEvent.click(stop);
  await waitFor(() =>
    expect(call).toHaveBeenCalledWith("changeCatalog", {
      body: { action: "stop", id: "demo", revision: 2, reason: "Unsafe script" },
    }),
  );
});

it("shows changed lines and clears old checks for a new Skill version", async () => {
  const live = {
    id: "first",
    revision: 1,
    status: "live",
    name: "Demo",
    description: "Read files",
    publisher: "acme",
    repo: "acme/tools",
    path: "demo",
    commitSha: "a".repeat(40),
    actions: ["read"],
    fileCount: 1,
    bytes: 45,
    topic: "Files",
    rank: 1,
    installs: 23,
    installsAt: "2026-12-18",
    stars: null,
    checks: [{ name: "Socket", result: "pass", date: "2026-12-30" }],
  };
  const draft = { ...live, id: "second", status: "draft", checks: [], commitSha: "b".repeat(40) };
  const comparison = {
    commitSha: draft.commitSha,
    files: [
      {
        path: "SKILL.md",
        kind: "changed",
        chunks: [
          { added: false, text: "Remove me" },
          { added: true, text: "Read me" },
        ],
      },
    ],
  };
  const call = vi.fn(async (name: string) =>
    name === "adminSkills" ? [live] : name === "compareSkill" ? comparison : draft,
  );
  render(
    <Providers client={fakeClient({ call })}>
      <AdminSkills />
    </Providers>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Demo" }));
  fireEvent.click(await screen.findByRole("button", { name: "Review" }));
  await screen.findByText("What changed");
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  expect(screen.getByText("2 lines")).toBeTruthy();
  expect(screen.getByText("What happens next")).toBeTruthy();
  expect(screen.getByText("For version bbbbbbb")).toBeTruthy();
  expect(screen.getByText(/Remove me/)).toBeTruthy();
  expect(screen.getByText(/Read me/)).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Socket" }).textContent).toContain("Select result");
  expect(call).toHaveBeenCalledWith("changeCatalog", {
    body: { action: "create", repo: live.repo, path: live.path, commitSha: draft.commitSha },
  });
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  expect(await screen.findByRole("heading", { name: "Skills" })).toBeTruthy();
  expect(call.mock.calls.filter(([name]) => name === "changeCatalog")).toHaveLength(1);
});

it.each([125, 0])("compares weekly activity only with data for both periods (%i Runs)", async (runsWeek) => {
  const checks = ["Gen Agent Trust Hub", "Socket", "Snyk"].map((name) => ({
    name,
    result: "pass",
    date: "2026-12-30",
  }));
  const entry = {
    id: "demo",
    revision: 2,
    status: "live",
    name: "Demo",
    description: "Read files",
    publisher: "acme",
    repo: "acme/tools",
    path: "demo",
    commitSha: "a".repeat(40),
    actions: ["read"],
    fileCount: 1,
    bytes: 45,
    topic: "Files",
    rank: 1,
    installs: 23,
    installsAt: "2026-12-18",
    stars: null,
    counts: {
      added: 164,
      used: 97,
      removed: 9,
      failed: 2,
      runs: 236,
      addedWeek: 21,
      removedWeek: 2,
      runsWeek,
      failedWeek: runsWeek ? 1 : 0,
      previousRuns: 111,
      previousFailed: 1,
      counted: true,
    },
    checks,
  };
  const call = vi.fn().mockResolvedValue([entry]);
  render(
    <Providers client={fakeClient({ call })}>
      <AdminSkills />
    </Providers>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Demo" }));
  for (const text of ["21 this week", "59% of the Users who added it", "2 this week", runsWeek ? "0.8%" : "No Runs"]) {
    expect(screen.getByText(text)).toBeTruthy();
  }
  expect(Boolean(screen.queryByText("Was 0.9%"))).toBe(Boolean(runsWeek));
});
