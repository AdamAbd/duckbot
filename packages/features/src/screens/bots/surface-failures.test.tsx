// @vitest-environment jsdom
import { ApiError, withChatPosition } from "@duckbot/data";
import type { ChannelPost, ChannelState, GroupState, ThreadDetail } from "@duckbot/domain";
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { RouteFrame } from "../../app/route-frame";
import { NavigationProvider } from "../../navigation";
import { ChannelScreen } from "../channels/channel-screen";
import { GroupScreen } from "../groups/group-screen";
import { BOT, NOW, Providers, USER, fakeClient, fakeStorage, stubDom } from "../settings/test-utils";

const platform = vi.hoisted(() => ({ value: "web" }));
vi.mock("@duckbot/ui", async (original) => ({
  ...(await original<typeof import("@duckbot/ui")>()),
  get PLATFORM() {
    return platform.value;
  },
}));

vi.mock("../../app/app-page", () => ({
  AppPage: ({
    topBar,
    composer,
    rightPanel,
    children,
  }: Record<"topBar" | "composer" | "rightPanel" | "children", ReactNode>) => (
    <>
      <header>{topBar}</header>
      <main>{children}</main>
      <footer data-testid="page-composer">{composer}</footer>
      <aside data-testid="right-panel">{rightPanel}</aside>
    </>
  ),
}));

