// @vitest-environment jsdom
import { ApiClientProvider, PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import type { ConversationSummary } from "@duckbot/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useMemo, useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { NavigationProvider, parseSearch, resolveHref, type Navigation } from "../navigation";
import { RegistryOutlet } from "../routes";
import { BOT, NOW, USER, fakeClient, fakeStorage, stubDom } from "../screens/settings/test-utils";
import { FeaturesRoot } from "./config";

beforeAll(() => {
  stubDom();
  const rect = { x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Range.prototype.getClientRects = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as never;
  document.elementFromPoint = () => null;
  vi.stubGlobal(
    "WebSocket",
    class {
      close() {}
    },
  );
});
afterEach(cleanup);

const SPECIALIST = { ...BOT, id: "bot_2", slug: "research-bot", name: "Research Bot", role: "specialist" as const };
const CHANNEL = {
  id: "chn_1",
  slug: "pricing-desk",
  name: "pricing-desk",
  description: "",
  members: [],
  archived: false,
  createdAt: NOW,
};
const GROUP = { id: "grp_1", name: "Launch team", members: [], archived: false, createdAt: NOW };

let values = new Map<string, string>();
let server = {
  user: USER,
  bots: [BOT, SPECIALIST],
  channels: [CHANNEL],
  needsYou: [] as unknown[],
  groups: async () => [GROUP],
  conversations: [] as ConversationSummary[],
  read: [] as string[],
};
beforeEach(() => {
  values = new Map();
  server = {
    user: USER,
    bots: [BOT, SPECIALIST],
    channels: [CHANNEL],
    needsYou: [],
    groups: async () => [GROUP],
    conversations: [],
    read: [],
  };
});

/** What the server knows about one conversation. */
const summary = (kind: ConversationSummary["kind"], id: string, more: Partial<ConversationSummary> = {}) => ({
  kind,
  id,
  lastMessage: null,
  readAt: null,
  unread: 0,
  needsApproval: false,
  ...more,
});

const message = (id: string, createdAt: string) => ({
  id,
  groupId: "grp_1",
  author: { kind: "bot" as const, botId: "bot_2" },
  text: `Message ${id}`,
  kind: "normal" as const,
  cards: [],
  chips: [],
  createdAt,
});

/** One start of the app on this device. */
function openApp(href: string, methods: Parameters<typeof fakeClient>[0] = {}) {
  const client = fakeClient({
    me: async () => ({ user: server.user, bots: server.bots }),
    listBots: async () => server.bots,
    listGroups: () => server.groups(),
    listChannels: async () => server.channels,
    listConversations: async () => server.conversations,
    readConversation: async (kind: ConversationSummary["kind"], id: string, upTo: string) => {
      server.read.push(`${kind} ${id} ${upTo}`);
      server.conversations = server.conversations.map((c) => (c.id === id ? { ...c, readAt: upTo, unread: 0 } : c));
      return server.conversations.find((c) => c.id === id);
    },
    groupState: async () => ({
      group: { ...GROUP, leadBotId: null, responderMode: "lead", roundLimit: 6 },
      messages: [message("m1", "2026-12-11T09:10:00.000Z"), message("m2", "2026-12-11T09:20:00.000Z")],
      round: { count: 0, limit: 6 },
      roundLimitReached: false,
      working: [],
    }),
    channelState: async () => ({ channel: CHANNEL, threads: [], working: [] }),
    getThread: async () => new Promise(() => {}),
    listDelegations: async () => [],
    listDesk: async () => ({ needsYou: server.needsYou, doneWhileAway: [] }),
    chatSocketUrl: () => "ws://test",
    ...methods,
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const platform = createBrowserPlatform();
  const config = { storage: fakeStorage(values) };
  const nav = { current: null as unknown as Navigation };
  const visited: string[] = [];
  function App() {
    const [at, setAt] = useState(href);
    nav.current = useMemo(() => {
      const url = new URL(at, "http://test");
      const state = { pathname: url.pathname, search: parseSearch(url.search), hash: url.hash.slice(1) };
      if (visited.at(-1) !== state.pathname) visited.push(state.pathname);
      return { ...state, navigate: (to) => setAt(resolveHref(state, to)), back: () => {} };
    }, [at]);
    return (
      <QueryClientProvider client={qc}>
        <ApiClientProvider client={client}>
          <PlatformProvider platform={platform}>
            <NavigationProvider value={nav.current}>
              <FeaturesRoot config={config}>
                <RegistryOutlet />
              </FeaturesRoot>
            </NavigationProvider>
          </PlatformProvider>
        </ApiClientProvider>
      </QueryClientProvider>
    );
  }
  const view = render(<App />);
  return {
    close: () => view.unmount(),
    refresh: () => act(() => qc.invalidateQueries()),
    path: () => nav.current.pathname,
    /** Every address since the start, in order. */
    visited: () => visited,
    search: () => nav.current.search,
    go: (to: string) => act(async () => nav.current.navigate(to)),
    click: async (name: string) => {
      const target = await screen.findByRole("button", { name });
      await act(async () => void fireEvent.click(target));
    },
  };
}
const row = (name: string) => within(document.body).findByRole("button", { name });

it("keeps focus, sections and scroll when Tasks replaces Desk without another Sidebar load", async () => {
  server.conversations = server.bots.map((b) => summary("bot", b.id));
  const calls: string[] = [];
  const count =
    <T,>(name: string, data: T) =>
    async () => {
      calls.push(name);
      return data;
    };
  const app = openApp("/desk", {
    me: count("me", { user: USER, bots: server.bots }),
    listBots: count("bots", server.bots),
    listGroups: count("groups", [GROUP]),
    listChannels: count("channels", server.channels),
    listConversations: count("recent", server.conversations),
    listDesk: count("desk", { needsYou: [], doneWhileAway: [] }),
    getUsage: count("usage", { bots: { days: [], runs: [], rows: [] } }),
  });
  const recent = await screen.findByRole("region", { name: "Recent" });
  await within(recent).findByText("pricing-desk");
  const scroll = recent.parentElement!;
  scroll.scrollTop = 72;
  const tasks = await row("Tasks");
  tasks.focus();
  calls.length = 0;
  await app.click("Tasks");
  expect(app.path()).toBe("/tasks");
  expect(calls).toEqual([]);
  expect(screen.getByRole("region", { name: "Recent" })).toBe(recent);
  expect(scroll.scrollTop).toBe(72);
  expect(document.activeElement).toBe(tasks);
  expect(tasks.getAttribute("aria-current")).toBe("page");
});

it("lists the Chief of Staff under Pinned and all other conversations under Recent", async () => {
  openApp("/desk");
  const recent = await screen.findByRole("region", { name: "Recent" });
  await within(recent).findByText("pricing-desk");
  const names = within(recent).getAllByRole("button");
  expect(names.map((b) => b.querySelector(".truncate")?.textContent)).toEqual([
    "Research Bot",
    "Launch team",
    "pricing-desk",
  ]);
  const pinned = within(screen.getByRole("region", { name: "Pinned" })).getAllByRole("button");
  expect(pinned.map((b) => b.querySelector(".truncate")?.textContent)).toEqual(["Chief of Staff"]);
});

it.each(["/channels/pricing-desk", "/groups/grp_1", "/chat/research-bot"])(
  "Chat opens %s again, also after a new start",
  async (path) => {
    const first = openApp(path);
    await waitFor(() => expect([...values.values()]).toContain(path));
    await first.click("Tasks");
    await first.click("Chat");
    expect(first.path()).toBe(path);
    first.close();
    const second = openApp("/desk");
    await second.click("Chat");
    await waitFor(() => expect(second.path()).toBe(path));
  },
);

it("Chat opens the Chief of Staff when the last conversation does not exist, and at the first use", async () => {
  const app = openApp("/channels/pricing-desk");
  await waitFor(() => expect([...values.values()]).toContain("/channels/pricing-desk"));
  app.close();
  server.channels = [];
  const next = openApp("/desk");
  await next.click("Chat");
  await waitFor(() => expect(next.path()).toBe("/chat/chief-of-staff"));
  next.close();

  values.clear();
  const fresh = openApp("/tasks");
  await fresh.click("Chat");
  await waitFor(() => expect(fresh.path()).toBe("/chat/chief-of-staff"));
});

it.each(["/channels/pricing-desk", "/groups/grp_1", "/chat/research-bot"])(
  "the start opens %s again and no other conversation first",
  async (path) => {
    const first = openApp(path);
    await waitFor(() => expect([...values.values()]).toContain(path));
    first.close();
    const next = openApp("/?settings=account");
    await waitFor(() => expect(next.path()).toBe(path));
    expect(next.search()).toEqual({ settings: "account" });
    expect(next.visited()).toEqual(["/", path]);
  },
);

it("the start waits for the list, and shows no conversation until then", async () => {
  const first = openApp("/groups/grp_1");
  await waitFor(() => expect([...values.values()]).toContain("/groups/grp_1"));
  first.close();
  let load!: () => void;
  server.groups = () => new Promise((resolve) => (load = () => resolve([GROUP])));
  const next = openApp("/");
  await waitFor(() => expect(load).toBeTruthy());
  expect(next.visited()).toEqual(["/"]);
  expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
  await act(async () => load());
  await waitFor(() => expect(next.visited()).toEqual(["/", "/groups/grp_1"]));
});

it.each([
  ["an archived Channel", "/channels/pricing-desk", () => (server.channels = [{ ...CHANNEL, archived: true }])],
  ["a deleted Channel", "/channels/pricing-desk", () => (server.channels = [])],
  ["a deleted Group", "/groups/grp_1", () => (server.groups = async () => [])],
  // The server lists no Bot in deletion.
  ["a deleted Bot", "/chat/research-bot", () => (server.bots = [BOT])],
  ["a conversation of another User", "/chat/research-bot", () => (server.user = { ...USER, id: "u_2" })],
  ["no saved conversation", "/chat/research-bot", () => values.clear()],
])("the start opens the Chief of Staff for %s", async (_name, path, change) => {
  const first = openApp(path);
  await waitFor(() => expect([...values.values()]).toContain(path));
  first.close();
  change();
  const next = openApp("/");
  await waitFor(() => expect(next.path()).toBe("/chat/chief-of-staff"));
  expect(next.visited()).toEqual(["/", "/chat/chief-of-staff"]);
});

it("the start opens the last conversation when its list cannot load, so its page shows the error", async () => {
  const first = openApp("/groups/grp_1");
  await waitFor(() => expect([...values.values()]).toContain("/groups/grp_1"));
  first.close();
  server.groups = () => Promise.reject(new Error("network"));
  const next = openApp("/");
  await waitFor(() => expect(next.path()).toBe("/groups/grp_1"));
});

it("a link to another page opens that page", async () => {
  const first = openApp("/chat/research-bot");
  await waitFor(() => expect([...values.values()]).toContain("/chat/research-bot"));
  first.close();
  const next = openApp("/tasks");
  await row("Tasks");
  expect(next.visited()).toEqual(["/tasks"]);
});

it("a list that loads late does not move the User away from the next page", async () => {
  const first = openApp("/groups/grp_1");
  await waitFor(() => expect([...values.values()]).toContain("/groups/grp_1"));
  first.close();
  let load!: () => void;
  server.groups = () => new Promise((resolve) => (load = () => resolve([GROUP])));
  const app = openApp("/desk");
  await app.click("Chat");
  await app.click("Tasks");
  await act(async () => load());
  expect(app.path()).toBe("/tasks");
});

it("a wrong address does not replace the last conversation", async () => {
  const app = openApp("/chat/research-bot");
  await waitFor(() => expect([...values.values()]).toContain("/chat/research-bot"));
  await app.go("/chat/no-such-bot");
  await app.go("/desk");
  await app.click("Chat");
  expect(app.path()).toBe("/chat/research-bot");
});

it("another User of the browser does not get the last conversation", async () => {
  const alex = openApp("/channels/pricing-desk");
  await waitFor(() => expect([...values.values()]).toContain("/channels/pricing-desk"));
  alex.close();
  server.user = { ...USER, id: "u_2" };
  const sam = openApp("/desk");
  await sam.click("Chat");
  await waitFor(() => expect(sam.path()).toBe("/chat/chief-of-staff"));
});

it("Desk keeps its filters after a visit to chat and to Tasks, and forgets them for another User", async () => {
  const filters = { bot: "research-bot", type: "channel-reply" };
  const app = openApp("/desk?bot=research-bot&type=channel-reply");
  await row("Remove filter: Channel replies");
  for (const page of ["Chat", "Tasks"]) {
    await app.click(page);
    expect(app.path()).not.toBe("/desk");
    await app.click("Desk");
    expect([app.path(), app.search()]).toEqual(["/desk", filters]);
  }
  // A link to one item, for example from a Task, does not change them.
  await app.go("/desk?item=apr_1");
  await app.click("Tasks");
  await app.click("Desk");
  expect(app.search()).toEqual(filters);
  await app.click("Remove filter: Channel replies");
  await app.click("Tasks");
  await app.click("Desk");
  expect(app.search()).toEqual({ bot: "research-bot" });
  app.close();
  server.user = { ...USER, id: "u_2" };
  const sam = openApp("/tasks");
  await sam.click("Desk");
  expect(sam.search()).toEqual({});
});

it("keeps the draft after a visit to Desk", async () => {
  type Editor = HTMLElement & { editor?: { commands: { insertContent(text: string): boolean } } };
  const editor = () => document.querySelector<Editor>(".tiptap");
  const app = openApp("/channels/pricing-desk");
  await waitFor(() => expect(editor()?.editor).toBeTruthy());
  act(() => void editor()!.editor!.commands.insertContent("Draft for pricing"));
  await app.click("Desk");
  expect(app.path()).toBe("/desk");
  await app.click("Chat");
  await waitFor(() => expect(editor()?.textContent).toBe("Draft for pricing"));
});

it("counts the open Desk items, and removes the count at zero", async () => {
  server.needsYou = [{ id: "d1" }, { id: "d2" }];
  const app = openApp("/tasks");
  expect((await row("Desk, 2 items need you")).textContent).toBe("2");
  app.close();
  server.needsYou = [];
  openApp("/tasks");
  expect((await row("Desk")).textContent).toBe("");
});

it("remembers that the User hid the sidebar", async () => {
  const app = openApp("/tasks");
  await app.click("Hide sidebar");
  app.close();
  const next = openApp("/desk");
  await next.click("Show sidebar");
  expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
  next.close();
  openApp("/desk");
  expect(await row("Hide sidebar")).toBeTruthy();
});

it.each([
  ["Connect apps", { settings: "apps" }],
  ["Settings", { settings: "account" }],
])("%s opens on the current page", async (name, search) => {
  const app = openApp("/tasks");
  await app.click(name);
  expect(app.path()).toBe("/tasks");
  expect(app.search()).toEqual(search);
});

it.each([
  ["New Bot", "bot"],
  ["New Group", "group"],
  ["New Channel", "channel"],
])("%s in the menu of + opens its own dialog on the current page", async (name, kind) => {
  const app = openApp("/tasks");
  await app.click("New Bot, Group or Channel");
  fireEvent.click(await screen.findByRole("menuitem", { name }));
  expect(await screen.findByRole("dialog", { name })).toBeTruthy();
  expect(app.path()).toBe("/tasks");
  expect(app.search()).toEqual({ new: kind });
});

it("opens the Settings list from a narrow window", async () => {
  const wide = window.matchMedia;
  window.matchMedia = (() => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  try {
    const app = openApp("/tasks");
    await app.click("Show sidebar");
    await app.click("Settings");
    expect(app.search()).toEqual({ settings: "" });
  } finally {
    window.matchMedia = wide;
  }
});

it("orders Recent by the last message and shows its text and time", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T10:00:00Z") });
  try {
    server.bots = [BOT, { ...SPECIALIST, createdAt: "2026-12-01T00:00:00.000Z" }];
    server.conversations = [
      summary("bot", "bot_1", { lastMessage: { text: "Hi", at: "2026-01-01T00:00:00.000Z" } }),
      // 16:30 on Friday in Jakarta, the timezone of the User.
      summary("channel", "chn_1", { lastMessage: { text: "New terms", at: "2026-12-11T09:30:00.000Z" }, unread: 120 }),
      summary("group", "grp_1", {
        lastMessage: { text: "You: Done", at: "2026-12-08T20:00:00.000Z" },
        unread: 1,
        needsApproval: true,
      }),
    ];
    openApp("/desk");
    await screen.findByText("New terms");
    const rows = within(screen.getByRole("region", { name: "Recent" })).getAllByRole("button");
    expect(rows.map((r) => r.textContent)).toEqual([
      "pricing-desk16:30New terms99+More than 99 unread messages",
      "Launch teamWedNeeds your Approval11 unread message",
      "Research BotKeep my week clear.",
    ]);
    expect(within(screen.getByRole("region", { name: "Pinned" })).getByRole("button").textContent).toBe(
      "Chief of Staff1 JanHi",
    );
  } finally {
    vi.useRealTimers();
  }
});

it("an open Approval is more important than Paused, and Paused than the last message", async () => {
  const lastMessage = { text: "Hello", at: NOW };
  server.bots = [BOT, { ...SPECIALIST, status: "paused" as never }];
  server.conversations = [summary("bot", "bot_2", { lastMessage })];
  const app = openApp("/desk");
  await screen.findByText("Paused");
  app.close();
  server.conversations = [summary("bot", "bot_2", { lastMessage, needsApproval: true })];
  openApp("/desk");
  await screen.findByText("Needs your Approval");
  expect(screen.queryByText("Paused")).toBeNull();
});

it("marks the open conversation as read up to its newest message, but not from a hidden tab", async () => {
  const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  const show = () => act(async () => void document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  try {
    await show();
    server.conversations = [
      summary("group", "grp_1", { lastMessage: { text: "Hi", at: "2026-12-11T09:20:00.000Z" }, unread: 2 }),
      summary("bot", "bot_2", { lastMessage: { text: "Hi", at: "2026-12-11T09:20:00.000Z" }, unread: 1 }),
    ];
    openApp("/groups/grp_1");
    await screen.findByText("Message m2");
    await screen.findByText("2 unread messages");
    expect(server.read).toEqual([]);
    hidden.mockReturnValue("visible");
    await show();
    await waitFor(() => expect(server.read).toEqual(["group grp_1 2026-12-11T09:20:00.000Z"]));
    expect(screen.queryByText("2 unread messages")).toBeNull();
    // The other conversation keeps its count.
    expect(screen.getByText("1 unread message")).toBeTruthy();
  } finally {
    hidden.mockRestore();
    await show();
  }
});

it("the Thread Panel and the Bot Panel never open together (#49)", async () => {
  openApp("/channels/pricing-desk?thread=cthr_1&panel=profile");
  expect(await screen.findByText("Thread")).toBeTruthy();
  expect(document.querySelectorAll('[data-slot="right-panel"]')).toHaveLength(1);
  expect(screen.queryByRole("tab", { name: "Policy" })).toBeNull();
});

describe("Delete Bot (#86)", () => {
  const withBots = (...bots: (typeof server.bots)[number][]) => {
    server.bots = bots;
    server.conversations = bots.map((b) => summary("bot", b.id));
  };
  const lists = {
    listRoutines: async () => ({ routines: [], triggers: [], agenda: [] }),
    activeWork: async () => [],
  };

  it("the Bot leaves the sidebar, its draft goes, and the User goes to the Chief of Staff", async () => {
    withBots(BOT, SPECIALIST);
    values.set("duckbot.draft.user.u_1.bot.research-bot", "An old draft");
    values.set("duckbot.draft.user.u_1.bot.research-bot-2", "Another Bot");
    const app = openApp("/chat/research-bot?panel=profile&delete=1", {
      ...lists,
      deleteBot: async () => {
        withBots(BOT);
        return { status: "deleted" };
      },
    });
    const dialog = await screen.findByRole("alertdialog", { name: "Delete Research Bot?" });
    const confirm = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Delete Bot" });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    // The Composer saves its text 150 ms after a change.
    await act(async () => {
      await new Promise((done) => setTimeout(done, 250));
    });
    await act(async () => void fireEvent.click(confirm));
    await waitFor(() => expect(app.path()).toBe("/chat/chief-of-staff"));
    expect(app.search()).toEqual({});
    await waitFor(() => expect(screen.queryByText("Research Bot")).toBeNull());
    expect(values.has("duckbot.draft.user.u_1.bot.research-bot")).toBe(false);
    expect(values.get("duckbot.draft.user.u_1.bot.research-bot-2")).toBe("Another Bot");
  });

  it("a deletion that is not complete stays visible, also when the list has no such Bot", async () => {
    withBots(BOT, SPECIALIST);
    const app = openApp("/chat/research-bot?panel=profile&delete=1", {
      ...lists,
      deleteBot: async () => {
        withBots(BOT);
        return { status: "deleting" };
      },
    });
    const dialog = await screen.findByRole("alertdialog", { name: "Delete Research Bot?" });
    const confirm = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Delete Bot" });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    await act(async () => void fireEvent.click(confirm));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("Some data is not deleted yet");
    await act(async () => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(screen.getByRole("alertdialog", { name: "Delete Research Bot?" })).toBeTruthy());
    expect(app.path()).toBe("/chat/research-bot");
    fireEvent.click(within(screen.getByRole("alertdialog")).getAllByRole("button", { name: "Close" })[0]!);
    await waitFor(() => expect(app.path()).toBe("/chat/chief-of-staff"));
  });

  it("another Surface removes the Bot from the sidebar and leaves its chat", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      withBots(BOT, SPECIALIST);
      const app = openApp("/chat/research-bot", lists);
      await waitFor(() => expect(screen.getAllByText("Research Bot").length).toBeGreaterThan(0));
      withBots(BOT);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(16_000);
      });
      await waitFor(() => expect(app.path()).toBe("/chat/chief-of-staff"));
      await waitFor(() => expect(screen.queryByText("Research Bot")).toBeNull());
    } finally {
      vi.useRealTimers();
    }
  });
});

it("the User Menu opens the tab Notifications", async () => {
  const app = openApp("/chat/research-bot");
  fireEvent.click(await screen.findByRole("button", { name: "Account menu" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Notifications" }));
  await waitFor(() => expect(app.search()).toEqual({ settings: "notifications" }));
});

it("keeps other rows while Bots load and retries only Bots after a failure", async () => {
  let fail!: () => void;
  const pending = new Promise<never>((_, reject) => {
    fail = () => reject(new Error("Offline"));
  });
  const listBots = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(server.bots);
  const listGroups = vi.fn(async () => [GROUP]);
  const listChannels = vi.fn(async () => [CHANNEL]);
  const listConversations = vi.fn(async () => server.bots.map((b) => summary("bot", b.id)));
  openApp("/desk", { listBots, listGroups, listChannels, listConversations });
  await screen.findByText("Launch team");
  expect(screen.getByText("pricing-desk")).toBeTruthy();
  expect(screen.getByLabelText("Loading Bots").querySelector('[data-slot="skeleton"]')).toBeTruthy();
  fail();
  const alert = await screen.findByText("Couldn’t load Bots.");
  expect(alert.closest('[role="alert"]')).toBeTruthy();
  expect(screen.getByText("Launch team")).toBeTruthy();
  expect(screen.getByText("pricing-desk")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again for Bots" }));
  await screen.findByText("Research Bot");
  expect(listBots).toHaveBeenCalledTimes(2);
  for (const request of [listGroups, listChannels, listConversations]) expect(request).toHaveBeenCalledOnce();
});

it("keeps saved Groups when the next refresh fails", async () => {
  const app = openApp("/desk");
  await screen.findByText("Launch team");
  server.groups = async () => {
    throw new Error("Offline");
  };
  await app.refresh();
  expect(screen.getByText("Launch team")).toBeTruthy();
  expect(screen.queryByText("Couldn’t load Groups.")).toBeNull();
});

describe("early page loads", () => {
  it("ignores ten quick visits and shares one messages request with the opened chat", async () => {
    server.bots = [
      BOT,
      ...Array.from({ length: 10 }, (_, i) => ({
        ...SPECIALIST,
        id: "bot_" + (i + 2),
        slug: "bot-" + i,
        name: "Bot " + i,
      })),
    ];
    server.conversations = [summary("bot", "bot_2", { unread: 1 })];
    let release!: () => void;
    const listMessages = vi.fn(
      () =>
        new Promise<[]>((resolve) => {
          release = () => resolve([]);
        }),
    );
    const listTurns = vi.fn(async () => []);
    const app = openApp("/desk", { listMessages, listTurns });
    const recent = await screen.findByRole("region", { name: "Recent" });
    await within(recent).findByText("Bot 9");
    const bots = Array.from(recent.querySelectorAll('button[data-kind="bot"]'));
    expect(bots).toHaveLength(10);
    for (const bot of bots) {
      fireEvent.pointerEnter(bot);
      fireEvent.pointerLeave(bot);
      fireEvent.focus(bot);
      fireEvent.blur(bot);
    }
    await act(() => new Promise((resolve) => setTimeout(resolve, 250)));
    expect(listMessages).not.toHaveBeenCalled();
    const target = within(recent).getByText("Bot 0");
    fireEvent.pointerDown(target, { button: 0 });
    expect(listMessages).toHaveBeenCalledTimes(1);
    expect(listTurns).not.toHaveBeenCalled();
    expect(server.read).toEqual([]);
    expect(app.path()).toBe("/desk");
    fireEvent.click(target);
    await waitFor(() => expect(listTurns).toHaveBeenCalledTimes(1));
    expect(app.path()).toBe("/chat/bot-0");
    await act(async () => release());
    expect(listMessages).toHaveBeenCalledTimes(1);
  });

  it.each(["focus", "pointerEnter"] as const)("starts on sustained %s and reuses fresh data", async (action) => {
    const listMessages = vi.fn(async () => []);
    openApp("/desk", { listMessages });
    const target = await screen.findByText("Research Bot");
    fireEvent[action](target.closest("button")!);
    await waitFor(() => expect(listMessages).toHaveBeenCalledTimes(1));
    fireEvent.pointerDown(target);
    expect(listMessages).toHaveBeenCalledTimes(1);
    expect(server.read).toEqual([]);
  });

  it("does not load on a data-saving connection", async () => {
    const listMessages = vi.fn(async () => []);
    Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } });
    try {
      openApp("/desk", { listMessages });
      fireEvent.pointerDown(await screen.findByText("Research Bot"));
      expect(listMessages).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(navigator, "connection");
    }
  });

  it("tries again on open after a failed early load", async () => {
    const listMessages = vi.fn(async () => []).mockRejectedValueOnce(new Error("offline"));
    openApp("/desk", { listMessages });
    const target = await screen.findByText("Research Bot");
    await act(async () => void fireEvent.pointerDown(target));
    expect(listMessages).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("offline")).toBeNull();
    fireEvent.click(target);
    await waitFor(() => expect(listMessages).toHaveBeenCalledTimes(2));
  });
});

it("uses at most six reads from Desk to a Bot and asks for suggestions only when needed", async () => {
  const calls: string[] = [];
  const read =
    <T,>(name: string, result: T) =>
    async () => {
      calls.push(name);
      return result;
    };
  openApp("/desk", {
    me: async () => ({ user: USER, bots: server.bots, hasModelKey: true, onboardingDone: true }),
    listMessages: read("messages", []),
    listTurns: read("turns", []),
    getBotSettings: read("settings", { brain: {} }),
    listApprovals: read("approvals", []),
    listCodingRuns: read("coding", { runs: [] }),
    getModelSlots: read("models", { main: null, backup: null, background: null }),
    getOnboarding: read("onboarding", { step: "done" }),
    suggestions: read("suggestions", [{ kind: "bot", label: "Chief of Staff", id: "chief-of-staff", available: true }]),
  });
  const bot = await screen.findByText("Research Bot");
  fireEvent.pointerDown(bot);
  fireEvent.click(bot);
  await waitFor(() => expect(document.querySelector(".tiptap")).toBeTruthy());
  expect(calls.sort()).toEqual(["approvals", "coding", "messages", "models", "settings", "turns"]);
  const editor = document.querySelector<HTMLElement & { editor: { commands: { insertContent(value: string): void } } }>(
    ".tiptap",
  )!;
  await act(async () => editor.editor.commands.insertContent("@"));
  expect(await screen.findByRole("option", { name: /Chief of Staff/ })).toBeTruthy();
  expect(calls.filter((call) => call === "suggestions")).toHaveLength(1);
});

it.each(["Tasks", "Routines"] as const)("starts only the %s list on a press", async (page) => {
  const listTasks = vi.fn(async () => []);
  const listRoutines = vi.fn(async () => ({ routines: [], agenda: [], triggers: [] }));
  const app = openApp("/desk", { listTasks, listRoutines });
  const button = await row(page);
  await act(async () => void fireEvent.pointerDown(button));
  expect(app.path()).toBe("/desk");
  expect(listTasks).toHaveBeenCalledTimes(page === "Tasks" ? 1 : 0);
  expect(listRoutines).toHaveBeenCalledTimes(page === "Routines" ? 1 : 0);
});
