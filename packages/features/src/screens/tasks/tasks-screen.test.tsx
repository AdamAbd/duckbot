// @vitest-environment jsdom
import type { TaskView } from "@duckbot/domain";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { BOT, NOW, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { TasksScreen } from "./tasks-screen";

vi.mock("../../app/app-page", () => ({ AppPage: ({ children }: { children: ReactNode }) => <>{children}</> }));

beforeAll(stubDom);
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const TASK: TaskView = {
  id: "task_1",
  title: "Renew domain",
  notes: "",
  status: "blocked",
  assignedBotId: BOT.id,
  origin: { kind: "user" },
  dependsOn: [],
  labels: [],
  lease: null,
  link: null,
  thread: null,
  detail: "Waiting on you",
  detailLine: "Waiting on you",
  createdAt: NOW,
  updatedAt: NOW,
};

it.each(["list", "board"])("shows the orange line only for a saved Approval, in the %s view", async (view) => {
  const server = { task: TASK };
  const client = fakeClient({
    me: async () => ({ user: { ...USER, timezone: "UTC" }, bots: [BOT] }),
    listBots: async () => [BOT],
    listTasks: async () => [server.task],
  });
  render(
    <Providers client={client}>
      <NavigationProvider value={{ pathname: "/tasks", search: { view }, hash: "", navigate: vi.fn(), back: vi.fn() }}>
        <TasksScreen />
      </NavigationProvider>
    </Providers>,
  );
  // Bot text stays muted.
  expect((await screen.findByText("Waiting on you")).className).not.toContain("text-warning");
  expect(screen.queryByText("Needs your Approval")).toBeNull();
  server.task = { ...TASK, approval: { id: "apr_1", botId: BOT.id, background: true } };
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect((await screen.findByText("Needs your Approval")).className).toContain("text-warning");
  server.task = TASK;
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  await waitFor(() => expect(screen.queryByText("Needs your Approval")).toBeNull());
});
