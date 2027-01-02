// @vitest-environment jsdom
import { ApiClientProvider, createApiClient, ApiError, PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import { toast } from "@duckbot/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { deleteUserText } from "../../app/user-text";
import { NavigationProvider, parseSearch, type Navigation } from "../../navigation";
import { RegistryOutlet } from "../../routes";
import { BOT, NOW, USER, fakeClient, fakeStorage, stubDom } from "../settings/test-utils";

/** Each state of a direct chat (#53): the draft, the messages, and the reply stay, and there is one next step. */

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
const openSocket = () =>
  act(async () => {
    newest().readyState = 1;
    newest().onopen?.();
  });
const push = (...chunks: object[]) =>
  act(async () => {
    for (const chunk of chunks) newest().onmessage?.({ data: JSON.stringify(chunk) });
  });
const event = (name: string, value: object) => ({ type: "CUSTOM", name: `duckbot.${name}`, value });

vi.setConfig({ testTimeout: 20_000 });
beforeAll(() => {
  stubDom();
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  Range.prototype.getClientRects = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as never;
  document.elementFromPoint = () => null;
});
let values: Map<string, string>;
let storage: ReturnType<typeof fakeStorage>;
beforeEach(() => {
  values = new Map();
  storage = fakeStorage(values);
  FakeWebSocket.all = [];
  vi.stubGlobal("WebSocket", FakeWebSocket);
});
afterEach(async () => {
  act(() => void toast.dismiss());
  await act(() => new Promise((done) => setTimeout(done, 300)));
  cleanup();
  deleteUserText(storage, USER.id);
  vi.unstubAllGlobals();
});

const message = (id: string, role: "user" | "assistant", content: string, runId: string | null = null) => ({
  id,
  role,
  parts: [{ type: "text", content }],
  runId,
  delivery: "sent",
  createdAt: NOW,
});
const turn = (runId: string, status: string, more: object = {}) => ({
  runId,
  threadId: "main",
  origin: "user",
  status,
  step: null,
  steps: [],
  failedSteps: 0,
  assistantMessageId: null,
  parentRunId: null,
  startedAt: NOW,
  endedAt: status === "working" || status === "waiting" ? null : NOW,
  ...more,
});
const ASK = message("m1", "user", "Read my inbox.", "r1");

/** The answers of the server. A test changes them and then refreshes. */
interface Server {
  messages: object[] | Error;
  turns: object[];
  approvals: object[];
  vendors: object[];
  connections: object[];
  mcp: object[];
  slots: object;
  brain: object;
}

async function openChat(over: Partial<Server> = {}, connect = true, http?: ReturnType<typeof createApiClient>) {
  const server: Server = {
    messages: [ASK],
    turns: [],
    approvals: [],
    vendors: [],
    connections: [],
    mcp: [],
    slots: {},
    brain: {},
    ...over,
  };
  const stopRun = vi.fn(async () => ({ ok: true }));
  const resolveApproval = vi.fn(async () => ({ ok: true }));
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [BOT] }),
    listBots: async () => [BOT],
    chatSocketUrl: () => "ws://test",
    listMessages:
      http?.listMessages ??
      (async () => {
        if (server.messages instanceof Error) throw server.messages;
        return server.messages;
      }),
    listTurns: http?.listTurns ?? (async () => server.turns),
    listApprovals: async () => server.approvals,
    listCodingRuns: async () => [],
    listVendors: async () => server.vendors,
    listApps: async () => ({ configured: true, catalog: [], connections: server.connections }),
    listMcpServers: async () => server.mcp,
    getModelSlots: async () => ({ main: null, background: null, backup: null, ...server.slots }),
    getBotSettings: async () => ({ brain: server.brain, paused: false }),
    stopRun,
    resolveApproval,
  } as never);
  const navigate = vi.fn();
  const nav: Navigation = {
    pathname: "/chat/chief-of-staff",
    search: parseSearch(""),
    hash: "",
    navigate,
    back: () => {},
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <ApiClientProvider client={client}>
        <PlatformProvider platform={createBrowserPlatform()}>
          <NavigationProvider value={nav}>
            <FeaturesRoot config={{ storage }}>
              <RegistryOutlet />
            </FeaturesRoot>
          </NavigationProvider>
        </PlatformProvider>
      </ApiClientProvider>
    </QueryClientProvider>,
  );
  const editor = () => view.container.querySelector<HTMLElement & { editor?: Editor }>(".tiptap")!;
  await waitFor(() => expect(editor()?.editor).toBeTruthy());
  if (connect) {
    await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(0));
    await openSocket();
    if (!(server.messages instanceof Error)) await screen.findByText("Read my inbox.");
  }
  return {
    view,
    server,
    stopRun,
    resolveApproval,
    navigate,
    refresh: () => act(() => qc.invalidateQueries()),
    draft: () => editor().textContent,
    type: (text: string) =>
      act(() => {
        const e = editor().editor!;
        e.view.dispatch(e.state.tr.insertText(text));
      }),
    enter: () => act(async () => void fireEvent.keyDown(editor(), { key: "Enter" })),
  };
}
it("offers a Live Call only in an empty Composer and never restarts it when the Model returns", async () => {
  const slots = { advanced: { realtime: { model: { vendor: "openai", model: "gpt-realtime" } } } };
  const chat = await openChat({ slots });
  const wave = () => screen.queryByRole("button", { name: "Start a Live Call" });
  fireEvent.click(await screen.findByRole("button", { name: "Start a Live Call" }));
  await screen.findByText("Not now");
  chat.server.slots = {};
  await chat.refresh();
  await waitFor(() => expect(screen.queryByText("Not now")).toBeNull());
  expect(wave()).toBeNull();
  chat.server.slots = slots;
  await chat.refresh();
  await waitFor(() => expect(wave()).toBeTruthy());
  chat.type("A draft");
  await waitFor(() => expect(wave()).toBeNull());
});
it("reads messages while turns load and retries only the failed turns", async () => {
  const calls: string[] = [];
  let fail!: () => void;
  const delayed = new Promise<Response>((resolve) => {
    fail = () => resolve(new Response(null, { status: 503 }));
  });
  const api = createApiClient({
    baseUrl: "https://test",
    auth: { kind: "cookie" },
    fetch: async (input) => {
      const messages = (input instanceof Request ? input.url : input.toString()).includes("/messages");
      calls.push(messages ? "messages" : "turns");
      if (messages) return Response.json([{ ...ASK, threadId: "main" }]);
      return calls.filter((c) => c === "turns").length === 1 ? delayed : Response.json([turn("r1", "working")]);
    },
  });
  const chat = await openChat({}, true, api);
  chat.type("Another question");
  await chat.enter();
  expect(chat.draft()).toBe("Another question");
  expect(sentRuns()).toHaveLength(0);
  fail();
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(screen.getByText("Read my inbox.")).toBeTruthy();
  fireEvent.click(retry);
  await screen.findByRole("button", { name: /^Stop/ });
  expect(calls.sort()).toEqual(["messages", "turns", "turns"]);
});

