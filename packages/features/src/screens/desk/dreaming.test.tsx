// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { BOT, NOW, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { DeskScreen } from "./desk-screen";

vi.mock("../../app/app-page", () => ({ AppPage: ({ children }: { children: ReactNode }) => <>{children}</> }));
beforeAll(stubDom);
afterEach(cleanup);

const CHANGE = {
  id: "c1",
  layer: "long-term",
  op: "add",
  targetId: "m1",
  before: null,
  after: "Likes tea",
  source: "dreaming",
  createdAt: NOW,
  undoneAt: null,
  runId: "run_1",
};
const DREAM = {
  id: "d1",
  type: "dreaming",
  botId: BOT.id,
  refId: "run_1",
  title: "Memory updated overnight",
  body: "1 change",
  state: "resolved",
  meta: {},
  createdAt: NOW,
  updatedAt: NOW,
};

function open(methods: Parameters<typeof fakeClient>[0]) {
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [BOT] }),
    listBots: async () => [BOT],
    listDesk: async () => ({ needsYou: [], doneWhileAway: [DREAM] }),
    memoryChangelog: async () => [CHANGE],
    ...methods,
  });
  const search = { type: "dreaming" };
  render(
    <Providers client={client}>
      <NavigationProvider value={{ pathname: "/desk", search, hash: "", navigate: vi.fn(), back: vi.fn() }}>
        <DeskScreen />
      </NavigationProvider>
    </Providers>,
  );
}
const down = () => Promise.reject(new ApiError(500, "internal", "Internal error"));

it.each([
  ["memoryChangelog", [CHANGE]],
  ["listBots", [BOT]],
])("shows Try again, not 0 changes, when %s fails", async (method, data) => {
  const load = vi.fn(down as () => Promise<unknown>);
  open({ [method]: load });
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(screen.queryByText(/^\d+ changes?$/)).toBeNull();
  load.mockResolvedValue(data);
  fireEvent.click(retry);
  expect(await screen.findByText("Likes tea")).toBeTruthy();
  expect(screen.getByText("1 change")).toBeTruthy();
});

it("shows Try again when the list does not load after an Undo", async () => {
  const memoryChangelog = vi.fn(async () => [CHANGE] as unknown[]);
  open({ memoryChangelog, undoMemoryChange: async () => ({ ...CHANGE, undoneAt: NOW }) });
  const undo = await screen.findByRole("button", { name: "Undo" });
  memoryChangelog.mockImplementation(down);
  fireEvent.click(undo);
  expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
});

it("keeps the change in the card when its Undo fails, with a message", async () => {
  open({ undoMemoryChange: down });
  fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Couldn't undo this change. Try again.");
  expect(screen.getByText("Likes tea")).toBeTruthy();
});