beforeAll(() => {
  stubDom();
  const rect = { x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Range.prototype.getClientRects = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as never;
  document.elementFromPoint = () => null;
});

const MEMBER = { id: BOT.id, slug: BOT.slug, name: BOT.name, character: "chief-of-staff" as const, description: "" };
const post = (id: string, markdown: string): ChannelPost => ({
  id,
  channelId: "chn_1",
  threadId: "cthr_1",
  author: { kind: "user" },
  markdown,
  attachments: [],
  cards: [],
  createdAt: NOW,
});

/** Server with one Group, one Channel and one Thread. It stores one message for each key. */
function fakeServer() {
  const saved = { group: ["Saved group text"], channel: ["Saved thread text"], reply: ["Saved reply text"] };
  type Place = keyof typeof saved;
  const keys = new Map<string, string>();
  const sends: Array<{ place: Place; text: string; key: string | undefined }> = [];
  const failures: Array<"refused" | "answer-lost" | Error> = [];
  const send = async (place: Place, text: string, key: string | undefined) => {
    sends.push({ place, text, key });
    const failure = failures.shift();
    if (failure === "refused") throw new Error("network");
    if (failure instanceof Error) throw failure;
    if (!key || !keys.has(key)) saved[place].push(text);
    if (key) keys.set(key, text);
    if (failure === "answer-lost") throw new Error("network");
  };
  const group = {
    id: "grp_1",
    name: "Launch team",
    members: [MEMBER],
    leadBotId: BOT.id,
    responderMode: "lead" as const,
    roundLimit: 6,
    archived: false,
    createdAt: NOW,
  };
  const channel = {
    id: "chn_1",
    slug: "pricing-desk",
    name: "pricing-desk",
    description: "",
    members: [{ ...MEMBER, subscriptions: [] }],
    archived: false,
    createdAt: NOW,
  };
  const replies = { replyCount: 0, replierIds: [], lastReplyAt: null };
  const methods = {
    me: vi.fn(async () => ({ user: { ...USER, timezone: "UTC" }, bots: [BOT] })),
    listBots: vi.fn(async () => [BOT]),
    listGroups: vi.fn(async () => [group]),
    listChannels: vi.fn(async () => [channel]),
    groupState: vi.fn(async (): Promise<GroupState> => ({
      group,
      messages: saved.group.map((text, i) => ({
        id: `gmsg_${i}`,
        groupId: group.id,
        author: { kind: "user" },
        text,
        attachments: [],
        kind: "normal",
        cards: [],
        chips: [],
        createdAt: NOW,
      })),
      round: { count: 0, limit: 6 },
      roundLimitReached: false,
      working: [],
    })),
    channelState: vi.fn(async (): Promise<ChannelState> => ({
      channel,
      threads: saved.channel.map((text, i) => ({
        id: `cthr_${i + 1}`,
        labels: {},
        opening: post(`open_${i}`, text),
        replies,
        createdAt: NOW,
      })),
      working: [],
    })),
    getThread: vi.fn(async (): Promise<ThreadDetail> => ({
      thread: { id: "cthr_1", labels: {}, opening: post("open_0", "Opening"), replies, createdAt: NOW },
      replies: saved.reply.map((text, i) => post(`reply_${i}`, text)),
      roundLimitReached: false,
      working: [],
    })),
    postGroupMessage: vi.fn((_g: string, text: string, key?: string) => send("group", text, key)),
    postThread: vi.fn((_c: string, body: { markdown: string; idempotencyKey?: string }) =>
      send("channel", body.markdown, body.idempotencyKey),
    ),
    postReply: vi.fn((_c: string, _t: string, body: { markdown: string; idempotencyKey?: string }) =>
      send("reply", body.markdown, body.idempotencyKey),
    ),
    deleteGroup: vi.fn(async () => ({ ok: true })),
    deleteChannel: vi.fn(async () => ({ ok: true })),
  };
  return { saved, sends, failures, methods };
}

const PLACES = {
  group: { path: "/groups/grp_1", search: {}, area: "page-composer", state: "groupState", saved: "Saved group text" },
  channel: {
    path: "/channels/pricing-desk",
    search: {},
    area: "page-composer",
    state: "channelState",
    saved: "Saved thread text",
  },
  reply: {
    path: "/channels/pricing-desk",
    search: { thread: "cthr_1" },
    area: "right-panel",
    state: "getThread",
    saved: "Saved reply text",
  },
} as const;
type Place = keyof typeof PLACES;
const ALL: Place[] = ["group", "channel", "reply"];

/** The part of the Tiptap editor that these tests use. */
interface Editor {
  commands: { insertContent(text: string): boolean; undo(): boolean; setContent(text: string): boolean };
}

let store = new Map<string, string>();
let server = fakeServer();
let refresh = async () => {};
const navigate = vi.fn();

function Refresher() {
  const qc = useQueryClient();
  refresh = () => qc.invalidateQueries();
  return null;
}

/** `public`: the test has no network from the start, so the session does not load. */
function open(place: Place, access: "user" | "public" = "user") {
  const { path, search } = PLACES[place];
  const storage = fakeStorage(store);
  const route =
    place === "group"
      ? { path: "/groups/$group", component: GroupScreen, access }
      : { path: "/channels/$channel", component: ChannelScreen, access };
  return render(
    <Providers client={fakeClient(server.methods as Parameters<typeof fakeClient>[0])}>
      <NavigationProvider value={{ pathname: path, search, hash: "", navigate, back: vi.fn() }}>
        <FeaturesRoot config={{ storage }}>
          <Refresher />
          <RouteFrame route={route} />
        </FeaturesRoot>
      </NavigationProvider>
    </Providers>,
  );
}

const area = (place: Place) => screen.getByTestId(PLACES[place].area);
const editorOf = (place: Place) =>
  waitFor(() => {
    const el = area(place).querySelector<HTMLElement & { editor?: Editor }>(".tiptap");
    if (!el?.editor) throw new Error("editor not ready");
    return el.editor;
  });
const composerText = (place: Place) => area(place).querySelector(".tiptap")?.textContent;
async function type(place: Place, text: string) {
  const editor = await editorOf(place);
  act(() => void editor.commands.insertContent(text));
}
const press = async (place: Place, name: string) =>
  act(async () => void fireEvent.click(within(area(place)).getByRole("button", { name })));

beforeEach(() => {
  store = new Map();
  server = fakeServer();
  navigate.mockReset();
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

describe.each(ALL)("a failed message (%s)", (place) => {
  it("returns to the Composer, and Retry sends it one time", async () => {
    server.failures.push("refused");
    open(place);
    await type(place, "Plan the post");
    await press(place, "Send");
    expect(await within(area(place)).findByText("Could not send your message")).toBeTruthy();
    await waitFor(() => expect(composerText(place)).toBe("Plan the post"));
    const retry = within(area(place)).getByRole("button", { name: "Retry" });
    await act(async () => {
      fireEvent.click(retry);
      fireEvent.click(retry);
    });
    await waitFor(() => expect(composerText(place)).toBe(""));
    expect(within(area(place)).queryByRole("alert")).toBeNull();
    expect(server.sends).toHaveLength(2);
    expect(server.saved[place].filter((t) => t === "Plan the post")).toHaveLength(1);
  });

  it("creates no second message when only the answer was lost", async () => {
    server.failures.push("answer-lost");
    open(place);
    await type(place, "Plan the post");
    await press(place, "Send");
    await within(area(place)).findByText("Could not send your message");
    await press(place, "Retry");
    await waitFor(() => expect(within(area(place)).queryByRole("alert")).toBeNull());
    expect(server.sends).toHaveLength(2);
    expect(server.sends[0]!.key).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(server.sends[1]!.key).toBe(server.sends[0]!.key);
    expect(server.saved[place].filter((t) => t === "Plan the post")).toHaveLength(1);
  });

  it("uses the same key when the User sends the returned text with Send", async () => {
    server.failures.push("answer-lost");
    open(place);
    await type(place, "Plan the post");
    await press(place, "Send");
    await within(area(place)).findByText("Could not send your message");
    await editorOf(place);
    await press(place, "Send");
    await waitFor(() => expect(within(area(place)).queryByRole("alert")).toBeNull());
    expect(server.saved[place].filter((t) => t === "Plan the post")).toHaveLength(1);
  });

  it("never overwrites newer text", async () => {
    let fail!: (error: Error) => void;
    const method = { group: "postGroupMessage", channel: "postThread", reply: "postReply" } as const;
    server.methods[method[place]].mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    open(place);
    await type(place, "First text");
    await press(place, "Send");
    await type(place, "Newer text");
    await act(async () => fail(new Error("network")));
    expect(composerText(place)).toBe("Newer text");
    expect(within(area(place)).getByRole("alert").textContent).toContain("First text");
    await press(place, "Retry");
    expect(server.saved[place]).toContain("First text");
    expect(composerText(place)).toBe("Newer text");
  });

  it("keeps the text after the User leaves before the answer", async () => {
    let fail!: (error: Error) => void;
    const method = { group: "postGroupMessage", channel: "postThread", reply: "postReply" } as const;
    server.methods[method[place]].mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    open(place);
    await type(place, "Plan the post");
    await press(place, "Send");
    cleanup();
    await act(async () => fail(new Error("network")));
    open(place);
    await editorOf(place);
    expect(composerText(place)).toBe("Plan the post");
    await press(place, "Retry");
    expect(server.saved[place]).toContain("Plan the post");
  });

  it("fails at once without a network", async () => {
    open(place);
    await type(place, "Plan the post");
    onlineManager.setOnline(false);
    server.failures.push("refused");
    await press(place, "Send");
    expect(await within(area(place)).findByText("Could not send your message")).toBeTruthy();
  });
});

it("keeps the Group members with the first message on mobile", async () => {
  platform.value = "native";
  try {
    open("group");
    const members = await waitFor(() => {
      const bar = document.querySelector('[data-slot="group-bar"]');
      expect(bar).toBeTruthy();
      return bar!;
    });
    expect(members.closest('[data-slot="message-scroller-item"]')).toBeTruthy();
    // A Group that has not started a round shows no counter (Figma D0704B).
    expect(screen.queryByText(/^Round 0/)).toBeNull();
    expect(screen.getByText("1 Bot").closest('[data-slot="bot-identity"]')).toBeTruthy();
  } finally {
    platform.value = "web";
  }
});

it("the Top Bar shows a Group with its number of Bots, and a Channel with its name and type", async () => {
  open("group");
  const bar = await screen.findByRole("banner");
  await waitFor(() => expect(bar.querySelector('[data-slot="bot-identity"]')?.textContent).toBe("Launch team 1 Bot"));
  expect(within(bar).getByRole("button", { name: "Group options" })).toBeTruthy();
  cleanup();
  open("channel");
  await waitFor(() =>
    expect(document.querySelector('header [data-slot="bot-identity"]')?.textContent?.trim()).toBe(
      "pricing-desk Channel",
    ),
  );
});

describe("the returned text", () => {
  it("becomes a new message with a new key after an edit", async () => {
    server.failures.push("refused");
    open("group");
    await type("group", "Plan the post");
    await press("group", "Send");
    await within(area("group")).findByText("Could not send your message");
    await type("group", "New: ");
    expect(within(area("group")).queryByRole("alert")).toBeNull();
    await press("group", "Send");
    await waitFor(() => expect(server.sends).toHaveLength(2));
    expect(server.sends[1]!.text).toContain("New:");
    expect(server.sends[1]!.key).not.toBe(server.sends[0]!.key);
  });

  it("keeps its key after an edit and its undo", async () => {
    server.failures.push("answer-lost");
    open("group");
    await type("group", "Plan the post");
    await press("group", "Send");
    await within(area("group")).findByText("Could not send your message");
    await type("group", "New: ");
    const editor = await editorOf("group");
    act(() => void editor.commands.undo());
    expect(composerText("group")).toBe("Plan the post");
    await press("group", "Send");
    await waitFor(() => expect(server.sends).toHaveLength(2));
    expect(server.sends[1]!.key).toBe(server.sends[0]!.key);
    expect(server.saved.group.filter((t) => t === "Plan the post")).toHaveLength(1);
  });

  it("gets a new key when the User writes the same text again after a Retry that worked", async () => {
    server.failures.push("refused");
    open("group");
    await type("group", "ok");
    await press("group", "Send");
    await within(area("group")).findByText("Could not send your message");
    await press("group", "Retry");
    await type("group", "ok");
    await press("group", "Send");
    expect(server.saved.group.filter((t) => t === "ok")).toHaveLength(2);
  });

  it("gets a new key when the User writes the same text again after a send that worked", async () => {
    open("group");
    for (let i = 0; i < 2; i++) {
      await type("group", "ok");
      await press("group", "Send");
    }
    expect(server.saved.group.filter((t) => t === "ok")).toHaveLength(2);
  });

  it("stays readable when the Group is archived", async () => {
    server.failures.push(new ApiError(409, "conflict", "This Group is archived"));
    open("group");
    await type("group", "Plan the post");
    await press("group", "Send");
    await screen.findByText("This Group is archived");
    const state = await server.methods.groupState();
    server.methods.groupState.mockResolvedValue({ ...state, group: { ...state.group, archived: true } });
    await act(() => refresh());
    expect(await screen.findByText("This group is archived.")).toBeTruthy();
    expect(within(area("group")).getByText("Plan the post")).toBeTruthy();
    await press("group", "Discard");
    expect(within(area("group")).queryByText("Plan the post")).toBeNull();
  });

  it("does not erase the unsent message of another tab", async () => {
    open("group");
    await editorOf("group");
    const other = JSON.stringify([{ key: "msg_other_tab", markdown: "Other tab", text: "Other tab" }]);
    store.set("duckbot.draft.user.u_1.group.grp_1.outbox", other);
    await type("group", "This tab");
    await press("group", "Send");
    await waitFor(() => expect(server.saved.group).toContain("This tab"));
    expect(store.get("duckbot.draft.user.u_1.group.grp_1.outbox")).toBe(other);
  });

  it("shows why the server refused the message", async () => {
    server.failures.push(new ApiError(409, "conflict", "This Group is archived"));
    open("group");
    await type("group", "Plan the post");
    await press("group", "Send");
    expect(await screen.findByText("This Group is archived")).toBeTruthy();
  });
});

it.each(["group", "channel"] as const)("opens Chat, not the 404 page, after the User deletes a %s", async (place) => {
  open(place);
  await screen.findByText(PLACES[place].saved);
  server.methods[PLACES[place].state].mockRejectedValue(new ApiError(404, "not_found", "Not found"));
  const kind = place === "group" ? "Group" : "Channel";
  fireEvent.click(screen.getByRole("button", { name: `${kind} options` }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
  fireEvent.click(await screen.findByRole("button", { name: /^Delete/ }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/chat", { replace: true }));
  expect(screen.queryByText("Page not found")).toBeNull();
});

describe.each(ALL)("load states (%s)", (place) => {
  const { state, saved } = PLACES[place];
  const load = () => server.methods[state];
  const gone = place === "reply" ? "This thread is gone." : "Page not found";

  it("keeps the messages when a refresh fails, and Retry loads again", async () => {
    open(place);
    expect(await screen.findByText(saved)).toBeTruthy();
    load().mockRejectedValueOnce(new Error("network"));
    await act(() => refresh());
    expect(await screen.findByText("Could not load new messages")).toBeTruthy();
    expect(screen.getByText(saved)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByText("Could not load new messages")).toBeNull());
    expect(screen.getByText(saved)).toBeTruthy();
  });

  it("shows the missing state only for a 404, without Retry", async () => {
    load().mockRejectedValue(new ApiError(404, "not_found", "Not found"));
    open(place);
    expect(await screen.findByText(gone)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it.each([new Error("network"), new ApiError(500, "internal", "Something went wrong")])(
    "shows Retry for all other errors (%s)",
    async (error) => {
      load().mockRejectedValueOnce(error);
      open(place);
      const retry = await screen.findByRole("button", { name: "Retry" });
      expect(screen.getByText(/^Could not load this /).classList.contains("font-semibold")).toBe(true);
      expect(screen.queryByText(gone)).toBeNull();
      fireEvent.click(retry);
      expect(await screen.findByText(saved)).toBeTruthy();
    },
  );

  it("shows Retry on a first load without a network, and loads when the network returns", async () => {
    if (place === "reply") {
      // The network goes away after the Channel loads and before its Thread does.
      const channelState = await server.methods.channelState();
      server.methods.channelState.mockImplementationOnce(async () => {
        onlineManager.setOnline(false);
        return channelState;
      });
    } else onlineManager.setOnline(false);
    open(place, "public");
    expect(await screen.findByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.queryByText(gone)).toBeNull();
    act(() => onlineManager.setOnline(true));
    expect(await screen.findByText(saved)).toBeTruthy();
  });
});

describe("a Model that the vendor stopped (#278)", () => {
  const HELPER = { ...MEMBER, id: "bot_helper", slug: "helper", name: "Helper", character: "research-bot" as const };
  const uses = (model: string) => ({ main: { model: { vendor: "openai", model }, effort: "medium" } });
  const problem = (botId: string, model: string, day: string | null) => ({
    botId,
    reason: { code: "model_stopped" as const, vendor: "openai" as const, model, slot: "main" as const, day },
  });
  const failed = { text: `${BOT.name} couldn't finish.`, problem: problem(BOT.id, "gpt-5-mini", "11 December 2026") };
  const answered = { text: "Two plans.", problem: problem(HELPER.id, "gpt-5.5", null) };
  const FAILED = "OpenAI stopped GPT-5 mini on 11 December 2026.";
  const ANSWERED = "OpenAI does not offer GPT-5.5 now. Your backup model answered.";

  /** `chief-of-staff` uses the global Model, and `helper` has its own. */
  async function prepare() {
    const models = { global: "gpt-5-mini", own: "gpt-5.5" };
    const { methods } = server;
    Object.assign(methods, {
      listBots: async () => [BOT, { ...BOT, ...HELPER }],
      listVendors: async () => [],
      getModelSlots: async () => ({ background: null, backup: null, ...uses(models.global) }),
      getBotSettings: async (bot: string) => ({ brain: bot === HELPER.slug ? uses(models.own) : {}, paused: false }),
    });
    const group = await methods.groupState();
    const message = { ...group.messages[0]!, chips: [], cards: [] };
    methods.groupState.mockResolvedValue({
      ...group,
      group: { ...group.group, members: [MEMBER, HELPER] },
      messages: [
        message,
        { ...message, ...failed, id: "gmsg_failed", author: { kind: "system" }, kind: "notice" },
        { ...message, ...answered, id: "gmsg_answered", author: { kind: "bot", botId: HELPER.id } },
      ],
    });
    const members = [MEMBER, HELPER].map((m) => ({ ...m, subscriptions: [] }));
    const posts: ChannelPost[] = [
      { ...post("reply_failed", failed.text), problem: failed.problem, author: { kind: "system" } },
      {
        ...post("reply_answered", answered.text),
        problem: answered.problem,
        author: { kind: "bot", botId: HELPER.id },
      },
    ];
    const channel = await methods.channelState();
    const threads = channel.threads.map((t) => ({ ...t, failures: [posts[0]!] }));
    methods.channelState.mockResolvedValue({ ...channel, channel: { ...channel.channel, members }, threads });
    methods.getThread.mockResolvedValue({ ...(await methods.getThread()), replies: posts });
    return models;
  }
  const choices = (place: Place) => within(root(place)).findAllByRole("button", { name: "Choose Model" });
  const root = (place: Place) => (place === "reply" ? screen.getByTestId("right-panel") : screen.getByRole("main"));

  it.each(["group", "reply"] as const)("shows the reason of each Bot, and opens its choice (%s)", async (place) => {
    const models = await prepare();
    open(place);
    await waitFor(() => within(root(place)).getByText(FAILED));
    expect(within(root(place)).getByText(ANSWERED)).toBeTruthy();
    expect(within(root(place)).getByText("Two plans.")).toBeTruthy();
    expect(root(place).textContent).not.toMatch(/\bkey\b/i);
    await waitFor(async () => expect(await choices(place)).toHaveLength(2));
    const [global, own] = await choices(place);
    fireEvent.click(global!);
    expect(navigate.mock.calls.at(-1)![0]).toMatchObject({ search: { settings: "models", slot: "main" } });
    fireEvent.click(own!);
    expect(navigate.mock.calls.at(-1)![0]).toMatchObject({
      pathname: "/chat/helper",
      search: { panel: "profile", view: "models" },
    });

    // After other choices, only the reason of the failure stays.
    Object.assign(models, { global: "gpt-6-luna", own: "gpt-6-luna" });
    await act(() => refresh());
    await waitFor(() => expect(within(root(place)).queryByText(ANSWERED)).toBeNull());
    expect(within(root(place)).getByText(FAILED)).toBeTruthy();
    expect(within(root(place)).queryByRole("button", { name: "Choose Model" })).toBeNull();
  });

  it("shows a failure in the Channel, where no Reply Summary opens the Thread", async () => {
    await prepare();
    open("channel");
    await waitFor(() => within(root("channel")).getByText(FAILED));
    expect(within(root("channel")).getByText(failed.text)).toBeTruthy();
    expect(await choices("channel")).toHaveLength(1);
  });

  it("shows only the line for a deleted Bot", async () => {
    await prepare();
    const state = await server.methods.groupState();
    server.methods.groupState.mockResolvedValue({
      ...state,
      messages: state.messages.map((m) => (m.problem ? { ...m, problem: { ...m.problem, botId: "bot_gone" } } : m)),
    });
    open("group");
    expect(await screen.findByText(failed.text)).toBeTruthy();
    expect(screen.queryByText("Model not available")).toBeNull();
  });
});

it.each(ALL)("shows the text and Sending before the %s answer", async (place) => {
  let fail!: (error: Error) => void;
  const method = { group: "postGroupMessage", channel: "postThread", reply: "postReply" } as const;
  server.methods[method[place]].mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
  open(place);
  await type(place, "Send this once");
  await press(place, "Send");
  expect(await within(area(place)).findByText(/Sending…/)).toBeTruthy();
  expect(area(place).textContent).toContain("Send this once");
  await act(async () => fail(new Error("network")));
  expect(await within(area(place)).findByRole("button", { name: "Retry" })).toBeTruthy();
  expect(composerText(place)).toBe("Send this once");
});

describe.each(["group", "channel"] as const)("live %s messages", (place) => {
  it.each(["event", "answer"])("shows one copy when the %s arrives first", async (first) => {
    const socket = { onopen: () => {}, onmessage: (_event: MessageEvent) => {}, close: vi.fn() };
    const group = await server.methods.groupState();
    const channel = await server.methods.channelState();
    server.methods.groupState.mockClear().mockImplementation(async () => withChatPosition(group, 1));
    server.methods.channelState.mockClear().mockImplementation(async () => withChatPosition(channel, 1));
    Object.assign(server.methods, { openSurfaceSocket: async () => socket });
    let answer!: () => void;
    const pending = new Promise<void>((resolve) => (answer = resolve));
    server.methods.postGroupMessage.mockImplementationOnce(() => pending);
    server.methods.postThread.mockImplementationOnce(() => pending);
    open(place);
    await type(place, "One copy");
    act(() => socket.onopen());
    await press(place, "Send");
    const once = () => expect(screen.getAllByText("One copy")).toHaveLength(1);
    await within(area(place)).findByText("Sending…");
    once();
    const idempotencyKey =
      server.methods.postGroupMessage.mock.calls[0]?.[2] ?? server.methods.postThread.mock.calls[0]?.[1].idempotencyKey;
    expect(idempotencyKey).toBeTruthy();
    const change =
      place === "group"
        ? {
            ...group,
            messages: [{ ...group.messages[0], id: "msg_2", text: "One copy", idempotencyKey }],
          }
        : {
            ...channel,
            threads: [
              {
                ...channel.threads[0],
                id: "cthr_2",
                opening: { ...post("open_2", "One copy"), threadId: "cthr_2", idempotencyKey },
              },
            ],
            details: [],
          };
    const event = () =>
      socket.onmessage(
        new MessageEvent("message", {
          data: JSON.stringify({
            type: "CUSTOM",
            name: "duckbot." + place + "-updated",
            value: {
              groupId: group.group.id,
              channelId: channel.channel.id,
              threadId: "cthr_2",
              change: { ...change, previous: 1, position: 2 },
            },
          }),
        }),
      );
    if (first === "answer") {
      await act(async () => answer());
      once();
    }
    act(event);
    await within(screen.getByRole("main")).findByText("One copy");
    once();
    if (first === "event") await act(async () => answer());
    act(event);
    once();
    expect(screen.queryByText("Sending…")).toBeNull();
    expect(server.methods[PLACES[place].state]).toHaveBeenCalledOnce();
  });
});
