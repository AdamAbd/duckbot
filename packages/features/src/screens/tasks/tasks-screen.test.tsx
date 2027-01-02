// @vitest-environment jsdom
import { focusManager, onlineManager } from "@tanstack/react-query";
import { ApiError } from "@duckbot/data";
import type { TaskView } from "@duckbot/domain";
import { Toaster } from "@duckbot/ui";
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { BOT, NOW, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { TasksScreen } from "./tasks-screen";

vi.mock("../../app/app-page", () => ({
  AppPage: ({ children, topBar, rightPanel }: Record<"children" | "topBar" | "rightPanel", ReactNode>) => (
    <>
      <div data-testid="top-bar">{topBar}</div>
      <main>{children}</main>
      {rightPanel}
    </>
  ),
}));

beforeAll(stubDom);
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) });
});
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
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
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect((await screen.findByText("Needs your Approval")).className).toContain("text-warning");
  server.task = TASK;
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  await waitFor(() => expect(screen.queryByText("Needs your Approval")).toBeNull());
});

const CODE = { ...BOT, id: "bot_2", slug: "code-bot", name: "Code Bot", role: "bot" as const };
const task = (id: string, title: string, more: Partial<TaskView> = {}): TaskView => ({
  ...TASK,
  id,
  title,
  status: "todo",
  detail: "",
  detailLine: "From you",
  ...more,
});
const PLAN = task("task_plan", "Plan the launch", { labels: ["launch"] });
const SHIP = task("task_ship", "Ship the page", { status: "in_progress", assignedBotId: CODE.id, labels: ["web"] });
const gone = async () => Promise.reject(new ApiError(404, "not_found", "Not found"));

/** A server with `tasks`, and a URL that changes. `methods` replace the answers. */
function show(tasks: TaskView[], initial: Record<string, string> = {}, methods: Parameters<typeof fakeClient>[0] = {}) {
  const search = { current: initial as Record<string, string | undefined> };
  const client = fakeClient({
    me: async () => ({ user: { ...USER, timezone: "UTC" }, bots: [CODE, BOT] }),
    listBots: async () => [CODE, BOT],
    listTasks: async () => tasks,
    getTask: async (id: string) => tasks.find((t) => t.id === id) ?? gone(),
    ...methods,
  });
  function Page() {
    const [value, setValue] = useState(search.current);
    search.current = value;
    const navigate = (to: { search?: Record<string, string | undefined> }) =>
      setValue(Object.fromEntries(Object.entries(to.search ?? {}).filter(([, v]) => v !== undefined)));
    return (
      <NavigationProvider value={{ pathname: "/tasks", search: value, hash: "", navigate, back: vi.fn() } as never}>
        <TasksScreen />
        <Toaster />
      </NavigationProvider>
    );
  }
  render(
    <Providers client={client}>
      <Page />
    </Providers>,
  );
  return search;
}
const topBar = () => within(screen.getByTestId("top-bar"));
const page = () => within(screen.getByRole("main"));
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("Toolbar", () => {
  it("keeps the selected Task and all filters when the view changes", async () => {
    const start = { task: SHIP.id, bot: CODE.slug, status: "in_progress", label: "web" };
    const search = show([PLAN, SHIP], start);
    await page().findByRole("button", { name: /Ship the page/ });
    fireEvent.click(topBar().getByRole("tab", { name: "Board" }));
    expect(search.current).toEqual({ ...start, view: "board" });
    const column = await page().findByRole("region", { name: "In progress" });
    expect(within(column).getByText("Ship the page")).toBeTruthy();
    fireEvent.click(topBar().getByRole("tab", { name: "List" }));
    expect(search.current).toEqual(start);
  });

  it("filters by Bot, status and label from one menu, and each pill removes its filter", async () => {
    const search = show([PLAN, SHIP]);
    await page().findByText("Plan the launch");
    const filter = topBar().getByRole("button", { name: "Filter Tasks" });
    for (const option of ["Code Bot", "In progress", "web"]) {
      fireEvent.click(filter);
      fireEvent.click(within(await screen.findByRole("menu")).getByText(option));
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    }
    expect(search.current).toEqual({ bot: CODE.slug, status: "in_progress", label: "web" });
    expect(page().queryByText("Plan the launch")).toBeNull();
    click("Remove filter: Code Bot");
    click("Remove filter: In progress");
    click("Remove filter: web");
    expect(search.current).toEqual({});
    expect(page().getByText("Plan the launch")).toBeTruthy();
  });
});

