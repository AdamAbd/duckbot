// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { RoutinesScreen } from "../routines/routines-screen";
import { BOT, NOW, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { TasksScreen } from "../tasks/tasks-screen";
import { DeskScreen } from "./desk-screen";

vi.mock("../../app/app-page", () => ({
  AppPage: ({ children, rightPanel }: { children: ReactNode; rightPanel?: ReactNode }) => (
    <>
      {children}
      {rightPanel}
    </>
  ),
}));

beforeAll(stubDom);
beforeEach(() => {
  vi.setSystemTime(new Date(NOW));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function show(page: ReactNode, methods: Parameters<typeof fakeClient>[0], search: Record<string, string> = {}) {
  const client = fakeClient({
    me: async () => ({ user: { ...USER, timezone: "UTC" }, bots: [BOT] }),
    listBots: async () => [BOT],
    ...methods,
  });
  render(
    <Providers client={client}>
      <NavigationProvider value={{ pathname: "/", search, hash: "", navigate: vi.fn(), back: vi.fn() }}>
        {page}
      </NavigationProvider>
    </Providers>,
  );
}

const agenda = { routines: [], triggers: [], agenda: [] };

it.each([
  ["listDesk", DeskScreen, "All caught up", { needsYou: [], doneWhileAway: [] }],
  ["listTasks", TasksScreen, "No tasks yet", []],
  ["listRoutines", RoutinesScreen, "No routines yet", agenda],
] as const)("shows the empty state only after a successful retry for %s", async (method, Page, empty, result) => {
  const load = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue(result);
  show(<Page />, { [method]: load });
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByText(empty)).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(2);
});

it.each([
  ["getTask", TasksScreen, { task: "gone" }, "This task is gone."],
  ["getRoutine", RoutinesScreen, { routine: "gone", rbot: BOT.slug }, "This Routine is no longer available."],
] as const)("distinguishes a failed request from a missing detail for %s", async (method, Page, search, missing) => {
  const load = vi
    .fn()
    .mockRejectedValueOnce(new Error("network"))
    .mockRejectedValue(new ApiError(404, "not_found", "Not found"));
  show(<Page />, { listTasks: async () => [], listRoutines: async () => agenda, [method]: load }, search);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByText(missing)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Run now" })).toBeNull();
  expect(load).toHaveBeenCalledTimes(2);
});