it.each([
  { position: 1, header: true },
  { position: 2, header: true },
  { position: undefined, header: true },
  { position: 1, header: false },
])("checks the Bot position $position against both HTTP answers (header $header)", async ({ position, header }) => {
  let revision = 1;
  const calls: string[] = [];
  const api = createApiClient({
    baseUrl: "https://test",
    auth: { kind: "cookie" },
    fetch: async (input) => {
      const messages = (input instanceof Request ? input.url : input.toString()).includes("/messages");
      calls.push(messages ? "messages" : "turns");
      const rows = [
        revision === 1
          ? { ...ASK, threadId: "main" }
          : {
              ...message("m1", "user", "Read the mail.", "r1"),
              threadId: "main",
              reactions: [{ author: "bot", emoji: "👍" }],
            },
        ...(revision === 2 ? [{ ...message("m2", "assistant", "Found it.", "r1"), threadId: "main" }] : []),
      ];
      return Response.json(messages ? rows : [turn("r1", revision === 1 ? "working" : "done")], {
        headers: header ? { "x-duckbot-position": String(revision) } : {},
      });
    },
  });
  await openChat({}, false, api);
  await screen.findByText("Read my inbox.");
  await screen.findByRole("button", { name: /^Stop/ });
  revision = header ? (position ?? 2) : 2;
  await openSocket();
  await push(event("hello", { activeTurns: [], position }));
  if (revision === 2) {
    expect(await screen.findAllByText("Found it.")).toHaveLength(1);
    expect(screen.getByText("Read the mail.")).toBeTruthy();
    expect(screen.queryByText("Read my inbox.")).toBeNull();
    expect(screen.getByLabelText(/reacted 👍/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull());
  }
  expect(calls.filter((c) => c === "messages")).toHaveLength(revision);
  expect(calls.filter((c) => c === "turns")).toHaveLength(revision);
});

const sentRuns = () =>
  FakeWebSocket.all.flatMap((ws) =>
    ws.sent
      .map((raw) => JSON.parse(raw) as { runId: string; messages?: { content: string }[] })
      .filter((f) => f.messages)
      .map((f) => ({ runId: f.runId, text: f.messages![0]!.content })),
  );
const stream = (runId: string, text: string) => [
  event("turn-status", turn(runId, "working")),
  { type: "RUN_STARTED", runId, threadId: "main" },
  { type: "TEXT_MESSAGE_START", messageId: `a_${runId}`, role: "assistant" },
  { type: "TEXT_MESSAGE_CONTENT", messageId: `a_${runId}`, delta: text },
];
/** The card with this title, and the names of its buttons. */
async function card(title: string) {
  const found = (await screen.findByText(title)).closest<HTMLElement>('[data-slot="thread-card"]')!;
  return within(found)
    .queryAllByRole("button")
    .map((b) => b.textContent);
}

describe("streaming and Stop", () => {
  it("keeps the draft and the part of the reply", async () => {
    const c = await openChat({ turns: [turn("r1", "working")] });
    await push(...stream("r1", "You have two new"));
    await screen.findByText("You have two new");
    c.type("And my calendar?");
    expect(c.draft()).toBe("And my calendar?");

    fireEvent.click(screen.getByRole("button", { name: /^Stop/ }));
    await waitFor(() => expect(c.stopRun).toHaveBeenCalledOnce());
    // The server ends the Turn. Its saved reply is not in the list yet.
    c.server.turns = [turn("r1", "stopped")];
    await push(event("turn-status", turn("r1", "stopped")));
    expect(screen.getByText("You have two new")).toBeTruthy();
    expect(c.draft()).toBe("And my calendar?");

    c.server.messages = [ASK, message("a_r1", "assistant", "You have two new", "r1")];
    await c.refresh();
    expect(screen.getAllByText("You have two new")).toHaveLength(1);
    expect(c.draft()).toBe("And my calendar?");
    expect(screen.queryByText("Couldn't finish")).toBeNull();
  });
});

const APPROVAL = {
  id: "apr_1",
  runId: "r1",
  toolName: "send_email",
  actionClass: "send",
  summary: "Send an email to Sam",
  input: { to: "sam@example.com" },
  status: "pending",
  createdAt: NOW,
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
};

describe("Approvals", () => {
  it("a refusal keeps the draft, and the card tells that nothing was sent", async () => {
    const c = await openChat({ turns: [turn("r1", "waiting")], approvals: [APPROVAL] });
    c.type("Use my work address");
    fireEvent.click((await screen.findAllByRole("button", { name: "Deny" }))[0]!);
    await waitFor(() => expect(c.resolveApproval).toHaveBeenCalledOnce());
    c.server.approvals = [{ ...APPROVAL, status: "denied" }];
    c.server.turns = [turn("r1", "done")];
    await push(event("approval-updated", { approvalId: "apr_1", status: "denied" }));
    expect(await screen.findByText("You denied · Nothing was sent")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(c.draft()).toBe("Use my work address");
  });

  it("an expired Approval has no buttons, and the draft stays", async () => {
    const c = await openChat({ turns: [turn("r1", "waiting")], approvals: [APPROVAL] });
    c.type("Still there?");
    await screen.findAllByRole("button", { name: "Deny" });
    const editor = c.view.container.querySelector<HTMLElement>(".tiptap")!;
    editor.focus();
    expect(document.activeElement).toBe(editor);
    c.server.approvals = [{ ...APPROVAL, status: "expired" }];
    c.server.turns = [turn("r1", "stopped")];
    await push(event("approval-updated", { approvalId: "apr_1", status: "expired" }));
    expect(await screen.findByText("No answer in 24 hours, so nothing was sent.")).toBeTruthy();
    for (const name of ["Approve", "Deny"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(c.draft()).toBe("Still there?");
    expect(document.activeElement).toBe(editor);
    expect(c.resolveApproval).not.toHaveBeenCalled();
  });
});

describe("a lost connection", () => {
  it("keeps the draft, sends a message one time, and drops work that ended meanwhile", async () => {
    const c = await openChat({ turns: [turn("r1", "working")] });
    await push(...stream("r1", "Working on it"));
    newest().readyState = 3;
    await act(async () => newest().onclose?.());
    c.type("Send this once");
    await c.enter();
    expect(await screen.findByText("Send this once")).toBeTruthy();
    expect(sentRuns()).toEqual([]);
    c.type("The next draft");
    await waitFor(() => expect(FakeWebSocket.all).toHaveLength(2));

    c.server.messages = [ASK, message("a_r1", "assistant", "All done", "r1")];
    c.server.turns = [turn("r1", "done")];
    await openSocket();
    await push(event("hello", { activeTurns: [] }));
    const [sent] = sentRuns();
    expect(sentRuns()).toEqual([{ runId: sent!.runId, text: "Send this once" }]);
    expect(await screen.findByText("All done")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull();

    c.server.messages = [...(c.server.messages as object[]), message(`usr_${sent!.runId}`, "user", "Send this once")];
    await push(event("thread-updated", { threadId: "main", messageId: `usr_${sent!.runId}` }));
    await c.refresh();
    expect(screen.getAllByText("Send this once")).toHaveLength(1);
    expect(c.draft()).toBe("The next draft");
    expect([...values.keys()].filter((k) => k.includes("outbox"))).toEqual([]);
  });

  it("sends a message after the User left the chat", async () => {
    const c = await openChat();
    newest().readyState = 3;
    await act(async () => newest().onclose?.());
    c.type("Do not lose me");
    await c.enter();
    c.view.unmount();
    await waitFor(() => expect(FakeWebSocket.all).toHaveLength(2));
    await openSocket();
    expect(sentRuns().map((f) => f.text)).toEqual(["Do not lose me"]);
    await push(event("thread-updated", { threadId: "main", messageId: `usr_${sentRuns()[0]!.runId}` }));
    expect(newest().readyState).toBe(3);
  });

  it("shows a message from before the app closed, and sends it again with the same key", async () => {
    values.set(
      `duckbot.draft.user.${USER.id}.bot.chief-of-staff.outbox`,
      JSON.stringify([{ key: "run_old", markdown: "Unsent", text: "Unsent", createdAt: Date.now() }]),
    );
    await openChat();
    expect(await card("Unsent")).toEqual(["Retry", "Discard"]);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(sentRuns()).toEqual([{ runId: "run_old", text: "Unsent" }]));
  });

  it("keeps a message that is too long, and does not send it", async () => {
    const c = await openChat();
    c.type("x".repeat(32_001));
    await c.enter();
    expect(await screen.findByText("This message is too long.")).toBeTruthy();
    expect(sentRuns()).toEqual([]);
  });

  it("does not show a message as unsent when the server has it", async () => {
    values.set(
      `duckbot.draft.user.${USER.id}.bot.chief-of-staff.outbox`,
      JSON.stringify([{ key: "run_old", markdown: "Hi", text: "Hi", createdAt: Date.now() }]),
    );
    await openChat({ messages: [ASK, message("usr_run_old", "user", "Hi")] });
    await waitFor(() => expect(screen.queryByText("Could not send your message")).toBeNull());
    expect(screen.getAllByText("Hi")).toHaveLength(1);
  });
});

describe("history that does not load", () => {
  it("shows an error with Try again, and never an empty chat", async () => {
    const c = await openChat({ messages: new ApiError(500, "internal", "Oops") });
    expect(await card("Couldn't load this chat")).toEqual(["Try again"]);
    c.server.messages = [ASK];
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Read my inbox.")).toBeTruthy();
    expect(screen.queryByText("Couldn't load this chat")).toBeNull();
  });

  it("keeps the messages on the screen when a later load fails", async () => {
    const c = await openChat();
    c.type("My draft");
    c.server.messages = new ApiError(500, "internal", "Oops");
    await c.refresh();
    expect(await card("Couldn't load new messages")).toEqual(["Try again"]);
    expect(screen.getByText("Read my inbox.")).toBeTruthy();
    expect(c.draft()).toBe("My draft");
  });
});

describe("an error in the thread", () => {
  const failed = (problem: object | null) => ({ turns: [turn("r1", "failed", { problem })] });
  const openai = { vendor: "openai", label: "OpenAI", models: [], hasKey: true, usedBySlots: [], createdAt: NOW };

  it("opens the provider with the wrong key, and offers Try again after the repair", async () => {
    const c = await openChat({
      ...failed({ code: "model_key", vendor: "openai" }),
      vendors: [{ ...openai, problem: { code: "key_refused", at: NOW } }],
    });
    expect(await card("Model key unavailable")).toEqual(["Update key"]);
    fireEvent.click(screen.getByRole("button", { name: "Update key" }));
    expect(c.navigate.mock.calls.at(-1)![0]).toMatchObject({ search: { settings: "models", provider: "openai" } });
    c.server.vendors = [{ ...openai, problem: null }];
    await c.refresh();
    expect(await card("Couldn't finish")).toEqual(["Try again"]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(sentRuns()).toHaveLength(1));
  });

  const uses = (model: string) => ({ main: { model: { vendor: "openai", model }, effort: "medium" } });
  const stopped = {
    code: "model_stopped",
    vendor: "openai",
    model: "gpt-5-mini",
    slot: "main",
    day: "11 December 2026",
  };

  it("names the stopped Model, opens the choice, and offers Try again after it (#271)", async () => {
    const c = await openChat({ ...failed(stopped), slots: uses("gpt-5-mini") });
    expect(await screen.findByText("OpenAI stopped GPT-5 mini on 11 December 2026.")).toBeTruthy();
    await waitFor(async () => expect(await card("Model not available")).toEqual(["Choose Model"]));
    expect(screen.queryByText(/key/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Choose Model" }));
    expect(c.navigate.mock.calls.at(-1)![0]).toMatchObject({ search: { settings: "models", slot: "main" } });
    c.server.slots = uses("gpt-6-luna");
    await c.refresh();
    expect(await card("Couldn't finish")).toEqual(["Try again"]);
  });

  it("names the custom provider that does not have the Model (#203)", async () => {
    const provider = "custom_aaaaaaaaaaaaaaaa";
    const model = `${provider}/lab/tiny-1`;
    const c = await openChat({
      ...failed({ ...stopped, vendor: "openai-compatible", model, day: null }),
      vendors: [{ ...openai, vendor: "openai-compatible", provider, label: "My lab" }],
      slots: { main: { model: { vendor: "openai-compatible", model }, effort: "medium" } },
    });
    expect(await screen.findByText("My lab does not offer tiny-1 now.")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Choose Model" }));
    expect(c.navigate.mock.calls.at(-1)![0]).toMatchObject({ search: { settings: "models", slot: "main" } });
  });

  it("opens the Bot Panel for the own Model of the Bot, and tells that the Backup Model answered (#271)", async () => {
    const c = await openChat({
      turns: [turn("r1", "done", { problem: { ...stopped, day: null } })],
      slots: uses("gpt-5.5"),
      brain: uses("gpt-5-mini"),
    });
    expect(await screen.findByText("OpenAI does not offer GPT-5 mini now. Your backup model answered.")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Choose Model" }));
    expect(c.navigate.mock.calls.at(-1)![0]).toMatchObject({
      pathname: `/chat/${BOT.slug}`,
      search: { panel: "profile", view: "models" },
    });
    c.server.brain = {};
    await c.refresh();
    await waitFor(() => expect(screen.queryByText("Model not available")).toBeNull());
  });

  it("tells that the Coding Agent has no computer, and opens the choice (#208)", async () => {
    const problem = { code: "agent_computer", agent: "codex", reason: "removed" };
    const c = await openChat({
      turns: [turn("r1", "done", { problem })],
      slots: { agent: "codex", agentComputer: "dsk_gone" },
    });
    expect(await screen.findByText("Its computer is not in your account. Your provider model answered.")).toBeTruthy();
    expect(await card("Codex has no computer")).toEqual(["Choose Model"]);
    fireEvent.click(screen.getByRole("button", { name: "Choose Model" }));
    expect(c.navigate.mock.calls.at(-1)![0]).toMatchObject({ search: { settings: "models", slot: "main" } });
    c.server.slots = uses("gpt-6-luna");
    await c.refresh();
    await waitFor(() => expect(screen.queryByText("Codex has no computer")).toBeNull());
  });

  it("does not offer to send a message again on a different computer (#208)", async () => {
    await openChat(failed({ code: "agent_computer", agent: "codex", reason: "changed" }));
    expect(await card("The computer changed")).toEqual([]);
  });

  it("tells that the Backup Model answers, and names no cause that it does not know", async () => {
    const step = { id: "s1", runId: "r1", kind: "failover", label: "Switched to Backup Model", status: "done" };
    await openChat({ turns: [turn("r1", "done", { steps: [{ ...step, startedAt: NOW, endedAt: NOW }] })] });
    expect(await screen.findByText("Main model didn't answer")).toBeTruthy();
    expect(screen.getByText("Your backup model is answering instead. Nothing was lost.")).toBeTruthy();
    expect(screen.queryByText(/rate limit/)).toBeNull();
  });

  it("names the App whose sign-in expired", async () => {
    const gmail = { toolkit: "gmail", name: "Gmail", connectedAt: NOW, accountLabel: null };
    const c = await openChat({
      ...failed({ code: "app_sign_in", app: "gmail", name: "Gmail" }),
      connections: [{ ...gmail, status: "needs-sign-in" }],
    });
    expect(await card("Gmail is disconnected")).toEqual(["Reconnect Gmail"]);
    fireEvent.click(screen.getByRole("button", { name: "Reconnect Gmail" }));
    expect(c.navigate.mock.calls.at(-1)![0]).toMatchObject({ search: { settings: "apps", app: "gmail" } });
    c.server.connections = [{ ...gmail, status: "connected" }];
    await c.refresh();
    expect(await card("Couldn't finish")).toEqual(["Try again"]);
  });

  it("offers Reconnect for an MCP server whose sign-in expired, and Try again after it", async () => {
    const mcp = { code: "mcp", server: "mcp_1", name: "Records", resetsAt: null };
    const c = await openChat({
      ...failed({ ...mcp, reason: "sign-in" }),
      mcp: [{ id: "mcp_1", status: "needs-sign-in" }],
    });
    expect(await card("Records did not connect")).toEqual(["Reconnect Records"]);
    fireEvent.click(screen.getByRole("button", { name: "Reconnect Records" }));
    expect(c.navigate.mock.calls.at(-1)![0]).toMatchObject({ search: { settings: "apps", mcp: "mcp_1" } });
    c.server.mcp = [{ id: "mcp_1", status: "connected" }];
    await c.refresh();
    expect(await card("Couldn't finish")).toEqual(["Try again"]);
  });

  it("says that an App needs a new key, and opens the page of the App", async () => {
    const c = await openChat({
      ...failed({ code: "mcp", server: "mcp_1", name: "Exa", reason: "not-connected", resetsAt: null }),
      mcp: [{ id: "mcp_1", app: "exa", status: "needs-sign-in", signedIn: false }],
    });
    await screen.findByText("Exa needs a new key.");
    expect(await card("Exa did not connect")).toEqual(["Add key"]);
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    expect(c.navigate.mock.calls.at(-1)![0]).toMatchObject({ search: { settings: "apps", app: "exa" } });
  });

  it("offers Try again for an MCP server that did not connect", async () => {
    await openChat(failed({ code: "mcp", server: "mcp_1", name: "Records", reason: "not-connected", resetsAt: null }));
    expect(await card("Records did not connect")).toEqual(["Try again"]);
  });

  it.each([
    ["2099-03-04T10:05:00.000Z", "It works again Wed 4 Mar, 17:05."],
    [null, "Records did not say when it works again."],
  ])("shows the limit of a vendor, and its reset time %s", async (resetsAt, text) => {
    await openChat(failed({ code: "mcp", server: "mcp_1", name: "Records", reason: "limit", resetsAt }));
    expect(await card("Records reached its limit")).toEqual([]);
    expect(screen.getByText(text)).toBeTruthy();
  });

  it("has only Try again for each other error, also below a part of the reply", async () => {
    await openChat({
      ...failed(null),
      messages: [ASK, message("a1", "assistant", "I started", "r1")],
    });
    expect(screen.getByText("I started")).toBeTruthy();
    expect(await card("Couldn't finish")).toEqual(["Try again"]);
    expect(screen.queryByRole("button", { name: "Model settings" })).toBeNull();
  });
});

it.each(["gap", "during a read", "unknown event"])("ignores an older Turn status (%s)", async (scenario) => {
  const calls: string[] = [];
  let release!: () => void;
  const loading = new Promise<void>((resolve) => {
    release = resolve;
  });
  const user = { ...ASK, threadId: "main" };
  const answer = { ...message("m2", "assistant", "Found it.", "r1"), threadId: "main" };
  const done = turn("r1", "done", { assistantMessageId: answer.id });
  const api = createApiClient({
    baseUrl: "https://test",
    auth: { kind: "cookie" },
    fetch: async (input) => {
      const messages = (input instanceof Request ? input.url : String(input)).includes("/messages");
      calls.push(messages ? "messages" : "turns");
      const first = calls.length <= 2;
      if (first && scenario === "during a read") await loading;
      return Response.json(messages ? (first ? [user] : [user, answer]) : first ? [] : [done], {
        headers: { "x-duckbot-position": first ? "1" : "4" },
      });
    },
  });
  await openChat({}, false, api);
  await openSocket();
  await waitFor(() => expect(calls).toHaveLength(2));
  await push(
    scenario === "unknown event"
      ? event("future", {})
      : event("turn-status", {
          ...done,
          change: {
            previous: scenario === "gap" ? 3 : 1,
            position: 4,
            turn: done,
            message: answer,
          },
        }),
  );
  release();
  expect(await screen.findAllByText("Found it.")).toHaveLength(1);
  const working = turn("r1", "working");
  await push(event("turn-status", { ...working, change: { previous: 1, position: 2, turn: working } }));
  expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull();
  expect(calls).toHaveLength(scenario === "during a read" ? 2 : 4);
});
