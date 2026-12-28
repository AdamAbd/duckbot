// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import type { BotDeletion } from "@duckbot/domain";
import { Toaster } from "@duckbot/ui";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { BOT, MemoryNavigation, NOW, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { BotPanelHost } from "./bot-panel-host";

beforeAll(stubDom);
beforeEach(() => {
  saved = [];
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => (saved.push(b), "blob:x") }));
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

let saved: Blob[] = [];
const CODE = { ...BOT, id: "bot_2", slug: "code-bot", name: "Code Bot", role: "specialist" as const };
const PROFILE = "/chat/code-bot?panel=profile";
const DELETE = `${PROFILE}&delete=1`;
const routine = (id: string) => ({ id, title: id, createdAt: NOW });
const run = { runId: "run_1", origin: "user", status: "working", title: "Fix the login test", startedAt: NOW };

function mount(initial: string, methods: Parameters<typeof fakeClient>[0] = {}) {
  const href = { current: "" };
  const client = fakeClient({
    listBots: async () => [BOT, CODE],
    me: async () => ({ user: USER, bots: [BOT, CODE], hasModelKey: true }),
    listSkills: async () => [],
    listApps: async () => ({ configured: true, catalog: [], connections: [] }),
    listRoutines: async () => ({ routines: [routine("a"), routine("b")], triggers: [], agenda: [] }),
    activeWork: async () => [],
    ...methods,
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial={initial} hrefRef={href}>
        <BotPanelHost />
      </MemoryNavigation>
      <Toaster />
    </Providers>,
  );
  return href;
}
const dialog = (name = "Delete Code Bot?") => screen.findByRole("alertdialog", { name });
const button = (parent: HTMLElement, name: string) => within(parent).findByRole<HTMLButtonElement>("button", { name });
async function press(parent: HTMLElement, name: string) {
  const target = await button(parent, name);
  await waitFor(() => expect(target.disabled).toBe(false));
  await act(async () => void fireEvent.click(target));
}

it("opens from the last row of Profile and shows what goes away and what stays", async () => {
  const deleteBot = vi.fn();
  const listRoutines = vi.fn(async () => ({ routines: [routine("a"), routine("b")], triggers: [], agenda: [] }));
  const href = mount(PROFILE, { deleteBot, listRoutines });
  fireEvent.click(await screen.findByRole("button", { name: /Delete Bot/ }));
  const box = await dialog();
  expect(href.current).toBe(DELETE);
  await within(box).findByText("2 Routines");
  expect(listRoutines).toHaveBeenCalledWith({ bot: "code-bot" });
  for (const text of [
    "You can't undo this.",
    "Chats and Memory",
    "Its place in Groups and Channels",
    "Messages in Groups and Channels stay. So does work in your apps and on your computers.",
  ])
    expect(within(box).getByText(text)).toBeTruthy();
  // Escape closes only the dialog, and nothing is deleted.
  fireEvent.keyDown(box, { key: "Escape" });
  await waitFor(() => expect(href.current).toBe(PROFILE));
  expect(deleteBot).not.toHaveBeenCalled();
});

it("the Chief of Staff has no row and no dialog", async () => {
  mount("/chat/chief-of-staff?panel=profile&delete=1");
  expect(await screen.findByText("Works with")).toBeTruthy();
  expect(screen.queryByText("Delete Bot")).toBeNull();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("names the active Run and offers Stop and delete, but not before it knows", async () => {
  let answer: (work: unknown[]) => void = () => {};
  mount(DELETE, { activeWork: () => new Promise((resolve) => (answer = resolve)) });
  expect((await button(await dialog(), "Delete Bot")).disabled).toBe(true);
  await act(async () => answer([run]));
  const box = await dialog("Code Bot is working");
  expect(within(box).getByText("Fix the login test")).toBeTruthy();
  expect(within(box).getByText("Stops now")).toBeTruthy();
  expect(within(box).getByText("Deleting stops it. You can't undo this.")).toBeTruthy();
  expect((await button(box, "Stop and delete")).disabled).toBe(false);
});

it("locks the dialog while Duck Bot deletes, and says success only after the server confirms", async () => {
  let answer: (state: BotDeletion) => void = () => {};
  const deleteBot = vi.fn((_slug: string, _id: string) => new Promise<BotDeletion>((resolve) => (answer = resolve)));
  const href = mount(DELETE, { deleteBot });
  const box = await dialog();
  await press(box, "Delete Bot");
  expect(deleteBot).toHaveBeenCalledWith("code-bot", "bot_2");
  await within(box).findByRole("button", { name: "Deleting…" });
  expect((await button(box, "Download first")).disabled).toBe(true);
  expect((await button(box, "Close")).disabled).toBe(true);
  fireEvent.keyDown(box, { key: "Escape" });
  expect(href.current).toBe(DELETE);
  expect(screen.queryByText("Code Bot is deleted")).toBeNull();
  await act(async () => answer({ status: "deleted" }));
  expect(await screen.findByText("Code Bot is deleted")).toBeTruthy();
  await waitFor(() => expect(href.current).toBe("/chat/code-bot"));
});

it("an incomplete deletion shows no success, and Try again asks for the same Bot", async () => {
  // A different name: the toast list keeps the texts of the tests before.
  const slow = { ...CODE, name: "Slow Bot" };
  let bots = [BOT, slow];
  const deleteBot = vi
    .fn<() => Promise<BotDeletion>>()
    .mockImplementationOnce(async () => {
      // A new Bot with the same name, from another Surface.
      bots = [BOT, { ...slow, id: "bot_new" }];
      return { status: "deleting" };
    })
    // The server finished by itself.
    .mockRejectedValueOnce(new ApiError(404, "not_found", "Not found"));
  mount(DELETE, { deleteBot, listBots: async () => bots, me: async () => ({ user: USER, bots, hasModelKey: true }) });
  const box = await dialog("Delete Slow Bot?");
  await press(box, "Delete Bot");
  expect((await within(box).findByRole("alert")).textContent).toContain("Some data is not deleted yet.");
  expect(screen.queryByText("Slow Bot is deleted")).toBeNull();
  expect(within(box).queryByRole("button", { name: "Download first" })).toBeNull();
  await press(box, "Try again");
  expect(deleteBot.mock.calls).toEqual([
    ["code-bot", "bot_2"],
    ["code-bot", "bot_2"],
  ]);
  expect(await screen.findByText("Slow Bot is deleted")).toBeTruthy();
});

it("a failed request stays visible with Try again", async () => {
  const deleteBot = vi.fn(async () => {
    throw new ApiError(500, "internal", "Something went wrong");
  });
  const href = mount(DELETE, { deleteBot });
  const box = await dialog();
  await press(box, "Delete Bot");
  expect((await within(box).findByRole("alert")).textContent).toBe("Could not confirm the deletion. Try again.");
  expect((await button(box, "Try again")).disabled).toBe(false);
  expect(href.current).toBe(DELETE);
});

it("Download first saves one file, deletes nothing, and shows a failure", async () => {
  const file = { filename: "code-bot-2026-12-28.md", mimeType: "text/markdown", content: "# Chats" };
  const exportBot = vi.fn(async (_slug: string) => file).mockRejectedValueOnce(new Error("down"));
  const deleteBot = vi.fn();
  mount(DELETE, { exportBot, deleteBot });
  const box = await dialog();
  await press(box, "Download first");
  expect((await within(box).findByRole("alert")).textContent).toBe("Could not save the file. Try again.");
  expect(saved).toHaveLength(0);
  await press(box, "Download first");
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(exportBot).toHaveBeenLastCalledWith("code-bot");
  expect(within(box).queryByRole("alert")).toBeNull();
  expect(deleteBot).not.toHaveBeenCalled();
});
