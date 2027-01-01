// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { IdempotencyKey, type TaskView } from "@duckbot/domain";
import { Toaster } from "@duckbot/ui";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { BOT, NOW, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { TaskPanelHost } from "./task-panel";

beforeAll(stubDom);
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const HELD: TaskView = {
  id: "task_1",
  title: "Compare pricing",
  notes: "",
  status: "in_progress",
  assignedBotId: BOT.id,
  origin: { kind: "user" },
  dependsOn: [],
  labels: [],
  lease: {
    botId: "bot_2",
    holderKind: "bot",
    holderName: "Research Bot",
    acquiredAt: NOW,
    expiresAt: "2026-12-11T09:30:00.000Z",
  },
  link: null,
  thread: null,
  detail: "",
  detailLine: "From you",
  createdAt: NOW,
  updatedAt: NOW,
};
const FREE: TaskView = { ...HELD, status: "todo", lease: null };
const thread = { channelId: "chn_1", channelSlug: "launch", threadId: "cthr_1" };
const channel = (slug: string, archived = false) => ({
  id: `chn_${slug}`,
  slug,
  name: slug,
  description: "",
  members: [],
  archived,
  createdAt: NOW,
});

/** A server with one Task; `methods` replace its answers. */
function show(task: TaskView, methods: Parameters<typeof fakeClient>[0] = {}) {
  const server = { task };
  const navigate = vi.fn();
  const client = fakeClient({
    me: async () => ({ user: { ...USER, timezone: "UTC" }, bots: [BOT] }),
    listBots: async () => [BOT],
    listTasks: async () => [server.task],
    getTask: async () => server.task,
    listChannels: async () => [channel("general"), channel("launch"), channel("old", true)],
    ...methods,
  });
  render(
    <Providers client={client}>
      <NavigationProvider value={{ pathname: "/tasks", search: {}, hash: "", navigate, back: vi.fn() }}>
        <TaskPanelHost taskId={task.id} onClose={vi.fn()} onMoved={vi.fn()} />
        <Toaster />
      </NavigationProvider>
    </Providers>,
  );
  return { server, navigate };
}

const status = () => screen.getByRole("combobox", { name: "Status" }).textContent;
const keysOf = (fn: { mock: { calls: unknown[][] } }) =>
  fn.mock.calls.map((call) => (call[1] as { idempotencyKey?: string }).idempotencyKey);
const openDiscuss = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Discuss" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("combobox", { name: "Channel" });
  return dialog;
};

it("shows the holder with the end time, and To do without a holder after Release", async () => {
  const releaseTask = vi.fn(async () => FREE);
  const { server } = show(HELD, { releaseTask });
  expect(await screen.findByText("Claimed by")).toBeTruthy();
  expect(screen.getByText("Research Bot · until 09:30")).toBeTruthy();
  expect(status()).toBe("In progress");
  server.task = FREE;
  fireEvent.click(screen.getByRole("button", { name: "Release" }));
  expect(await screen.findByText("No one")).toBeTruthy();
  expect(status()).toBe("To do");
  expect(screen.queryByRole("button", { name: "Release" })).toBeNull();
  expect(releaseTask).toHaveBeenCalledExactlyOnceWith("task_1");
});

it("keeps the holder and shows a message when Release fails", async () => {
  show(HELD, { releaseTask: async () => Promise.reject(new TypeError("Failed to fetch")) });
  fireEvent.click(await screen.findByRole("button", { name: "Release" }));
  expect(await screen.findByText("Couldn't release this task. Try again.")).toBeTruthy();
  expect(screen.getByText("Research Bot · until 09:30")).toBeTruthy();
  expect(status()).toBe("In progress");
});

it("shows an expired claim as To do without a click", async () => {
  const { server } = show(HELD);
  await screen.findByText("Research Bot · until 09:30");
  server.task = FREE;
  await act(() => vi.advanceTimersByTimeAsync(30 * 60_000 + 10_000));
  expect(screen.getByText("No one")).toBeTruthy();
  expect(status()).toBe("To do");
});

