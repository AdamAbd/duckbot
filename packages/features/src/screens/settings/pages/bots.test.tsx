// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { SettingsHost } from "../settings-host";
import { BOT, MemoryNavigation, Providers, fakeClient, stubDom } from "../test-utils";

beforeAll(stubDom);
afterEach(cleanup);

const writer = {
  ...BOT,
  id: "bot_2",
  slug: "writer",
  name: "Writer",
  role: "specialist",
  description: "Check my drafts.",
};
function open(path: string, methods: Parameters<typeof fakeClient>[0] = {}) {
  const href = { current: "" };
  const client = fakeClient({
    listBots: async () => [BOT, writer],
    getBotSettings: async () => ({ disabledSkills: ["review"] }),
    listSkills: async () => [
      { slug: "review", name: "Code review" },
      { slug: "draft", name: "Draft edits" },
    ],
    listRoutines: async () => ({ routines: [], triggers: [], agenda: [] }),
    activeWork: async () => [],
    ...methods,
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial={path} hrefRef={href}>
        <SettingsHost />
      </MemoryNavigation>
    </Providers>,
  );
  return href;
}

it("opens Your Bots first and searches by name", async () => {
  open("/desk?settings=bots");
  expect(await screen.findByText("Your Bots")).toBeTruthy();
  expect(await screen.findByText("Chief of Staff")).toBeTruthy();
  const search = screen.getByPlaceholderText("Search Bots");
  fireEvent.change(search, { target: { value: " WRIT " } });
  expect(screen.queryByText("Chief of Staff")).toBeNull();
  expect(screen.getByText("Writer")).toBeTruthy();
  fireEvent.change(search, { target: { value: "drafts" } });
  expect(screen.getByText("No Bots found")).toBeTruthy();
});

it("opens a Bot by its address and shows its own Skills and Routines", async () => {
  const listRoutines = vi.fn(async () => ({
    routines: [{ id: "r1", title: "Monday summary" }],
    triggers: [],
    agenda: [],
  }));
  const href = open("/desk?settings=bots&bot=writer", { listRoutines });
  expect(await screen.findByText("Check my drafts.")).toBeTruthy();
  expect(await screen.findByText("Draft edits")).toBeTruthy();
  expect(screen.queryByText("Code review")).toBeNull();
  expect(await screen.findByText("Monday summary")).toBeTruthy();
  expect(listRoutines).toHaveBeenCalledWith({ bot: "writer" });
  fireEvent.click(await screen.findByRole("button", { name: "Open chat" }));
  expect(href.current).toBe("/chat/writer");
});

it("preserves a Tasks filter when the User opens a different Bot in Settings", async () => {
  const href = open("/tasks?view=board&bot=chief-of-staff&settings=account");
  fireEvent.click(await screen.findByRole("button", { name: "Bots" }));
  fireEvent.click(await screen.findByText("Writer"));
  await screen.findByRole("button", { name: "Open chat" });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(href.current).toBe("/tasks?view=board&bot=chief-of-staff");
});

it("offers the Bot Panel deletion dialog only for a specialist", async () => {
  const deleteBot = vi.fn(async () => ({ status: "deleted" }));
  const href = open("/chat/chief-of-staff?settings=bots&bot=chief-of-staff&delete=1", {
    deleteBot,
    listBots: async () => (deleteBot.mock.calls.length ? [BOT] : [BOT, writer]),
  });
  await screen.findByRole("button", { name: "Open chat" });
  expect(screen.queryByRole("button", { name: /Delete Bot/ })).toBeNull();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  fireEvent.click(await screen.findByText("Writer"));
  fireEvent.click(await screen.findByRole("button", { name: /Delete Bot/ }));
  const dialog = await screen.findByRole("alertdialog", { name: "Delete Writer?" });
  expect(href.current).toContain("delete=1");
  const confirm = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Delete Bot" });
  await waitFor(() => expect(confirm.disabled).toBe(false));
  fireEvent.click(confirm);
  await waitFor(() => expect(href.current).toBe("/chat/chief-of-staff?settings=bots"));
  expect(deleteBot).toHaveBeenCalledWith("writer", "bot_2");
  expect(screen.queryByText("Writer")).toBeNull();
});
