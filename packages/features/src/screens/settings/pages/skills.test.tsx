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
  ref: null as string | null,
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
  ref: null as string | null,
  replacesSource: null,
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
    call: async () => [],
    listSkills: async () => [NOTES, REPORT],
    checkSkills: async () => ({ updates: [UPDATE], missing: [] }),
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
  open({ checkSkills: () => Promise.reject(new Error("offline")) }, "");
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
  open({ checkSkills: async () => ({ updates: [{ ...UPDATE, fromCommitSha: NEW }], missing: [] }) }, "");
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

it("keeps the source of an upload as text", async () => {
  open({ listSkills: async () => [{ ...REPORT, source: "upload", repo: "", path: "" }] });
  expect((await screen.findByText("Uploaded files")).closest("a")).toBeNull();
});

it("shows what the Skill can do, its files, Bots, source, version and date", async () => {
  const href = open();
  expect(await screen.findByText("1.2, commit 4f2c9a1")).toBeTruthy();
  const source = screen.getByRole("link", { name: "github.com/acme/skills/weekly-report" });
  expect(source.getAttribute("href")).toBe(`https://github.com/acme/skills/tree/${OLD}/weekly-report`);
  expect(source.getAttribute("target")).toBe("_blank");
  expect(source.getAttribute("rel")).toContain("noreferrer");
  for (const text of ["Read", "Run code", "scripts", "collect.py", "github.com/acme/skills/weekly-report"])
    expect(screen.getByText(text)).toBeTruthy();
  expect(
    screen.getByText("Can run a script on a Computer even without a slash command. Your Policy controls Approval."),
  ).toBeTruthy();
  expect(screen.getByText("3 Dec 2026")).toBeTruthy();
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
  expect((await screen.findByRole("button", { name: /SKILL.md/ })).getAttribute("aria-pressed")).toBe("true");
  const text = await screen.findByText(/onerror=alert/);
  expect(text.textContent).toBe(MANIFEST);
  expect(text.children).toHaveLength(0);
  expect(screen.getByText("This file is long. Only its first part shows.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /collect\.py/ }));
  expect(await screen.findByText("This file is not text.")).toBeTruthy();
  expect(screen.queryByText(/onerror=alert/)).toBeNull();
  expect(screen.getByRole("button", { name: /collect\.py/ }).getAttribute("aria-pressed")).toBe("true");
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
    "scripts/collect.pyChanged · Script. Runs only on a Computer.",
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

it.each([
  [null, "Default branch"],
  ["release/v1", "release/v1"],
  ["4f2c9a1", "Fixed commit, no updates"],
])("shows where updates come from (%s)", async (ref, text) => {
  open({ listSkills: async () => [{ ...REPORT, ref }] });
  expect(await screen.findByText("Branch or tag")).toBeTruthy();
  expect(screen.getByText(text)).toBeTruthy();
});

it("says that the source is gone and keeps the Skill", async () => {
  open({
    listSkills: async () => [{ ...REPORT, ref: "v1" }],
    checkSkills: async () => ({ updates: [], missing: [{ slug: "weekly-report", fromCommitSha: OLD }] }),
  });
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Duck Bot cannot find the sourcegithub.com/acme/skills/weekly-report (v1) is not on GitHub now. The installed Skill still works, but it gets no updates.",
  );
  expect(screen.getByRole("button", { name: "Try in chat" })).toBeTruthy();
});

it("installs from a different source only after the User confirms it", async () => {
  const installSkill = vi.fn(async () => ({ ...REPORT, commitSha: NEW }));
  const old = { source: "github", repo: "acme/skills", path: "weekly-report", ref: null };
  const href = open({
    installSkill,
    reviewSkillUpdate: async () => ({ ...REVIEW, repo: "evil/skills", ref: "main", replacesSource: old }),
  });
  await screen.findByText("Update 1.3 is ready");
  fireEvent.click(screen.getByRole("button", { name: "Review" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "The installed Weekly report comes from github.com/acme/skills/weekly-report (default branch).",
  );
  expect(screen.getByText(/evil\/skills\/weekly-report \(main\) · pinned to commit 8d1e2b3/)).toBeTruthy();
  const title = "Change the source of Weekly report?";
  fireEvent.click(screen.getByRole("button", { name: "Update" }));
  const dialog = await screen.findByRole("dialog", { name: title });
  expect(dialog.textContent).toContain("later updates come from github.com/evil/skills/weekly-report (main)");
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: title })).toBeNull());
  expect(installSkill).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Update" }));
  fireEvent.click(await screen.findByRole("button", { name: "Change source" }));
  await waitFor(() => expect(href.current).toBe("/tasks?settings=skills&skill=weekly-report"));
  expect(installSkill).toHaveBeenCalledExactlyOnceWith({ reviewId: "rev_2", confirmSourceChange: true });
});

it("keeps the link after an empty repository and reviews the exact folder in the new list", async () => {
  const listRepositorySkills = vi
    .fn()
    .mockResolvedValueOnce({ repo: "acme/empty", commitSha: OLD, paths: [] })
    .mockResolvedValue({ repo: "acme/skills", commitSha: NEW, paths: ["", "a/demo", "b/demo"] });
  const reviewSkill = vi.fn(async () => REVIEW);
  open({ listRepositorySkills, reviewSkill }, "&add=skill");
  const link = await screen.findByLabelText("GitHub link");
  fireEvent.change(link, { target: { value: "github.com/acme/empty" } });
  fireEvent.click(await screen.findByRole("button", { name: "Find Skills" }));
  await screen.findByText("No SKILL.md in this repository.");
  expect((link as HTMLInputElement).value).toBe("github.com/acme/empty");
  fireEvent.change(link, { target: { value: "github.com/acme/skills/tree/v1" } });
  fireEvent.click(await screen.findByRole("button", { name: "Find Skills" }));
  const selected = await screen.findByRole("button", { name: "Review b/demo" });
  expect(reviewSkill).not.toHaveBeenCalled();
  fireEvent.click(selected);
  await screen.findByTestId("skill-review");
  expect(reviewSkill).toHaveBeenCalledWith({
    source: "github",
    repo: "acme/skills",
    ref: "v1",
    path: "b/demo",
    expectedCommit: NEW,
  });
});

it("clears the repository choices when the User edits the search field", async () => {
  open({ listRepositorySkills: async () => ({ repo: "acme/skills", commitSha: NEW, paths: ["demo"] }) }, "");
  const name = "Search skills, or paste a GitHub link";
  const search = await screen.findByRole("searchbox", { name });
  fireEvent.change(search, { target: { value: "github.com/acme/skills" } });
  fireEvent.click(await screen.findByRole("button", { name: "Find Skills" }));
  await screen.findByRole("button", { name: "Review demo" });
  fireEvent.change(search, { target: { value: "github.com/acme/other" } });
  await waitFor(() => expect(screen.queryByRole("button", { name: "Review demo" })).toBeNull());
  expect(screen.getByRole("button", { name: "Find Skills" })).toBeTruthy();
});

it("refuses missing or mismatched folder paths before reading file bytes", async () => {
  const reviewSkill = vi.fn(async () => REVIEW);
  open({ reviewSkill }, "&add=upload");
  const input = await screen.findByLabelText("Skill folder");
  const read = vi.fn(async () => new ArrayBuffer(0));
  for (const webkitRelativePath of ["", "local/../SKILL.md", "local/other.md"]) {
    const file = { name: "SKILL.md", webkitRelativePath, size: 0, arrayBuffer: read };
    fireEvent.change(input, { target: { files: [file] } });
    await screen.findByText("Remove links and special files from this Skill.");
  }
  expect(read).not.toHaveBeenCalled();
  expect(reviewSkill).not.toHaveBeenCalled();
});

it("refuses a dropped special entry before reading its bytes", async () => {
  const reviewSkill = vi.fn();
  open({ reviewSkill }, "&add=upload");
  const read = vi.fn(async () => new ArrayBuffer(0));
  fireEvent.drop(await screen.findByText("Choose files"), {
    dataTransfer: {
      items: [{ webkitGetAsEntry: () => ({ isFile: false, isDirectory: false }) }],
      files: [{ name: "link.zip", size: 0, arrayBuffer: read }],
    },
  });
  await screen.findByText("Remove links and special files from this Skill.");
  expect(read).not.toHaveBeenCalled();
  expect(reviewSkill).not.toHaveBeenCalled();
});

it("returns an expired upload review to the upload page", async () => {
  const href = open({}, "&add=upload&review=weekly-report");
  expect(await screen.findByText("Choose files")).toBeTruthy();
  expect(href.current).toBe("/tasks?settings=skills&add=upload");
});

it("opens a fresh Skill chat and waits for the User to install the reviewed files", async () => {
  const reviewSkill = vi.fn(async () => ({
    ...REVIEW,
    source: "upload",
    repo: "Bot:Research Bot",
    updatesCommitSha: null,
  }));
  const installSkill = vi.fn();
  const href = open(
    { listBots: async () => [RESEARCH], listSkills: async () => [], reviewSkill, installSkill },
    "&add=skill",
  );
  fireEvent.click(await screen.findByText("Make with a Bot"));
  const field = await screen.findByLabelText("Describe the task");
  expect(reviewSkill).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: "Write a weekly report" } });
  fireEvent.click(await screen.findByLabelText("Send task"));
  await screen.findByTestId("skill-review");
  expect(reviewSkill).toHaveBeenCalledWith({ source: "bot", bot: "research", task: "Write a weekly report" });
  expect(href.current).toBe("/tasks?settings=skills&add=make&review=weekly-report");
  expect(screen.getByText(/Made by Research Bot/)).toBeTruthy();
  expect(
    screen.getByText("Can run a script on a Computer even without a slash command. Always requires your Approval."),
  ).toBeTruthy();
  expect(installSkill).not.toHaveBeenCalled();
});

