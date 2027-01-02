// @vitest-environment jsdom
import { PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { SettingsHost } from "../settings-host";
import { BOT, MemoryNavigation, NOW, Providers, fakeClient, stubDom } from "../test-utils";

beforeAll(stubDom);
afterEach(cleanup);

function open(
  search: string,
  presence = "online",
  waking = false,
  installed = false,
  multiple = false,
  kind: "mobile" | "web" = "web",
  modern = false,
  expired = false,
) {
  const href = { current: "" };
  const stopCodingRun = vi.fn(async () => ({ stopped: true }));
  const desktop = {
    id: "dsk_1",
    name: "Office",
    color: "violet",
    platform: "linux",
    protocol: modern ? 2 : 1,
    canRemoveFolder: modern,
    canRequestFolder: modern,
    folderRequest: expired
      ? { id: crypto.randomUUID(), path: "~/Work/site", surface: "web", createdAt: 1, expired: true, failed: false }
      : undefined,
    foldersUpdatedAt: NOW,
    pairedAt: NOW,
    lastSeenAt: NOW,
    presence,
    folders: [
      { name: "Site", path: "/home/projects/site" },
      { name: "~/Documents/Reports", path: "/Users/adam/Documents/Reports" },
    ],
    agents: installed
      ? [
          {
            agent: "codex",
            login: "signed_in",
            installed: true,
            ...(modern ? { version: "1.0.0", latestVersion: "1.1.0" } : {}),
          },
        ]
      : [],
  };
  const run = {
    id: "run_1",
    agent: "codex",
    executor: "desktop",
    desktopId: desktop.id,
    title: "Check links",
    startedAt: new Date(Date.now() - 245_000).toISOString(),
    status: "running",
    folder: "/home/projects/site/src",
  };
  const editComputer = vi.fn(async () => ({}));
  const computerAction = vi.fn(async () => ({}));
  const detectDesktopAgents = vi.fn(async () => desktop);
  const desktopFolder = vi.fn(async () => ({ ok: true }));
  const client = fakeClient({
    desktopFolder,
    detectDesktopAgents,
    computerAction,
    listSecrets: async () => [],
    getModelSlots: async () => ({ main: null, backup: null, background: null, agent: "codex", agentComputer: "dsk_1" }),
    editComputer,
    listBots: async () => [BOT],
    getBotSettings: async () => ({ brain: {}, execution: "desktop", desktopId: desktop.id }),
    listCodingRuns: async () => ({
      runs: [
        { ...run, id: "other", desktopId: "dsk_2", title: "Other" },
        { ...run, id: "old", status: "failed", title: "Failed" },
        ...(stopCodingRun.mock.calls.length ? [] : [run]),
        ...(multiple ? [{ ...run, id: "run_3", title: "Check builds" }] : []),
        ...(waking && !stopCodingRun.mock.calls.length
          ? [
              {
                id: "run_2",
                executor: "computer",
                computerId: "cmp_1",
                folder: `~/duckbot/${BOT.id}/work/docs`,
                status: "starting",
                title: "Check tests",
              },
            ]
          : []),
      ],
    }),
    stopCodingRun,
    getCodingRun: async () => ({
      run: {
        id: "run_2",
        kind: "terminal",
        agent: null,
        title: "Check tests",
        startedAt: NOW,
        status: stopCodingRun.mock.calls.length ? "cancelled" : "running",
        exitCode: stopCodingRun.mock.calls.length ? 130 : null,
      },
      removedRows: 5,
      pendingGaps: [{ from: 13, to: 13 }],
      output: [
        { seq: 8, text: "key=[secret]", at: NOW },
        { seq: 11, gapsBefore: [{ from: 9, to: 10 }], text: "<b>literal</b>", at: NOW },
      ],
    }),
    getComputers: async () => ({
      desktops: [desktop],
      computer: {
        hasKey: true,
        folders: [
          { id: "work", path: "work" },
          { id: "notes", path: "notes" },
        ],
        status: "running",
        agents: [],
        availableAgents: ["codex"],
        computer: { id: "cmp_1", name: "Remote", color: "cyan", autoPauseMinutes: 17, createdAt: NOW },
      },
    }),
  });
  render(
    <Providers client={client}>
      <PlatformProvider platform={{ ...createBrowserPlatform(), kind }}>
        <MemoryNavigation initial={"/desk?settings=computers" + search} hrefRef={href}>
          <SettingsHost />
        </MemoryNavigation>
      </PlatformProvider>
    </Providers>,
  );
  return { detectDesktopAgents, desktopFolder, href, stopCodingRun, editComputer, computerAction };
}

it("asks again with the same path after expiry", async () => {
  const { desktopFolder } = open("&desktop=dsk_1", "offline", false, false, false, "web", true, true);
  await screen.findByText("No yes in 24 hours");
  fireEvent.click(screen.getByRole("button", { name: "Ask again" }));
  await waitFor(() =>
    expect(desktopFolder).toHaveBeenCalledWith("dsk_1", { action: "request", path: "~/Work/site", surface: "web" }),
  );
});

it("sends only a request from the phone", async () => {
  const { desktopFolder } = open("&desktop=dsk_1", "offline", false, false, false, "mobile", true);
  fireEvent.click(await screen.findByLabelText("Add folder"));
  fireEvent.change(await screen.findByLabelText("Folder"), { target: { value: "~/Work/site" } });
  fireEvent.click(screen.getByRole("button", { name: "Send request" }));
  await waitFor(() =>
    expect(desktopFolder).toHaveBeenCalledWith("dsk_1", { action: "request", path: "~/Work/site", surface: "mobile" }),
  );
});

it.each(["web", "mobile"] as const)("confirms removal of an unused offline folder on %s", async (kind) => {
  const { desktopFolder } = open("&desktop=dsk_1", "offline", false, false, false, kind, true);
  await screen.findByText("In use by Chief of Staff");
  expect(screen.queryByLabelText("~/site options")).toBeNull();
  fireEvent.click(await screen.findByLabelText("~/Documents/Reports options"));
  fireEvent.click(await screen.findByText("Remove folder"));
  const dialog = within(await screen.findByRole("alertdialog", { name: "Remove this folder?" }));
  expect(desktopFolder).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Remove" }));
  await waitFor(() =>
    expect(desktopFolder).toHaveBeenCalledWith("dsk_1", {
      action: "remove",
      path: "/Users/adam/Documents/Reports",
      updatedAt: Date.parse(NOW),
    }),
  );
});

it.each(["web", "mobile"] as const)(
  "shows only this Desktop’s active Runs and releases a folder after Stop on %s",
  async (kind) => {
    const { stopCodingRun } = open("&desktop=dsk_1", "online", false, false, false, kind);
    expect(await screen.findByText("Added")).toBeTruthy();
    expect(await screen.findByText("In use by Chief of Staff")).toBeTruthy();
    expect(screen.getByText("Check links")).toBeTruthy();
    expect(document.querySelector('[data-slot="duck-avatar"][width="36"]')).toBeTruthy();
    expect(document.querySelector('[data-slot="duck-avatar"][width="28"]')).toBeTruthy();
    expect(screen.getAllByText("~/Documents/Reports")).toHaveLength(1);
    expect(screen.getByText("Chief of Staff · 4 minutes")).toBeTruthy();
    expect(screen.getByText("Used by")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
    expect(screen.queryByText("Other")).toBeNull();
    expect(screen.queryByText("Failed")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(stopCodingRun).toHaveBeenCalledWith(BOT.slug, "run_1"));
    await waitFor(() => expect(screen.queryByText("In use by Chief of Staff")).toBeNull());
  },
);

it("opens headless terminal output, marks gaps and keeps the final result after Stop", async () => {
  const { stopCodingRun } = open("&computer=cmp_1", "online", true);
  expect(await screen.findByText("This Computer has no screen")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "See output" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Output" }));
  expect(await dialog.findByText("key=[secret]")).toBeTruthy();
  expect(dialog.getByText("5 earlier rows removed")).toBeTruthy();
  expect(dialog.getByText("Row 13 unavailable")).toBeTruthy();
  expect(dialog.queryByText("Rows 1–7 unavailable")).toBeNull();
  expect(dialog.getByText("Rows 9–10 unavailable")).toBeTruthy();
  expect(dialog.getByText("<b>literal</b>")).toBeTruthy();
  expect(dialog.getByText(/Last update/)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Stop" }));
  expect(await dialog.findByText(/Stopped · Exit 130/)).toBeTruthy();
  expect(stopCodingRun).toHaveBeenCalledExactlyOnceWith(BOT.slug, "run_2");
  expect(dialog.queryByRole("button", { name: "Stop" })).toBeNull();
});

it("opens the Computer window and goes from the no-screen message to its Run", async () => {
  open("&computer=cmp_1", "online", true);
  fireEvent.click(await screen.findByRole("button", { name: "View screen" }));
  const window = within(await screen.findByRole("dialog", { name: "Computer" }));
  expect(window.getByText("This Computer has no screen")).toBeTruthy();
  fireEvent.click(window.getByRole("button", { name: "See output" }));
  expect(await screen.findByText("key=[secret]")).toBeTruthy();
});

it("lets the User stop a Run while the Computer wakes", async () => {
  const { stopCodingRun } = open("&computer=cmp_1", "online", true);
  expect(await screen.findByText("Check tests")).toBeTruthy();
  expect(screen.queryByText("Check links")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(await screen.findByText("No active Runs")).toBeTruthy();
  expect(stopCodingRun).toHaveBeenCalledWith(BOT.slug, "run_2");
});

it("opens the cloud Computer from its name and keeps Desktop Runs separate", async () => {
  const { href } = open("");
  const tile = await screen.findByRole("button", { name: "Instabox · Remote" });
  const logo = tile.querySelector("img")?.src;
  expect(logo).toBeTruthy();
  fireEvent.click(tile);
  expect(await screen.findByText("Linux · Instabox")).toBeTruthy();
  expect(href.current).toContain("computer=cmp_1");
  expect(screen.getByText("No active Runs")).toBeTruthy();
  expect(screen.getByText("Added")).toBeTruthy();
  expect(screen.getByText("Power")).toBeTruthy();
  expect(screen.getByText("Sleeps after 17 minutes")).toBeTruthy();
  expect(screen.getByText("It wakes up when a Bot needs it.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  const edit = screen.getByRole("button", { name: "Name and color" });
  expect(edit.querySelector("img")?.src).toBe(logo);
});

it("opens the key form from the Instabox section of this Computer", async () => {
  open("&computer=cmp_1");
  expect(await screen.findByText("Instabox key")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Replace" }));
  expect(await screen.findByRole("dialog", { name: "Connect Instabox" })).toBeTruthy();
});

it("returns from an unknown address to Computers and opens an offline Desktop", async () => {
  const { href } = open("&desktop=missing", "offline");
  fireEvent.click(await screen.findByRole("button", { name: "Back to Computers" }));
  expect(href.current).toBe("/desk?settings=computers");
  fireEvent.click(await screen.findByRole("button", { name: "Office" }));
  expect(await screen.findByText(/Offline since .*09:00/)).toBeTruthy();
  expect(href.current).toContain("desktop=dsk_1");
  expect(screen.getByText("Update Desktop for remote access.")).toBeTruthy();
  expect(screen.getByText("Added")).toBeTruthy();
  expect(screen.getByText("Linux")).toBeTruthy();
});

it("protects only the active Computer folder and allows another folder", async () => {
  open("&computer=cmp_1", "online", true);
  expect(await screen.findByText("In use by Chief of Staff")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "work options" })).toBeNull();
  expect(screen.getByRole("button", { name: "notes options" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Add folder" }));
  const field = await screen.findByRole("textbox", { name: "Folder" });
  expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  fireEvent.change(field, { target: { value: "../outside" } });
  expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
});
it("previews all eight named colors and allows a shared color", async () => {
  const { href, editComputer } = open("&desktop=dsk_1");
  fireEvent.click(await screen.findByRole("button", { name: "Name and color" }));
  expect(href.current).toContain("edit=name");
  expect(screen.getByText("No other computer uses this color.")).toBeTruthy();
  for (const name of ["Violet", "Sky", "Orange", "Green", "Pink", "Yellow", "Blue", "Gray"]) {
    expect(screen.getByRole("button", { name, pressed: name === "Violet" })).toBeTruthy();
  }
  fireEvent.click(screen.getByRole("button", { name: "Sky" }));
  expect(screen.getByText("Remote uses this color too.")).toBeTruthy();
  const input = screen.getByRole("textbox", { name: "Name" });
  fireEvent.change(input, { target: { value: " " } });
  expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(input, { target: { value: " Studio " } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(editComputer).toHaveBeenCalledWith({ kind: "desktop", id: "dsk_1", name: "Studio", color: "cyan" }),
  );
  await waitFor(() => expect(href.current).not.toContain("edit=name"));
});

it("opens Name and color from the Computer menu", async () => {
  const { href } = open("&computer=cmp_1");
  const menu = await screen.findByRole("button", { name: "Remote options" });
  fireEvent.pointerDown(menu, { button: 0, pointerType: "mouse" });
  fireEvent.mouseDown(menu, { button: 0 });
  fireEvent.click(menu);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Name and color" }));
  expect(await screen.findByRole("button", { name: "Sky", pressed: true })).toBeTruthy();
  expect(href.current).toContain("computer=cmp_1&edit=name");
});

it("lists the Runs of this computer and returns to details on Cancel", async () => {
  const { href } = open("&desktop=dsk_1&remove=1");
  expect(await screen.findByRole("button", { name: "Stop Runs and remove" })).toBeTruthy();
  expect(screen.getByText("It loses access now. Files stay on it.")).toBeTruthy();
  expect(screen.getByText("Stops: Check links")).toBeTruthy();
  expect(screen.queryByText(/Other|Failed/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(href.current).toBe("/desk?settings=computers&desktop=dsk_1"));
});

it("keeps a running Bot in the confirmation and opens the options for this computer", async () => {
  const { href, computerAction, stopCodingRun } = open("&desktop=dsk_1", "online", false, true);
  const control = await screen.findByRole("switch", { name: "Codex" });
  await waitFor(() => expect(control.hasAttribute("disabled")).toBe(false));
  fireEvent.click(control);
  expect(await screen.findByText("Finishes its Run first")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Keep on" }));
  expect(computerAction).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Codex details" }));
  fireEvent.click(await screen.findByText("Model and effort"));
  await waitFor(() => expect(href.current).toContain("settings=models"));
  expect(href.current).toContain("agent=codex");
  expect(href.current).toContain("computer=dsk_1");
  expect(stopCodingRun).not.toHaveBeenCalled();
});

it("keeps the Computer visible and sends one removal while the answer is pending", async () => {
  const { computerAction } = open("&computer=cmp_1&remove=1");
  let finish!: () => void;
  computerAction.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({});
      }),
  );
  const remove = await screen.findByRole("button", { name: "Remove" });
  act(() => {
    remove.click();
    remove.click();
  });
  expect(await screen.findByRole("button", { name: "Removing…" })).toBeTruthy();
  expect(screen.getByText("Remove Remote?")).toBeTruthy();
  expect(computerAction).toHaveBeenCalledExactlyOnceWith({ action: "remove", account: "PRIMARY", computerId: "cmp_1" });
  finish();
  await waitFor(() => expect(screen.queryByText("Remove Remote?")).toBeNull());
});

it("adds only installed Coding Agents that a cloud Computer supports", async () => {
  const { computerAction } = open("&computer=cmp_1");
  fireEvent.click(await screen.findByRole("button", { name: "Add a coding agent" }));
  expect(await screen.findByText("Already on this computer")).toBeTruthy();
  expect(screen.getByText("Not installed yet")).toBeTruthy();
  expect(screen.queryByText("Antigravity")).toBeNull();
  expect(screen.queryByText("OpenCode")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() =>
    expect(computerAction).toHaveBeenCalledWith({ action: "add-agent", id: "cmp_1", agent: "codex" }),
  );
});

it("keeps an inherited Main model after Stop until the User selects a replacement", async () => {
  const { computerAction, href } = open("&desktop=dsk_1", "online", false, true);
  fireEvent.click(await screen.findByRole("button", { name: "Codex details" }));
  expect((await screen.findByRole("button", { name: "Stop the Run to remove it" })).hasAttribute("disabled")).toBe(
    true,
  );
  expect(screen.getByText("Signed in on this computer")).toBeTruthy();
  expect(screen.getByText("If you turn it off, this Run finishes.")).toBeTruthy();
  expect(within(screen.getAllByRole("dialog").at(-1)!).getByText(/ · (Less than a minute|\d+ minutes?)$/)).toBeTruthy();
  const stop = within(screen.getAllByRole("dialog").at(-1)!).getByRole("button", { name: "Stop" });

  fireEvent.click(stop);
  fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
  expect(await screen.findByText("Choose another Main model for each Bot first.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
  fireEvent.click(screen.getByText("Uses it as Main model"));
  await waitFor(() => expect(href.current).toContain("/chat/" + BOT.slug + "?panel=profile&view=models"));
  expect(computerAction).not.toHaveBeenCalled();
});

it("keeps a separate Stop action for each Run when removal is blocked", async () => {
  const { stopCodingRun, computerAction } = open("&desktop=dsk_1", "online", false, true, true);
  fireEvent.click(await screen.findByRole("button", { name: "Codex details" }));
  expect((await screen.findByRole("button", { name: "Stop the Run to remove it" })).hasAttribute("disabled")).toBe(
    true,
  );
  const buttons = within(screen.getAllByRole("dialog").at(-1)!).getAllByRole("button", { name: "Stop" });
  expect(buttons).toHaveLength(2);
  fireEvent.click(buttons[1]!);
  await waitFor(() => expect(stopCodingRun).toHaveBeenCalledExactlyOnceWith(BOT.slug, "run_3"));
  expect(computerAction).not.toHaveBeenCalled();
});

it("uses the machine name as the only visible heading on narrow details", async () => {
  const wide = window.matchMedia;
  window.matchMedia = (() => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  try {
    open("&desktop=dsk_1");
    expect(await screen.findByRole("heading", { name: "Office" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Computers" })).toBeNull();
    const output = await screen.findByRole("button", { name: "See output" });
    expect(output.querySelector("svg")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
  } finally {
    window.matchMedia = wide;
  }
});

it("announces Loading until the selected Desktop arrives", async () => {
  open("&desktop=dsk_1");
  expect(screen.getByRole("progressbar", { name: "Loading" })).toBeTruthy();
  expect(await screen.findByRole("heading", { name: "Office" })).toBeTruthy();
  expect(screen.queryByRole("progressbar", { name: "Loading" })).toBeNull();
});

it("distinguishes active, signed in, signed out and disabled Coding Agents on one Desktop", async () => {
  const agents = [
    { agent: "codex", login: "signed_in", installed: true },
    { agent: "claude-code", login: "signed_in", installed: true },
    { agent: "agy", login: "signed_out", installed: true },
    { agent: "opencode", login: "signed_in", installed: true },
  ];
  const desktop = {
    id: "dsk_1",
    name: "Office",
    platform: "linux",
    pairedAt: NOW,
    presence: "online",
    folders: [],
    disabledAgents: ["opencode"],
    agents,
  };
  const client = fakeClient({
    getComputers: async () => ({ desktops: [desktop], computer: { computer: null } }),
    listBots: async () => [BOT],
    getModelSlots: async () => ({ main: null, backup: null, background: null }),
    getBotSettings: async () => ({
      brain: { agent: "codex", agentComputer: desktop.id },
      execution: "desktop",
      desktopId: desktop.id,
    }),
    listCodingRuns: async () => ({ runs: [] }),
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial="/desk?settings=computers&desktop=dsk_1" hrefRef={{ current: "" }}>
        <SettingsHost />
      </MemoryNavigation>
    </Providers>,
  );
  expect(await screen.findByText("In use by Chief of Staff")).toBeTruthy();
  expect(screen.getByText("Signed in")).toBeTruthy();
  expect(screen.getByText("Not signed in")).toBeTruthy();
  expect(screen.getByText("Off")).toBeTruthy();
  expect(screen.getByRole("switch", { name: "OpenCode", checked: false })).toBeTruthy();
});

it("uses the same Offline since time in the phone list and details", async () => {
  open("&desktop=dsk_1", "offline", false, false, false, "mobile");
  expect(await screen.findByText(/^Offline since .*09:00/)).toBeTruthy();
});

it.each(["web", "mobile"] as const)("updates from the Version row on %s", async (kind) => {
  const { computerAction } = open("&desktop=dsk_1", "online", false, true, false, kind, true);
  fireEvent.click(await screen.findByRole("button", { name: "Codex details" }));
  expect(await screen.findByText("Update ready")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Update" }));
  await waitFor(() =>
    expect(computerAction).toHaveBeenCalledExactlyOnceWith({
      action: "update-agent",
      id: "dsk_1",
      agent: "codex",
      revision: 0,
    }),
  );
});

it("checks every computer on Refresh and does not wake the cloud Computer", async () => {
  const { detectDesktopAgents, computerAction } = open("&desktop=dsk_1", "online", false, true, false, "web", true);
  await screen.findByRole("button", { name: "Codex details" });
  expect(detectDesktopAgents).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(detectDesktopAgents).toHaveBeenCalledWith("dsk_1"));
  expect(computerAction).toHaveBeenCalledWith({ action: "detect", account: "PRIMARY", wake: false });
});
