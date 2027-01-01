// @vitest-environment jsdom
import {
  createApiClient,
  createQueryClient,
  useTasks,
  ApiClientProvider,
  PlatformProvider,
  createBrowserPlatform,
  type ApiClient,
} from "@duckbot/data";
import { localDayKey } from "@duckbot/domain";
import { focusManager, onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { deleteUserText } from "../../app/user-text";
import { NavigationProvider, parseSearch, type Navigation } from "../../navigation";
import { RegistryOutlet } from "../../routes";
import { BOT, USER, fakeClient, fakeStorage, stubDom } from "../settings/test-utils";

/**
 * The API requests of one message, one Approval, and one reply (#246), with the full page. The events and
 * their order are from a real server. Each event waits for the requests of the one before it, so the count
 * does not depend on the speed of the machine.
 */

const sidebarRender = vi.hoisted(() => vi.fn());
vi.mock("@duckbot/ui", async (original) => {
  const ui = await original<typeof import("@duckbot/ui")>();
  return {
    ...ui,
    AppSidebar(props: Parameters<typeof ui.AppSidebar>[0]) {
      sidebarRender();
      return <ui.AppSidebar {...props} />;
    },
  };
});

type Editor = {
  view: { dispatch(tr: unknown): void };
  state: { tr: { insertText(text: string): unknown } };
};

class FakeWebSocket {
  static all: FakeWebSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  constructor(readonly url: string) {
    FakeWebSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
}
const newest = () => FakeWebSocket.all.at(-1)!;
const settle = () => act(() => new Promise((done) => setTimeout(done, 30)));
const push = async (...chunks: object[]) => {
  await act(async () => {
    for (const chunk of chunks) newest().onmessage?.({ data: JSON.stringify(chunk) });
  });
  await settle();
};
const event = (name: string, value: object) => ({ type: "CUSTOM", name: `duckbot.${name}`, value });

vi.setConfig({ testTimeout: 20_000 });
beforeAll(() => {
  stubDom();
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  Range.prototype.getClientRects = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as never;
  document.elementFromPoint = () => null;
});
let storage: ReturnType<typeof fakeStorage>;
beforeEach(() => {
  storage = fakeStorage(new Map());
  FakeWebSocket.all = [];
  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});
afterEach(async () => {
  await settle();
  cleanup();
  deleteUserText(storage, USER.id);
  vi.unstubAllGlobals();
});

const START = Date.now() - 60_000;
const at = (s: number) => new Date(START + s * 1000).toISOString();
const text = (content: string) => ({ type: "text", content });
const message = (id: string, role: "user" | "assistant", parts: object[], runId: string, s: number) => ({
  id,
  role,
  parts,
  runId,
  delivery: "sent",
  createdAt: at(s),
});
const turn = (runId: string, status: string, s: number, more: object = {}) => ({
  runId,
  threadId: "main",
  origin: "user",
  status,
  step: null,
  steps: [],
  failedSteps: 0,
  assistantMessageId: null,
  parentRunId: null,
  startedAt: at(s),
  endedAt: status === "working" || status === "waiting" ? null : at(s + 1),
  ...more,
});
const summary = (more: object = {}) => ({
  kind: "bot",
  id: BOT.id,
  lastMessage: null as { text: string; at: string } | null,
  readAt: null as string | null,
  unread: 0,
  needsApproval: false,
  ...more,
});

const approval = (runId: string) => ({
  id: "apr_1",
  runId,
  toolName: "echo_send",
  actionClass: "send",
  summary: "Send a message to Dana",
  input: { to: "dana@example.com" },
  status: "pending",
  createdAt: at(2),
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
});

const ringDay = () => localDayKey(Date.now(), USER.timezone);

function TaskList() {
  const tasks = useTasks();
  return <output>{tasks.data?.map((task) => task.title).join(", ")}</output>;
}

async function openChat(kind: "mobile" | "web" | "desktop" = "web", showTasks = false) {
  const server = {
    tasks: [] as object[],
    messages: [] as object[],
    turns: [] as object[],
    approvals: [] as object[],
    needsYou: [] as object[],
    conversation: summary(),
    connected: true,
  };
  const calls: string[] = [];
  const visited: unknown[] = [];
  const http = createApiClient({
    baseUrl: "https://test",
    auth: { kind: "cookie" },
    fetch: async (input) =>
      Response.json(
        (input instanceof Request ? input.url : String(input)).includes("/messages") ? server.messages : server.turns,
        {
          headers: { "x-duckbot-position": "0" },
        },
      ),
  });
  const methods = fakeClient({
    me: async () => ({ user: USER, bots: [BOT] }),
    userActivity: async () => ({ ok: true }),
    listBots: async () => [BOT],
    listTasks: async () => server.tasks,
    listGroups: async () => [],
    listChannels: async () => [],
    listDelegations: async () => [],
    chatSocketUrl: () => "ws://test",
    listMessages: () => (server.messages.length ? server.messages : http.listMessages(BOT.id)),
    listTurns: () => (server.turns.length ? server.turns : http.listTurns(BOT.id)),
    listApprovals: async () => server.approvals,
    listCodingRuns: async () => ({ runs: [] }),
    getUsage: async () => ({
      bots: { days: [ringDay()], rows: [], runs: [] },
      codingAgents: { source: "desktop-statusline", status: "unavailable", snapshots: [], desktops: [] },
    }),
    listConversations: async () => [server.conversation],
    listDesk: async () => ({ needsYou: server.needsYou, doneWhileAway: [] }),
    suggestions: async () => [],
    readConversation: async (_kind: string, _id: string, upTo: string) => {
      server.conversation = { ...server.conversation, readAt: upTo, unread: 0 };
      // The event comes before the answer.
      newest().onmessage?.({
        data: JSON.stringify(
          event("conversation-updated", { kind: "bot", id: BOT.id, read: { readAt: upTo, unread: 0 } }),
        ),
      });
      return server.conversation;
    },
    resolveApproval: async (_bot: string, id: string) => {
      server.approvals = server.approvals.map((a) => ({ ...a, status: "approved", resolvedAt: at(5) }));
      // The event comes before the answer. A dead socket gets no event.
      if (server.connected) {
        const value = { approvalId: id, status: "approved", runId: null };
        newest().onmessage?.({ data: JSON.stringify(event("approval-updated", value)) });
      }
      return server.approvals[0];
    },
  } as never);
  const client = new Proxy(methods, {
    get(target, name: string) {
      const method = (target as unknown as Record<string, (...args: unknown[]) => unknown>)[name]!;
      if (name === "chatSocketUrl") return method;
      return (...args: unknown[]) => {
        calls.push(name);
        return method(...args);
      };
    },
  }) as ApiClient;
  const nav: Navigation = {
    pathname: "/chat/chief-of-staff",
    search: parseSearch(""),
    hash: "",
    navigate: (to) => void visited.push(to),
    back: () => {},
  };
  const qc = createQueryClient(kind === "mobile" ? "mobile" : undefined);
  qc.setDefaultOptions({ queries: { ...qc.getDefaultOptions().queries, retry: false } });
  const page = (focused: boolean) => (
    <QueryClientProvider client={qc}>
      <ApiClientProvider client={client}>
        <PlatformProvider platform={{ ...createBrowserPlatform(), kind }}>
          <NavigationProvider value={{ ...nav, focused }}>
            <FeaturesRoot config={{ storage }}>
              <RegistryOutlet />
              {showTasks ? <TaskList /> : null}
            </FeaturesRoot>
          </NavigationProvider>
        </PlatformProvider>
      </ApiClientProvider>
    </QueryClientProvider>
  );
  const view = render(page(true));
  const editor = () => view.container.querySelector<HTMLElement & { editor?: Editor }>(".tiptap")!;
  await waitFor(() => expect(editor()?.editor).toBeTruthy());
  await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(0));
  await act(async () => {
    newest().readyState = 1;
    newest().onopen?.();
  });
  await settle();
  calls.length = 0;
  return {
    server,
    visited,
    focusRoute: (focused: boolean) => view.rerender(page(focused)),
    /** The requests since the last call, by name. */
    counted: () => {
      const count: Record<string, number> = {};
      for (const name of calls.splice(0)) count[name] = (count[name] ?? 0) + 1;
      return count;
    },
    send: async (content: string) => {
      act(() => {
        const e = editor().editor!;
        e.view.dispatch(e.state.tr.insertText(content));
      });
      await act(async () => void fireEvent.keyDown(editor(), { key: "Enter" }));
      await waitFor(() => expect(newest().sent.length).toBeGreaterThan(0));
      return (JSON.parse(newest().sent.at(-1)!) as { runId: string }).runId;
    },
  };
}
type Chat = Awaited<ReturnType<typeof openChat>>;
const conversation = event("conversation-updated", { kind: "bot", id: BOT.id });
/** The row of the chat in the Sidebar. */
const sidebar = () => screen.getByRole("region", { name: "Pinned" }).textContent ?? "";
const deskButton = (name: string) => screen.queryByRole("button", { name });

/** The server saves the User message and starts the Turn. */
async function startTurn({ server, send }: Chat, content: string) {
  const run = await send(content);
  server.messages = [message(`usr_${run}`, "user", [text(content)], run, 1)];
  await push(event("thread-updated", { threadId: "main", messageId: `usr_${run}` }));
  server.turns = [turn(run, "working", 1)];
  await push(event("turn-status", turn(run, "working", 1)));
  server.conversation = summary({ ...server.conversation, lastMessage: { text: `You: ${content}`, at: at(1) } });
  await push(conversation);
  expect(sidebar()).toContain(`You: ${content}`);
  return run;
}

/** The server saves the reply and ends the Turn. */
async function endTurn({ server }: Chat, run: string, reply: string, s: number, more: object = {}) {
  await push({ type: "RUN_STARTED", runId: run, threadId: "main" });
  await push(
    { type: "TEXT_MESSAGE_START", messageId: `a_${run}`, role: "assistant" },
    { type: "TEXT_MESSAGE_CONTENT", messageId: `a_${run}`, delta: reply },
  );
  server.messages = [...server.messages, message(`a_${run}`, "assistant", [text(reply)], run, s)];
  await push(event("thread-updated", { threadId: "main", messageId: `a_${run}` }));
  const done = turn(run, "done", s, more);
  server.turns = [...server.turns.filter((t) => (t as { runId: string }).runId !== run), done];
  await push(event("turn-status", done));
  server.conversation = {
    ...server.conversation,
    lastMessage: {
      text: reply,
      at: at(s),
    },
    unread: 1,
  };
  await push(conversation);
  await settle();
}

it("changes the remaining allowance from a Run and a Run Limit event without a Usage request", async () => {
  const chat = await openChat();
  const arc = () =>
    document.querySelector('[data-slot="usage-ring-fill"]')?.getAttribute("stroke-dasharray")?.split(" ")[0];
  expect(Number(arc())).toBeCloseTo(56.55, 2);
  for (const [runsPerDay, left] of [
    [2, 28.27],
    [4, 42.41],
  ] as const) {
    await push(event("ring-updated", { botId: BOT.id, day: ringDay(), runs: 1, runsPerDay }));
    await waitFor(() => expect(Number(arc())).toBeCloseTo(left, 2));
  }
  expect(chat.counted()).toEqual({});
});

it("one message and its reply", async () => {
  const chat = await openChat();
  const run = await startTurn(chat, "Hello");
  await endTurn(chat, run, "Good morning", 3);
  expect(sidebar()).toContain("Good morning");
  expect(chat.counted()).toEqual({
    // The User message and the reply.
    listMessages: 2,
    listTurns: 1,
    listBots: 1,
    listConversations: 2,
    readConversation: 1,
  });
});

it("one message, its Approval, and the reply", async () => {
  const chat = await openChat();
  const { server } = chat;
  const run = await startTurn(chat, "Send the note");

  const call = { type: "tool-call", id: "call_1", name: "echo_send", arguments: "{}", state: "complete" };
  server.messages = [...server.messages, message(`a_${run}`, "assistant", [call], run, 2)];
  await push(event("thread-updated", { threadId: "main", messageId: `a_${run}` }));
  server.messages = [
    server.messages[0]!,
    message(`a_${run}`, "assistant", [call, { type: "approval", approvalId: "apr_1" }], run, 2),
  ];
  await push(event("thread-updated", { threadId: "main", messageId: `a_${run}` }));
  server.turns = [turn(run, "waiting", 1)];
  await push(event("turn-status", turn(run, "waiting", 1)));
  sidebarRender.mockClear();
  server.approvals = [approval(run)];
  await push(event("approval-updated", { approvalId: "apr_1", status: "pending", runId: run }));
  // The card changes first. Only the next event changes the Sidebar.
  expect(screen.getAllByRole("button", { name: "Approve" }).length).toBeGreaterThan(0);
  expect(sidebarRender).not.toHaveBeenCalled();
  server.conversation = summary({
    ...server.conversation,
    lastMessage: { text: "Asked for your Approval", at: at(2) },
    unread: 1,
    needsApproval: true,
  });
  await push(conversation);
  expect(sidebar()).toContain("Needs your Approval");
  expect(sidebarRender).toHaveBeenCalled();
  server.needsYou = [{ id: "desk_1" }];
  await push(event("desk-updated", { deskItemId: "desk_1" }));
  expect(deskButton("Desk, 1 item needs you")).toBeTruthy();

  sidebarRender.mockClear();
  await act(async () => void fireEvent.click(screen.getAllByRole("button", { name: "Approve" })[0]!));
  await settle();
  await waitFor(() => expect(screen.queryByRole("button", { name: "Approve" })).toBeNull());
  expect(sidebarRender).not.toHaveBeenCalled();
  server.conversation = { ...server.conversation, needsApproval: false };
  await push(conversation);
  expect(sidebar()).not.toContain("Needs your Approval");
  server.turns = [turn(run, "done", 1)];
  await push(event("turn-status", turn(run, "done", 1)));
  const next = { parentRunId: run };
  server.turns = [...server.turns, turn("run_next", "working", 5, next)];
  await push(event("turn-status", turn("run_next", "working", 5, next)));
  server.needsYou = [];
  await push(event("desk-updated", { deskItemId: "desk_1" }));
  expect(deskButton("Desk")).toBeTruthy();
  await endTurn(chat, "run_next", "I sent it", 6, next);
  expect(sidebar()).toContain("I sent it");

  expect(chat.counted()).toEqual({
    // The User message, the reply without and with its Approval, and the last reply.
    listMessages: 4,
    // The Turn waits, the Turn ends, and the Turn after the Approval ends.
    listTurns: 3,
    // Each end of a Turn.
    listBots: 2,
    // The User message, the open Approval, the answer, and the last reply.
    listConversations: 4,
    // The open Approval and the answer.
    listApprovals: 2,
    listDesk: 2,
    resolveApproval: 1,
    // The message with the Approval, and the last reply.
    readConversation: 2,
  });
});

it("without a connection, the answer and the reconnect load the lists, because no event comes", async () => {
  const chat = await openChat();
  const { server } = chat;
  server.messages = [message("usr_r1", "user", [text("Send the note")], "r1", 1)];
  server.turns = [turn("r1", "waiting", 1)];
  server.approvals = [approval("r1")];
  server.needsYou = [{ id: "desk_1" }];
  for (const [name, value] of [
    ["thread-updated", { threadId: "main", messageId: "usr_r1" }],
    ["turn-status", turn("r1", "waiting", 1)],
    ["approval-updated", { approvalId: "apr_1", status: "pending", runId: "r1" }],
    ["desk-updated", { deskItemId: "desk_1" }],
  ] as const)
    await push(event(name, value));
  expect(deskButton("Desk, 1 item needs you")).toBeTruthy();

  // The connection is lost, but the socket does not know it yet.
  server.connected = false;
  server.needsYou = [];
  chat.counted();
  await act(async () => void fireEvent.click(screen.getAllByRole("button", { name: "Approve" })[0]!));
  await settle();
  expect(chat.counted()).toMatchObject({ listApprovals: 1, listConversations: 1, listDesk: 1 });
  expect(deskButton("Desk")).toBeTruthy();

  // Another Surface has a new Approval while the socket is down.
  await act(async () => {
    newest().readyState = 3;
    newest().onclose?.();
  });
  server.needsYou = [{ id: "desk_2" }];
  await waitFor(() => expect(FakeWebSocket.all).toHaveLength(2), { timeout: 5_000 });
  await act(async () => {
    newest().readyState = 1;
    newest().onopen?.();
  });
  await waitFor(() => expect(deskButton("Desk, 1 item needs you")).toBeTruthy());
});

it("opens the Desk item from the Toast in the app, and answers nothing", async () => {
  const chat = await openChat();
  const value = { kind: "approval-needed", title: BOT.name, body: "Needs your approval.", botId: BOT.id };
  await push(event("notification", { ...value, deskItemId: "desk_1" }));
  fireEvent.click(await screen.findByRole("button", { name: "Open" }));
  expect(chat.visited).toEqual(["/desk?item=desk_1"]);
  expect(chat.counted()).not.toHaveProperty("resolveApproval");
});

it.each(["mobile", "web", "desktop"] as const)(
  "keeps only web and Desktop chats open when hidden on %s",
  async (kind) => {
    const chat = await openChat(kind);
    const runId = await chat.send("Check the calendar");
    await push({ type: "RUN_STARTED", runId, threadId: "main" });
    const first = newest();
    const sent = [...first.sent];
    try {
      await act(async () => focusManager.setFocused(false));
      expect(first.readyState).toBe(kind === "mobile" ? 3 : 1);
      expect(first.sent).toEqual(sent);
      await act(async () => focusManager.setFocused(true));
      expect(FakeWebSocket.all).toHaveLength(kind === "mobile" ? 2 : 1);
    } finally {
      await act(async () => focusManager.setFocused(undefined));
    }
  },
);

it("resumes a mobile reply from the last visible chunk and shows the saved reply once", async () => {
  const chat = await openChat("mobile");
  const runId = await startTurn(chat, "Hello");
  const messageId = `a_${runId}`;
  const content = (delta: string) => ({ type: "TEXT_MESSAGE_CONTENT", messageId, delta });
  const replay = (seq: number, delta: string) => event("run-chunk", { runId, seq, chunk: content(delta) });
  await push(
    { type: "RUN_STARTED", runId, threadId: "main" },
    { type: "TEXT_MESSAGE_START", messageId, role: "assistant" },
    content("Good"),
  );
  await screen.findByText("Good");
  try {
    await act(async () => focusManager.setFocused(false));
    await act(async () => focusManager.setFocused(true));
    await act(async () => {
      newest().readyState = 1;
      newest().onopen?.();
    });
    await push(event("hello", { activeTurns: [turn(runId, "working", 1)] }));
    expect(JSON.parse(newest().sent.at(-1)!)).toEqual({ type: "duckbot.sync", runId, afterSeq: 3 });
    await push(replay(3, "Good"), replay(4, " morning"), replay(4, " morning"), replay(5, " again"));
    const reply = "Good morning again";
    await screen.findByText(reply);
    chat.server.messages.push(message(messageId, "assistant", [text(reply)], runId, 2));
    chat.server.turns = [turn(runId, "done", 2)];
    await push(event("thread-updated", { threadId: "main", messageId }), event("turn-status", turn(runId, "done", 2)));
    expect(screen.getAllByText(reply)).toHaveLength(1);
  } finally {
    await act(async () => focusManager.setFocused(undefined));
  }
});

it("keeps one pending mobile send until the server confirms it in the background", async () => {
  const chat = await openChat("mobile");
  const runId = await chat.send("Check the calendar");
  const first = newest();
  try {
    await act(async () => focusManager.setFocused(false));
    expect(first.readyState).toBe(1);
    expect(first.sent).toHaveLength(1);
    await push(event("thread-updated", { threadId: "main", messageId: `usr_${runId}` }));
    expect(first.readyState).toBe(3);
    await act(async () => focusManager.setFocused(true));
    await act(async () => {
      newest().readyState = 1;
      newest().onopen?.();
    });
    expect(newest().sent).toEqual([]);
  } finally {
    await act(async () => focusManager.setFocused(undefined));
  }
});

it("does not reconnect a mobile chat below the active route on return", async () => {
  const chat = await openChat("mobile");
  chat.focusRoute(false);
  expect(newest().readyState).toBe(3);
  try {
    await act(async () => focusManager.setFocused(false));
    await act(async () => focusManager.setFocused(true));
    expect(FakeWebSocket.all).toHaveLength(1);
    chat.focusRoute(true);
    await waitFor(() => expect(FakeWebSocket.all).toHaveLength(2));
  } finally {
    await act(async () => focusManager.setFocused(undefined));
  }
});

it.each(["web", "desktop", "mobile"] as const)(
  "keeps a Turn from another device with at most one read on %s",
  async (kind) => {
    const { server, counted } = await openChat(kind);
    const user = { ...message("usr_r", "user", [text("Question from another device")], "r", 1), threadId: "main" };
    const answer = { ...message("a_r", "assistant", [text("Saved reply")], "r", 2), threadId: "main" };
    const done = turn("r", "done", 1, { assistantMessageId: "a_r" });
    await push(
      event("thread-updated", {
        threadId: "main",
        messageId: user.id,
        change: { previous: 0, position: 1, message: user },
      }),
    );
    const finish = event("turn-status", { ...done, change: { previous: 1, position: 3, message: answer, turn: done } });
    await push(finish);
    server.conversation = summary({ lastMessage: { text: "Saved reply", at: at(2) }, unread: 1 });
    await push(event("conversation-updated", { kind: "bot", id: BOT.id, summary: server.conversation }));
    await push(finish, event("hello", { position: 3, activeTurns: [] }));
    expect(counted()).toEqual({ readConversation: 1 });
    expect(sidebar()).toContain("Saved reply");
    expect(screen.getAllByText("Question from another device")).toHaveLength(1);
  },
);

it("waits for a visible chat before it marks a saved answer as read", async () => {
  const { server, counted } = await openChat();
  const answer = { ...message("a_r", "assistant", [text("While hidden")], "r", 2), threadId: "main" };
  const done = turn("r", "done", 1, { assistantMessageId: "a_r" });
  try {
    await act(async () => focusManager.setFocused(false));
    await push(event("turn-status", { ...done, change: { previous: 0, position: 2, message: answer, turn: done } }));
    server.conversation = summary({ lastMessage: { text: "While hidden", at: at(2) }, unread: 1 });
    await push(event("conversation-updated", { kind: "bot", id: BOT.id, summary: server.conversation }));
    expect(counted()).toEqual({});
    await act(async () => focusManager.setFocused(true));
    await settle();
    expect(counted()).toEqual({ me: 1, readConversation: 1 });
  } finally {
    await act(async () => focusManager.setFocused(undefined));
  }
});

it("refreshes the saved Task list only after a successful Task change", async () => {
  const { server, counted } = await openChat("web", true);
  server.tasks = [{ id: "task_1", title: "Review the report" }];
  for (const [previous, status] of ["error", "done"].entries()) {
    const runId = "run_" + previous;
    const step = {
      id: "step_1",
      runId,
      kind: "tool",
      toolName: "create_task",
      label: "Create a Task",
      status,
      startedAt: at(1),
    };
    const done = turn(runId, "done", 1, { steps: [step] });
    await push(event("turn-status", { ...done, change: { previous, position: previous + 1, turn: done } }));
    expect(counted().listTasks ?? 0).toBe(status === "done" ? 1 : 0);
    expect(!!screen.queryByText("Review the report")).toBe(status === "done");
  }
});

it("opens a mobile chat once after network recovery and reads one missed message once", async () => {
  const chat = await openChat("mobile");
  const reply = "Recovered answer";
  try {
    await act(async () => onlineManager.setOnline(false));
    expect(newest().readyState).toBe(3);
    chat.server.messages.push(message("a_missed", "assistant", [text(reply)], "run_missed", 1));
    await act(async () => focusManager.setFocused(false));
    await act(async () => focusManager.setFocused(true));
    expect(FakeWebSocket.all).toHaveLength(1);
    expect(chat.counted()).toEqual({});
    await act(async () => onlineManager.setOnline(true));
    expect(FakeWebSocket.all).toHaveLength(2);
    await act(async () => {
      newest().readyState = 1;
      newest().onopen?.();
    });
    await push(event("hello", { activeTurns: [], position: 1 }));
    await screen.findByText(reply);
    expect(screen.getAllByText(reply)).toHaveLength(1);
    expect(chat.counted().listMessages).toBe(1);
  } finally {
    await act(async () => onlineManager.setOnline(true));
    await act(async () => focusManager.setFocused(undefined));
  }
});