it("lists the open Channels in the Discuss dialog; Cancel changes nothing", async () => {
  const linkTaskThread = vi.fn();
  const { navigate } = show(FREE, { linkTaskThread });
  const dialog = await openDiscuss();
  expect(within(dialog).getByText("Start a Thread in #general about Compare pricing.")).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("combobox", { name: "Channel" }));
  expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["#general", "#launch"]);
  const launch = screen.getByRole("option", { name: "#launch" });
  fireEvent.pointerDown(launch);
  fireEvent.click(launch);
  expect(await screen.findByText("Start a Thread in #launch about Compare pricing.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(linkTaskThread).not.toHaveBeenCalled();
  expect(navigate).not.toHaveBeenCalled();
});

it("opens the linked Thread after Discuss", async () => {
  const linkTaskThread = vi.fn(async () => ({ ...FREE, thread }));
  const { navigate } = show(FREE, { linkTaskThread });
  const dialog = await openDiscuss();
  fireEvent.click(within(dialog).getByRole("button", { name: "Discuss" }));
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith({ pathname: "/channels/launch", search: { thread: "cthr_1" } }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("shows the new name of a renamed Channel and opens its address", async () => {
  const listChannels = async () => [{ ...channel("launch"), name: "release" }];
  const { navigate } = show({ ...FREE, thread }, { listChannels });
  expect(await screen.findByText("#release")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Open thread" }));
  expect(navigate).toHaveBeenCalledWith({ pathname: "/channels/launch", search: { thread: "cthr_1" } });
});

it("sends one key for a double click", async () => {
  const linkTaskThread = vi.fn(async () => ({ ...FREE, thread }));
  const { navigate } = show(FREE, { linkTaskThread });
  const discuss = within(await openDiscuss()).getByRole("button", { name: "Discuss" });
  fireEvent.click(discuss);
  fireEvent.click(discuss);
  await waitFor(() => expect(navigate).toHaveBeenCalled());
  expect(new Set(keysOf(linkTaskThread)).size).toBe(1);
  expect(navigate).toHaveBeenCalledOnce();
});

it("keeps the dialog open with a message when Discuss fails, and a retry opens the Thread", async () => {
  const linkTaskThread = vi
    .fn()
    .mockRejectedValueOnce(new ApiError(409, "conflict", "This Channel is archived"))
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValue({ ...FREE, thread });
  const { server, navigate } = show(FREE, { linkTaskThread });
  const dialog = await openDiscuss();
  const discuss = within(dialog).getByRole("button", { name: "Discuss" });
  fireEvent.click(discuss);
  expect(await within(dialog).findByText("This Channel is archived")).toBeTruthy();
  expect(screen.queryByText("Open thread")).toBeNull();
  expect(navigate).not.toHaveBeenCalled();
  // The answer is lost, but the server made the Thread. The refresh shows it below the dialog.
  server.task = { ...FREE, thread };
  fireEvent.click(discuss);
  expect(await within(dialog).findByText("Couldn't start the Thread. Try again.")).toBeTruthy();
  expect(await screen.findByText("Open thread")).toBeTruthy();
  fireEvent.click(discuss);
  await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  const keys = keysOf(linkTaskThread);
  expect(keys).toHaveLength(3);
  expect(new Set(keys).size).toBe(1);
  expect(IdempotencyKey.safeParse(keys[0]).success).toBe(true);
});

it.each([
  [
    { id: "apr_1", botId: BOT.id, background: true },
    { pathname: "/desk", search: { item: "apr_1" } },
  ],
  [{ id: "apr_1", botId: BOT.id, background: false }, `/chat/${BOT.slug}`],
])("opens the Approval of the Task, and the line goes without a click", async (approval, target) => {
  const { server, navigate } = show({ ...FREE, approval });
  expect(await screen.findByText("Needs your Approval")).toBeTruthy();
  await waitFor(() =>
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Open Approval" }).disabled).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: "Open Approval" }));
  expect(navigate).toHaveBeenCalledExactlyOnceWith(target);
  server.task = FREE;
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  await waitFor(() => expect(screen.queryByText("Needs your Approval")).toBeNull());
  expect(screen.queryByRole("button", { name: "Open Approval" })).toBeNull();
});