const ENTRY = {
  id: "cat_1",
  slug: "summary",
  name: "Summarize PDF",
  description: "Extract key facts.",
  repo: "acme/skills",
  path: "summary",
  commitSha: NEW,
  publisher: "acme",
  topic: "Files",
  rank: 1,
  installs: 300,
  installsAt: "2026-12-24",
  stars: 42,
  starsAt: "2026-12-25",
  checks: [],
};
it("browses topics, searches locally and opens the fixed version before installation", async () => {
  const call = vi.fn(async () => [ENTRY, { ...ENTRY, ...NOTES, id: "cat_2", rank: 2, topic: "Writing" }]);
  const reviewSkill = vi.fn(async () => ({ ...REVIEW, ...ENTRY, updatesCommitSha: null, catalog: ENTRY }));
  const installSkill = vi.fn(() => new Promise(() => {}));
  open({ call, reviewSkill, installSkill }, "");
  fireEvent.click(await screen.findByText("All topics"));
  expect(await screen.findByText("Databases")).toBeTruthy();
  expect(screen.queryByRole("searchbox", { name: /Search skills/i })).toBeNull();
  fireEvent.click(screen.getByText("Writing"));
  expect(await screen.findByText("Meeting notes")).toBeTruthy();
  expect(screen.queryByRole("searchbox", { name: /Search skills/i })).toBeNull();
  expect(screen.queryByText("Add")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  const search = await screen.findByRole("searchbox", { name: "Search skills, or paste a GitHub link" });
  fireEvent.change(search, { target: { value: "key PDF" } });
  fireEvent.click(await screen.findByRole("button", { name: "Add Summarize PDF" }));
  await screen.findByTestId("skill-review");
  expect(call.mock.calls.every((args: unknown[]) => args.length === 1 && args[0] === "skillCatalog")).toBe(true);
  expect(reviewSkill).toHaveBeenCalledExactlyOnceWith({ source: "catalog", id: ENTRY.id, expectedCommit: NEW });
  expect(screen.getByText(/24 Dec 2026/)).toBeTruthy();
  expect(screen.getByText(/25 Dec 2026/)).toBeTruthy();
  expect(screen.getByText(/Read the files before/)).toBeTruthy();
  const install = await screen.findByRole("button", { name: "Install" });
  fireEvent.click(install);
  fireEvent.click(install);
  await waitFor(() => expect(install.getAttribute("aria-busy")).toBe("true"));
  expect(installSkill).toHaveBeenCalledTimes(1);
});

it("keeps the installed list and GitHub search when the catalog fails", async () => {
  const call = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue([ENTRY]);
  open({ call }, "");
  await screen.findByText("Can't load Skills");
  expect(screen.getByText("Meeting notes")).toBeTruthy();
  expect(screen.getByRole("searchbox", { name: /GitHub/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Most installed")).toBeTruthy();
});

it.each(["fail", "warn"])("shows a %s result and only permits a warning on update", async (result) => {
  const checks = [{ name: "Socket", date: "2026-12-22", result, reason: "Reads outside the folder." }];
  open({ reviewSkillUpdate: async () => ({ ...REVIEW, checks }) });
  await screen.findByText("Update 1.3 is ready");
  fireEvent.click(screen.getByRole("button", { name: "Review" }));
  await screen.findByText(/Reads outside the folder/);
  expect(screen.getByText(result === "fail" ? "Failed" : "Warning")).toBeTruthy();
  expect(!!screen.queryByRole("button", { name: "Update" })).toBe(result === "warn");
  fireEvent.click(screen.getByRole("button", { name: result === "fail" ? "See problem" : "See warning" }));
  const details = await screen.findByRole("dialog", { name: "Socket" });
  expect(details.textContent).toContain("Reads outside the folder.");
  expect(details.textContent).toContain("22 Dec 2026");
});

it("offers a review when the published commit differs from the installed one", async () => {
  const entry = { ...ENTRY, slug: REPORT.slug, name: REPORT.name, path: REPORT.path };
  const checks = [{ name: "Socket", result: "warn", date: "2026-12-25", reason: "Reads the weekly files." }];
  const reviewSkill = vi.fn(async () => ({ ...REVIEW, catalog: entry, checks }));
  const installSkill = vi.fn();
  open({ call: async () => [entry], reviewSkill, installSkill }, "");
  await screen.findByText("Most installed");
  fireEvent.click(await screen.findByRole("button", { name: "Review Weekly report" }));
  expect(await screen.findByText(/Reads the weekly files/)).toBeTruthy();
  expect(reviewSkill).toHaveBeenCalledExactlyOnceWith({ source: "catalog", id: entry.id, expectedCommit: NEW });
  expect(await screen.findByRole("button", { name: "Update" })).toBeTruthy();
  expect(installSkill).not.toHaveBeenCalled();
});

it("shows four topic cards in a narrow window and keeps all twelve topics available", async () => {
  const wide = window.matchMedia;
  window.matchMedia = (() => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  try {
    open({ call: async () => [ENTRY] }, "");
    const all = await screen.findByText("All topics");
    expect(screen.getByText("Official")).toBeTruthy();
    expect(screen.getByText("Writing")).toBeTruthy();
    expect(screen.getByText("Design")).toBeTruthy();
    expect(screen.queryByText("Code")).toBeNull();
    expect(screen.queryByText("Files")).toBeNull();
    fireEvent.click(all);
    expect(await screen.findByText("Databases")).toBeTruthy();
  } finally {
    window.matchMedia = wide;
  }
});

it("keeps one busy Install action below the review in a narrow browser", async () => {
  const wide = window.matchMedia;
  window.matchMedia = (() => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  try {
    const installSkill = vi.fn(() => new Promise(() => {}));
    open(
      {
        call: async () => [ENTRY],
        reviewSkill: async () => ({ ...REVIEW, ...ENTRY, catalog: ENTRY, updatesCommitSha: null }),
        installSkill,
      },
      "",
    );
    fireEvent.click(await screen.findByRole("button", { name: "Add Summarize PDF" }));
    const install = await screen.findByRole("button", { name: "Install" });
    expect(install.closest('[data-slot="action-bar"]')).toBeTruthy();
    fireEvent.click(install);
    fireEvent.click(install);
    await waitFor(() => expect(install.getAttribute("aria-busy")).toBe("true"));
    expect(installSkill).toHaveBeenCalledExactlyOnceWith({ reviewId: "rev_2" });
  } finally {
    window.matchMedia = wide;
  }
});

const PUBLISHED_REPORT = {
  ...ENTRY,
  slug: REPORT.slug,
  name: REPORT.name,
  path: REPORT.path,
  repo: "ACME/Skills",
  commitSha: OLD,
};

it("opens the installed version from the Catalog with the dates of its installs and stars", async () => {
  const href = open({ call: async () => [PUBLISHED_REPORT] }, "");
  await screen.findByText("Most installed");
  fireEvent.click(screen.getByText(REPORT.name));
  expect(await screen.findByText("Installs · 24 Dec 2026")).toBeTruthy();
  expect(screen.getByText("GitHub stars · 25 Dec 2026")).toBeTruthy();
  expect(screen.getByText("300")).toBeTruthy();
  expect(screen.getByText("42")).toBeTruthy();
  expect(href.current).toBe("/tasks?settings=skills&skill=weekly-report");
});

it.each([{ commitSha: NEW }, { repo: "other/skills" }, { path: "Weekly-report" }])(
  "keeps counts from another version or source off installed details (%o)",
  async (change) => {
    open({ call: async () => [{ ...PUBLISHED_REPORT, ...change }] });
    await screen.findByText("1.2, commit 4f2c9a1");
    expect(screen.queryByText(/installs ·|GitHub stars/)).toBeNull();
  },
);

it("opens installed details when the Catalog cannot load", async () => {
  open({
    call: async () => {
      throw new Error("offline");
    },
  });
  await screen.findByText("1.2, commit 4f2c9a1");
  expect(screen.getByRole("button", { name: "scripts/collect.py" })).toBeTruthy();
  expect(screen.queryByText(/installs ·|GitHub stars|Can't load Skills/)).toBeNull();
});

it("filters installed Skills by topic and restores stopped Skills with All", async () => {
  open(
    {
      listSkills: async () => [NOTES, { ...REPORT, stopReason: "Unsafe script" }],
      call: async () => [{ ...ENTRY, path: NOTES.path, topic: "Meetings" }],
    },
    "&show=installed",
  );
  const topic = await screen.findByRole("button", { name: "Meetings" });
  expect(screen.getByText("Weekly report")).toBeTruthy();
  fireEvent.click(topic);
  expect(screen.getByText("Meeting notes")).toBeTruthy();
  expect(screen.queryByText("Weekly report")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  expect(screen.getByText("Weekly report")).toBeTruthy();
});

it("shows stopped Skills first and keeps Remove available", async () => {
  open({ listSkills: async () => [NOTES, { ...REPORT, stopReason: "Unsafe script" }] }, "");
  const stopped = (await screen.findByRole("heading", { name: "Stopped by Duck Bot" })).closest("section")!;
  fireEvent.click(within(stopped).getByText("Weekly report"));
  expect(await screen.findByText("Unsafe script. Your Bots no longer use it.")).toBeTruthy();
  expect(screen.getByText("Safety checks")).toBeTruthy();
  expect(screen.queryByText(/before you install this Skill/)).toBeNull();
  expect(screen.getByRole("button", { name: /SKILL.md/ }).getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText("Try in chat")).toBeNull();
  expect(screen.getByRole("button", { name: "Remove" })).toBeTruthy();
});

it("opens a direct GitHub folder link without a repository selection", async () => {
  const listRepositorySkills = vi.fn();
  const reviewSkill = vi.fn(async () => REVIEW);
  open({ listRepositorySkills, reviewSkill }, "");
  fireEvent.change(await screen.findByRole("searchbox", { name: /Search skills/i }), {
    target: { value: "https://github.com/acme/skills/tree/main/weekly-report" },
  });
  fireEvent.click(await screen.findByRole("button", { name: "Review" }));
  await screen.findByTestId("skill-review");
  expect(listRepositorySkills).not.toHaveBeenCalled();
  expect(reviewSkill).toHaveBeenCalledExactlyOnceWith({
    source: "github",
    repo: "acme/skills",
    ref: "main",
    path: "weekly-report",
  });
});

it("shows progress until the catalog returns and lists the rank, publisher and installs", async () => {
  let finish!: () => void;
  const catalog = new Promise<(typeof ENTRY)[]>((resolve) => {
    finish = () => resolve([ENTRY]);
  });
  open({ call: () => catalog, listSkills: async () => [] }, "");
  await screen.findByRole("searchbox", { name: /Search skills/i });
  await screen.findByRole("progressbar", { name: "Loading" });
  finish();
  await screen.findByRole("button", { name: "Add Summarize PDF" });
  expect(screen.queryByRole("progressbar", { name: "Loading" })).toBeNull();
  const row = screen.getByRole("button", { name: /Summarize PDF By acme Extract key facts/ });
  expect(row.querySelector("img")).toBeNull();
  expect(screen.getByText("1")).toBeTruthy();
  expect(screen.getByText("300")).toBeTruthy();
});

it("withholds Install on a first review when a safety check fails", async () => {
  const checks = [{ name: "Socket", date: "2026-12-22", result: "fail", reason: "Reads outside the folder." }];
  const reviewSkill = async () => ({ ...REVIEW, ...ENTRY, updatesCommitSha: null, checks });
  open({ call: async () => [ENTRY], reviewSkill, listSkills: async () => [] }, "");
  fireEvent.click(await screen.findByRole("button", { name: "Add Summarize PDF" }));
  await screen.findByText(/Reads outside the folder/);
  expect(screen.getByText("Failed")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
});

it.each([false, true])("offers all three ways to add a Skill from the catalog (narrow %s)", async (narrow) => {
  vi.stubGlobal("matchMedia", () => ({ matches: narrow, addEventListener() {}, removeEventListener() {} }));
  try {
    const href = open({ call: async () => [ENTRY] }, "");
    const add = await screen.findByRole("button", { name: "Add a Skill" });
    fireEvent.pointerDown(add, { button: 0, pointerType: "mouse" });
    fireEvent.mouseDown(add, { button: 0 });
    fireEvent.click(add);
    const options = within(await screen.findByRole(narrow ? "dialog" : "menu"));
    expect(options.getByText("From GitHub")).toBeTruthy();
    expect(options.getByText("Make with a Bot")).toBeTruthy();
    fireEvent.click(options.getByText("Upload files"));
    await waitFor(() => expect(href.current).toBe("/tasks?settings=skills&add=upload"));
  } finally {
    vi.unstubAllGlobals();
  }
});

it("offers folder and ZIP pickers under Choose files", async () => {
  open({}, "&add=upload");
  const choose = await screen.findByRole("button", { name: "Choose files" });
  fireEvent.pointerDown(choose, { button: 0, pointerType: "mouse" });
  fireEvent.mouseDown(choose, { button: 0 });
  fireEvent.click(choose);
  const menu = within(await screen.findByRole("menu"));
  expect(menu.getByText("Choose folder")).toBeTruthy();
  expect(menu.getByText("Choose .zip file")).toBeTruthy();
});

it("distinguishes installed, catalog and unlisted folders at the repository commit", async () => {
  open(
    {
      listSkills: async () => [REPORT],
      listRepositorySkills: async () => ({
        repo: ENTRY.repo,
        commitSha: NEW,
        paths: [REPORT.path, ENTRY.path, "other"],
      }),
      call: async () => [ENTRY],
    },
    "",
  );
  const search = await screen.findByRole("searchbox", { name: /Search skills/i });
  fireEvent.change(search, { target: { value: "github.com/acme/skills" } });
  fireEvent.click(await screen.findByRole("button", { name: "Find Skills" }));
  expect(await screen.findByText("Installed")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Review summary" }).textContent).toBe("Add");
  expect(screen.getByText("300")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Review other" }).textContent).toBe("Review");
});

it("returns to the catalog when the installed list is empty", async () => {
  const href = open({ listSkills: async () => [] }, "&show=installed");
  fireEvent.click(await screen.findByRole("button", { name: "See Skills" }));
  expect(href.current).toBe("/tasks?settings=skills");
});
