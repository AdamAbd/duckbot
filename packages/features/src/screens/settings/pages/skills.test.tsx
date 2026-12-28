// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { SettingsHost } from "../settings-host";
import { BOT, MemoryNavigation, Providers, fakeClient, stubDom } from "../test-utils";

const give = vi.hoisted(() => vi.fn());
vi.mock("../../chat/first-prompt", () => ({ useGiveFirstPrompt: () => give }));

beforeAll(stubDom);
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const OLD = "4f2c9a1".padEnd(40, "0");
const NEW = "8d1e2b3".padEnd(40, "0");
const skill = (slug: string, name: string) => ({
  id: slug,
  slug,
  name,
  description: "Writes a short report.",
  source: "github",
  repo: "acme/skills",
  path: slug,
  commitSha: OLD,
  files: [
    { path: "scripts/collect.py", size: 9, isScript: true },
    { path: "SKILL.md", size: 9, isScript: false },
  ],
  actionClasses: ["read", "execute"],
  installedAt: "2026-12-03T12:00:00.000Z",
});
const REPORT = skill("weekly-report", "Weekly report");
const NOTES = skill("meeting-notes", "Meeting notes");
const UPDATE = {
  slug: "weekly-report",
  fromCommitSha: OLD,
  commitSha: NEW,
  version: "1.3",
  changes: [{ path: "scripts/collect.py", kind: "changed" }],
};
const REVIEW = {
  reviewId: "rev_2",
  slug: "weekly-report",
  name: "Weekly report",
  description: "",
  source: "github",
  repo: "acme/skills",
  path: "weekly-report",
  commitSha: NEW,
  files: [
    { path: "SKILL.md", size: 9, isScript: false, content: "Steps" },
    { path: "scripts/collect.py", size: 9, isScript: true, content: "print(2)" },
  ],
  actionClasses: ["read", "execute", "send"],
  updatesCommitSha: OLD,
  changes: UPDATE.changes,
  expiresAt: "2099-01-01T00:00:00.000Z",
};
const MANIFEST =
  "---\nname: Weekly report\nversion: 1.2\n---\n# Steps\n<img src=x onerror=alert(1)> [open](https://bad.test) https://bad.test";
const RESEARCH = { ...BOT, id: "bot_2", slug: "research", name: "Research Bot", role: "specialist" };