describe("List", () => {
  it("has one card for each status with a match, and an icon on each row", async () => {
    show([PLAN, task("task_2", "Check invoices"), SHIP]);
    const todo = await page().findByRole("region", { name: "To do" });
    expect(within(todo).getAllByRole("list")).toHaveLength(1);
    const rows = within(todo).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.querySelector('[data-slot="item-media"] svg')).toBeTruthy();
    expect(within(todo).getByText("From you · launch")).toBeTruthy();
    expect(page().getAllByRole("region")).toHaveLength(2);
  });

  it.each<Record<string, string>>([{}, { view: "board" }])(
    "offers Clear filters when no Task matches, and keeps the view %j",
    async (view) => {
      const search = show([PLAN], { ...view, status: "blocked", label: "old", bot: "deleted-bot" });
      expect(await page().findByText("No matching Tasks")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Remove filter: deleted-bot" })).toBeTruthy();
      click("Clear filters");
      expect(search.current).toEqual(view);
      expect(await page().findByText("Plan the launch")).toBeTruthy();
    },
  );

  it("offers a new Task on an empty page", async () => {
    show([]);
    await page().findByText("No tasks yet");
    fireEvent.click(page().getByRole("button", { name: "New task" }));
    expect(await screen.findByRole("dialog", { name: "New task" })).toBeTruthy();
  });
});

describe("Recovery", () => {
  it.each(["listTasks", "listBots"])(
    "shows an error and no empty list when %s fails, and keeps the view",
    async (m) => {
      const good = m === "listTasks" ? [SHIP] : [CODE];
      const load = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue(good);
      const start = { view: "board", bot: CODE.slug };
      const search = show([SHIP], start, { [m]: load });
      expect(await page().findByText("Could not load tasks")).toBeTruthy();
      expect(page().queryByText(/No tasks yet|No matching Tasks/)).toBeNull();
      click("Try again");
      expect(await page().findByText("Ship the page")).toBeTruthy();
      expect(search.current).toEqual(start);
    },
  );

  it("keeps the error while the next refresh runs, and shows the Tasks when they arrive", async () => {
    let answer!: (tasks: TaskView[]) => void;
    const listTasks = vi
      .fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    show([], {}, { listTasks });
    await page().findByText("Could not load tasks");
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(listTasks).toHaveBeenCalledTimes(2);
    expect(page().getByText("Could not load tasks")).toBeTruthy();
    await act(async () => answer([PLAN]));
    expect(await page().findByText("Plan the launch")).toBeTruthy();
    expect(page().queryByText("Could not load tasks")).toBeNull();
  });

  it("keeps the page of a removed Task, without new requests", async () => {
    const getTask = vi.fn(gone);
    show([PLAN], { task: "gone" }, { getTask });
    await page().findByText("Task no longer available");
    const calls = getTask.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(getTask).toHaveBeenCalledTimes(calls);
    expect(page().getByText("Task no longer available")).toBeTruthy();
  });

  it("opens the page of a removed Task, and Back to tasks keeps the view and the filters", async () => {
    const filters = { view: "board", bot: BOT.slug, status: "todo", label: "launch" };
    const search = show([PLAN], { ...filters, task: "gone" });
    expect(await page().findByText("Task no longer available")).toBeTruthy();
    expect(document.querySelector('[data-slot="task-panel"]')).toBeNull();
    expect(page().queryByText("Plan the launch")).toBeNull();
    click("Back to tasks");
    expect(search.current).toEqual(filters);
    expect(await page().findByText("Plan the launch")).toBeTruthy();
  });

  it.each([
    [new ApiError(409, "conflict", "A Task cannot move from done to in_progress"), "It stays in its original column."],
    [new Error("network"), "Check your connection, then try again."],
  ])("returns the card after a failed move and says what happened (%s)", async (error, message) => {
    const moveTask = vi.fn(() => Promise.reject(error));
    show([PLAN], { view: "board" }, { moveTask });
    const card = await page().findByRole("button", { name: /Plan the launch/ });
    const done = page().getByRole("region", { name: "Done" });
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (k: string, v: string) => data.set(k, v),
      getData: (k: string) => data.get(k) ?? "",
      get types() {
        return [...data.keys()];
      },
    };
    fireEvent(card, createEvent.dragStart(card, { dataTransfer }));
    fireEvent(done, createEvent.drop(done, { dataTransfer }));
    expect(await screen.findByText("Could not move this Task")).toBeTruthy();
    expect(screen.getByText(message)).toBeTruthy();
    expect(moveTask).toHaveBeenCalledWith(PLAN.id, { status: "done" });
    expect(within(page().getByRole("region", { name: "To do" })).getByText("Plan the launch")).toBeTruthy();
  });
});

