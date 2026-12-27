// @vitest-environment jsdom
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@duckbot/data";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  const navigate = vi.fn();
  render(
    <Providers client={client}>
      <NavigationProvider value={{ pathname: "/", search, hash: "", navigate, back: vi.fn() }}>
        {page}
      </NavigationProvider>
    </Providers>,
  );
  return navigate;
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
  ["getTask", TasksScreen, { task: "gone" }, "Task no longer available"],
  ["getRoutine", RoutinesScreen, { routine: "gone", rbot: BOT.slug }, "Routine no longer available"],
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

it("closes the details of a removed Task and keeps the filters", async () => {
  const gone = async () => Promise.reject(new ApiError(404, "not_found", "Not found"));
  const search = { task: "gone", view: "board", bot: BOT.slug };
  const navigate = show(<TasksScreen />, { listTasks: async () => [], getTask: gone }, search);
  fireEvent.click(await screen.findByRole("button", { name: "Back to tasks" }));
  expect(navigate.mock.calls[0]?.[0].search).toEqual({ view: "board", bot: BOT.slug, task: undefined });
});

it("returns to the selected week and day after the server accepts Run now", async () => {
  const runRoutineNow = vi.fn().mockResolvedValue({ runId: "run_1", status: "started" });
  const filters = { week: "2025-01-06", day: "2025-01-07", bot: BOT.slug };
  const navigate = show(
    <RoutinesScreen />,
    {
      listRoutines: async () => agenda,
      getRoutine: async () => ({
        routine: { title: "Morning brief", cadence: "Daily", timezone: "UTC", status: "paused" },
        runs: [],
        missed: [],
      }),
      runRoutineNow,
    },
    { ...filters, rbot: BOT.slug, routine: "brief" },
  );
  fireEvent.click(await screen.findByRole("button", { name: "Run now" }));
  await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  expect(runRoutineNow).toHaveBeenCalledWith(BOT.slug, "brief");
  expect(navigate.mock.calls[0]?.[0].search).toEqual({ ...filters, rbot: undefined, routine: undefined });
});

function RefreshDesk() {
  const queryClient = useQueryClient();
  return (
    <>
      <button onClick={() => void queryClient.invalidateQueries()}>Refresh</button>
      <DeskScreen />
    </>
  );
}

it("keeps the cached Usage card and both Desk filters across a failed refresh and Retry", async () => {
  const filter = { bot: BOT.slug, type: "usage-warning" };
  const data = {
    needsYou: [
      {
        id: "warn",
        type: filter.type,
        botId: BOT.id,
        state: "open",
        title: "40 of 50 Runs today",
        meta: { checkedAt: NOW },
        updatedAt: NOW,
        createdAt: NOW,
      },
    ],
    doneWhileAway: [],
  };
  const listDesk = vi
    .fn()
    .mockResolvedValueOnce(data)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(data);
  const navigate = show(<RefreshDesk />, { listDesk }, filter);
  expect(await screen.findByText("40 of 50 Runs today")).toBeTruthy();
  fireEvent.click(screen.getByText("Refresh"));
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(screen.getByText("40 of 50 Runs today")).toBeTruthy();
  await waitFor(() => expect(screen.queryByText("Could not load Desk")).toBeNull());
  expect(listDesk.mock.calls).toEqual([[filter], [filter], [filter]]);
  fireEvent.click(screen.getByRole("button", { name: "Change limit" }));
  expect(navigate).toHaveBeenCalledWith({ pathname: "/chat/" + BOT.slug, search: { panel: "policy", view: "runs" } });
});