function open(methods: Parameters<typeof fakeClient>[0] = {}, query = "&skill=weekly-report") {
  const href = { current: "" };
  const client = fakeClient({
    listSkills: async () => [NOTES, REPORT],
    listSkillUpdates: async () => [UPDATE],
    readSkillFile: async (_slug: string, path: string) => ({
      path,
      content: path === "SKILL.md" ? MANIFEST : "print(1)",
      truncated: false,
    }),
    listApps: async () => ({ configured: false, catalog: [], connections: [] }),
    listMcpServers: async () => [],
    listVendors: async () => [],
    listBots: async () => [BOT, RESEARCH],
    getBotSettings: async (bot: string) => ({ disabledSkills: bot === "research" ? ["weekly-report"] : [] }),
    ...methods,
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial={`/tasks?settings=skills${query}`} hrefRef={href}>
        <SettingsHost />
      </MemoryNavigation>
    </Providers>,
  );
  return href;
}
const removeDialog = async () => {
  const menu = await screen.findByRole("button", { name: "Weekly report options" });
  fireEvent.pointerDown(menu, { button: 0, pointerType: "mouse" });
  fireEvent.mouseDown(menu, { button: 0 });
  fireEvent.click(menu);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
  return screen.findByRole("alertdialog", { name: "Remove Weekly report?" });
};

it("shows the publisher and the Bots of each Skill, with an update first and no logo", async () => {
  const href = open({}, "");
  const ready = (await screen.findByRole("heading", { name: "Update ready" })).closest("section")!;
  expect(within(ready).getByText("By acme · Version 1.3")).toBeTruthy();
  const installed = screen.getByRole("heading", { name: "Installed" }).closest("section")!;
  expect(ready.compareDocumentPosition(installed)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(await within(installed).findByText("By acme · 2 Bots")).toBeTruthy();
  expect(within(installed).queryByText("Weekly report")).toBeNull();
  expect(screen.getByTestId("skill-meeting-notes").querySelector("img")).toBeNull();
  fireEvent.click(screen.getByTestId("skill-meeting-notes"));
  expect(href.current).toBe("/tasks?settings=skills&skill=meeting-notes");
});

it("keeps the installed Skills when the update check fails", async () => {
  open({ listSkillUpdates: () => Promise.reject(new Error("offline")) }, "");
  expect(await screen.findByText("Weekly report")).toBeTruthy();
  expect(screen.queryByText("Update ready")).toBeNull();
  expect(screen.queryByText(/offline|did not load/)).toBeNull();
});

it("keeps the Skills on the page after a failed refresh", async () => {
  const listSkills = vi.fn().mockResolvedValueOnce([REPORT]).mockRejectedValue(new Error("offline"));
  const href = open({ listSkills, removeSkill: async () => ({ ok: true }) });
  fireEvent.click(within(await removeDialog()).getByRole("button", { name: "Remove" }));
  await waitFor(() => expect(href.current).toBe("/tasks?settings=skills"));
  expect(await screen.findByTestId("skill-weekly-report")).toBeTruthy();
  expect(screen.queryByText("Skills did not load")).toBeNull();
});

it("does not offer an update for a version that is not installed now", async () => {
  open({ listSkillUpdates: async () => [{ ...UPDATE, fromCommitSha: NEW }] }, "");
  await screen.findByText("Weekly report");
  expect(screen.queryByText("Update ready")).toBeNull();
});

it("has its own state without Skills and after a failed load", async () => {
  const href = open({ listSkills: async () => [] }, "");
  expect(await screen.findByText("No Skills yet")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Add Skill" }));
  expect(href.current).toBe("/tasks?settings=skills&add=skill");
  cleanup();
  const listSkills = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue([REPORT]);
  open({ listSkills }, "");
  expect(await screen.findByText("Skills did not load")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Weekly report")).toBeTruthy();
});

it("shows what the Skill can do, its files, Bots, source, version and date", async () => {
  const href = open();
  expect(await screen.findByText("1.2, commit 4f2c9a1")).toBeTruthy();
  for (const text of ["Reads data", "Runs a script", "scripts/collect.py", "github.com/acme/skills/weekly-report"])
    expect(screen.getByText(text)).toBeTruthy();
  expect(screen.getByText("3 December 2026")).toBeTruthy();
  expect(screen.getByText("Update 1.3 is ready")).toBeTruthy();
  expect(screen.getByText("Changes one script")).toBeTruthy();
  expect(screen.queryByText("Research Bot")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: /Chief of Staff/ }));
  expect(href.current).toBe("/chat/chief-of-staff?panel=profile&view=skills");
});

it("shows a file only as text", async () => {
  open({
    readSkillFile: async (_slug: string, path: string) =>
      path === "SKILL.md" ? { path, content: MANIFEST, truncated: true } : { path, content: null, truncated: false },
  });
  const text = await screen.findByText(/onerror=alert/);
  expect(text.textContent).toBe(MANIFEST);
  expect(text.children).toHaveLength(0);
  expect(screen.getByText("This file is long. Only its first part shows.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /collect\.py/ }));
  expect(await screen.findByText("This file is not text.")).toBeTruthy();
});

it("starts one chat with one of three prompts", async () => {
  const href = open();
  const prompts = await screen.findAllByRole("button", { name: /^\/weekly-report/ });
  expect(prompts).toHaveLength(3);
  fireEvent.click(prompts[1]!);
  fireEvent.click(prompts[1]!);
  expect(give).toHaveBeenCalledExactlyOnceWith("chief-of-staff", "/weekly-report Show me an example first.");
  expect(href.current).toBe("/chat/chief-of-staff");
});

it("opens the changes and installs only the version on the screen", async () => {
  const installSkill = vi.fn(async () => ({ ...REPORT, commitSha: NEW }));
  const reviewSkillUpdate = vi.fn(async () => REVIEW);
  const href = open({ installSkill, reviewSkillUpdate });
  await screen.findByText("Update 1.3 is ready");
  fireEvent.click(screen.getByRole("button", { name: "Review" }));
  await screen.findByTestId("skill-review");
  expect(href.current).toBe("/tasks?settings=skills&skill=weekly-report&review=update");
  expect(installSkill).not.toHaveBeenCalled();
  const files = screen.getAllByRole("button", { name: /SKILL\.md|collect\.py/ });
  expect(files.map((f) => f.textContent)).toEqual([
    "scripts/collect.pyChanged · Script. Runs only on a Desktop or Computer.",
    "SKILL.mdSteps the Bot follows",
  ]);
  // `send` is not in the installed version.
  expect(screen.getAllByText("New")).toHaveLength(1);
  expect(screen.getByText(/pinned to commit 8d1e2b3/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Update" }));
  await waitFor(() => expect(href.current).toBe("/tasks?settings=skills&skill=weekly-report"));
  expect(installSkill).toHaveBeenCalledExactlyOnceWith({ reviewId: "rev_2" });
});

it("goes back from the changes to the Skill", async () => {
  const href = open({ reviewSkillUpdate: async () => REVIEW });
  await screen.findByText("Update 1.3 is ready");
  fireEvent.click(screen.getByRole("button", { name: "Review" }));
  await screen.findByTestId("skill-review");
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(href.current).toBe("/tasks?settings=skills&skill=weekly-report");
});

it.each([
  [new ApiError(404, "not_found", "This review expired."), "Skill review expired"],
  [new ApiError(409, "conflict", "This Skill changed after the review."), "This Skill changed"],
])("removes the action when the server refuses the review (%s)", async (error, title) => {
  const href = open({ reviewSkillUpdate: async () => REVIEW, installSkill: () => Promise.reject(error) });
  await screen.findByText("Update 1.3 is ready");
  fireEvent.click(screen.getByRole("button", { name: "Review" }));
  fireEvent.click(await screen.findByRole("button", { name: "Update" }));
  expect(await screen.findByText(title)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^(Update|Install)$/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add Skill" }));
  expect(href.current).toBe("/tasks?settings=skills&add=skill");
});

it("names the Skill before it removes it, and `Cancel` changes nothing", async () => {
  let installed = [NOTES, REPORT];
  const removeSkill = vi.fn(async () => {
    installed = [NOTES];
    return { ok: true };
  });
  const href = open({ removeSkill, listSkills: async () => installed });
  fireEvent.click(within(await removeDialog()).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(removeSkill).not.toHaveBeenCalled();
  expect(href.current).toContain("skill=weekly-report");
  fireEvent.click(within(await removeDialog()).getByRole("button", { name: "Remove" }));
  await waitFor(() => expect(href.current).toBe("/tasks?settings=skills"));
  expect(removeSkill).toHaveBeenCalledExactlyOnceWith("weekly-report");
  expect(await screen.findByText("Meeting notes")).toBeTruthy();
  expect(screen.queryByText("Weekly report")).toBeNull();
});

it("says so when the Skill is not installed", async () => {
  const href = open({}, "&skill=gone");
  fireEvent.click(await screen.findByRole("button", { name: "Show installed Skills" }));
  expect(href.current).toBe("/tasks?settings=skills");
});