describe("New task", () => {
  const create = async (search: Record<string, string>) => {
    const createTask = vi.fn(async () => PLAN);
    show([PLAN], search, { createTask });
    await page().findByText(/Plan the launch|No matching Tasks/);
    fireEvent.click(topBar().getByRole("button", { name: "New task" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "Title" }), { target: { value: "Write the plan" } });
    return createTask;
  };

  it.each([
    [{}, BOT.slug],
    [{ bot: CODE.slug }, CODE.slug],
    [{ bot: "deleted-bot" }, BOT.slug],
  ])("selects the Bot of the filter %j, or the Chief of Staff", async (search, bot) => {
    const createTask = await create(search);
    click("Create task");
    await waitFor(() => expect(createTask).toHaveBeenCalledWith({ bot, title: "Write the plan", status: "todo" }));
  });

  it("shows Creating and preserves the title and Bot after a refusal", async () => {
    const createTask = await create({});
    let fail!: (error: Error) => void;
    createTask.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    fireEvent.click(screen.getByRole("combobox", { name: "Bot" }));
    const option = await screen.findByRole("option", { name: "Code Bot" });
    fireEvent.pointerDown(option);
    fireEvent.click(option);
    click("Create task");
    const dialog = within(screen.getByRole("dialog", { name: "New task" }));
    expect(await dialog.findByRole("button", { name: "Creating…" })).toBeTruthy();
    await act(async () => fail(new ApiError(400, "bad_request", "Check the title")));
    expect(await dialog.findByRole("alert")).toBeTruthy();
    expect(dialog.getByDisplayValue("Write the plan")).toBeTruthy();
    expect(dialog.getByRole("combobox", { name: "Bot" }).textContent).toBe("Code Bot");
  });

  it("creates the Task with the selected status", async () => {
    const createTask = await create({});
    fireEvent.click(screen.getByRole("combobox", { name: "Status" }));
    const blocked = await screen.findByRole("option", { name: "Blocked" });
    fireEvent.pointerDown(blocked);
    fireEvent.click(blocked);
    click("Create task");
    await waitFor(() => expect(createTask).toHaveBeenCalledWith(expect.objectContaining({ status: "blocked" })));
  });
});

it("refreshes idle Tasks once a minute, active Tasks in ten seconds and old visible Tasks once", async () => {
  const listTasks = vi.fn().mockResolvedValueOnce([PLAN]).mockResolvedValueOnce([SHIP]).mockResolvedValue([PLAN]);
  show([], {}, { listTasks });
  await page().findByText("Plan the launch");
  await act(() => vi.advanceTimersByTimeAsync(59_000));
  expect(listTasks).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(await page().findByText("Ship the page")).toBeTruthy();
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(await page().findByText("Plan the launch")).toBeTruthy();
  expect(listTasks).toHaveBeenCalledTimes(3);
  act(() => focusManager.setFocused(false));
  await act(() => vi.advanceTimersByTimeAsync(120_000));
  expect(listTasks).toHaveBeenCalledTimes(3);
  act(() => focusManager.setFocused(true));
  await waitFor(() => expect(listTasks).toHaveBeenCalledTimes(4));
});

it("uses one list request for the board and its open Task", async () => {
  const listTasks = vi.fn(async () => [SHIP]);
  const getTask = vi.fn(gone);
  show([SHIP], { task: SHIP.id }, { listTasks, getTask });
  await page().findByText("Ship the page");
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(listTasks).toHaveBeenCalledTimes(2);
  expect(getTask).not.toHaveBeenCalled();
});

it("keeps saved Tasks readable through an offline check without a second warning", async () => {
  const listTasks = vi.fn(async () => [PLAN]);
  show([], {}, { listTasks });
  await page().findByText("Plan the launch");
  try {
    act(() => onlineManager.setOnline(false));
    await act(() => vi.advanceTimersByTimeAsync(120_100));
    expect(page().getByText("Plan the launch")).toBeTruthy();
    expect(page().queryByText("Could not load tasks")).toBeNull();
    expect(listTasks).toHaveBeenCalledOnce();
    await act(async () => onlineManager.setOnline(true));
    await waitFor(() => expect(listTasks).toHaveBeenCalledTimes(2));
  } finally {
    act(() => onlineManager.setOnline(true));
  }
});

it("shows the new Task in the list before the answer and removes it on refusal", async () => {
  let refuse!: (error: Error) => void;
  const createTask = vi.fn(() => new Promise<never>((_, reject) => (refuse = reject)));
  show([PLAN], {}, { createTask });
  const list = page();
  await list.findByText(PLAN.title);
  fireEvent.click(topBar().getByRole("button", { name: "New task" }));
  fireEvent.change(await screen.findByRole("textbox", { name: "Title" }), { target: { value: "Review launch copy" } });
  click("Create task");
  await list.findByText("Review launch copy");
  expect(createTask).toHaveBeenCalledOnce();
  await act(async () => refuse(new ApiError(409, "conflict", "Choose another title.")));
  await waitFor(() => expect(list.queryByText("Review launch copy")).toBeNull());
  expect(await screen.findAllByText("Choose another title.")).toHaveLength(1);
  expect(list.getByText(PLAN.title)).toBeTruthy();
});

it("shows a label on the list before the answer and restores the old label on refusal", async () => {
  let refuse!: (error: Error) => void;
  const updateTask = vi.fn(() => new Promise<never>((_, reject) => (refuse = reject)));
  show([PLAN], { task: PLAN.id }, { updateTask });
  fireEvent.change(await screen.findByRole("textbox", { name: "Labels" }), { target: { value: "urgent" } });
  click("Save");
  await page().findByText(/urgent/);
  expect(updateTask).toHaveBeenCalledOnce();
  await act(async () => refuse(new ApiError(409, "conflict", "Choose another label.")));
  await waitFor(() => expect(page().queryByText(/urgent/)).toBeNull());
  expect(await screen.findAllByText("Choose another label.")).toHaveLength(1);
  expect(page().getByText(/From you.*launch/)).toBeTruthy();
});
