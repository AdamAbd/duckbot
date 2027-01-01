// @vitest-environment jsdom
import type {
  ChannelPost,
  ChannelState,
  GroupMessage,
  GroupState,
  PictureView,
  SurfaceReaction,
  ThreadDetail,
  TurnState,
} from "@duckbot/domain";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { RouteFrame } from "../../app/route-frame";
import { NavigationProvider } from "../../navigation";
import { ChannelScreen } from "../channels/channel-screen";
import { GroupScreen } from "../groups/group-screen";
import { BOT, NOW, Providers, USER, fakeClient, fakeStorage, stubDom } from "../settings/test-utils";

vi.mock("../../app/app-page", () => ({
  AppPage: ({ composer, rightPanel, children }: Record<"composer" | "rightPanel" | "children", ReactNode>) => (
    <>
      <main>{children}</main>
      <footer data-testid="composer">{composer}</footer>
      <aside data-testid="thread">{rightPanel}</aside>
    </>
  ),
}));

vi.setConfig({ testTimeout: 20_000 });
const scrolled = vi.fn();
beforeAll(() => {
  stubDom();
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  Range.prototype.getClientRects = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as never;
  document.elementFromPoint = () => null;
  HTMLElement.prototype.scrollIntoView = scrolled;
  const { collapseToEnd } = Selection.prototype;
  Selection.prototype.collapseToEnd = function (this: Selection) {
    if (this.rangeCount > 0) collapseToEnd.call(this);
  };
});
afterEach(() => {
  cleanup();
  scrolled.mockReset();
});

const MEMBER = { id: BOT.id, slug: BOT.slug, name: BOT.name, character: "chief-of-staff" as const, description: "" };
const fromBot = { author: { kind: "bot" as const, botId: BOT.id } };
const fromUser = { author: { kind: "user" as const } };
const base = { attachments: [], cards: [], createdAt: NOW };
const QUOTE = { messageId: "m_bot", author: "bot", kind: "message", text: "The price is 12.", botId: BOT.id } as const;

const TURN = {
  runId: "run_1",
  threadId: "group:grp_1",
  origin: "group",
  status: "done",
  step: null,
  failedSteps: 0,
  parentRunId: null,
  assistantMessageId: "a1",
  startedAt: NOW,
  endedAt: NOW,
  steps: [
    {
      id: "s1",
      runId: "run_1",
      kind: "tool",
      label: "Read the price list",
      status: "done",
      input: '{"file":"prices.csv"}',
      startedAt: NOW,
      endedAt: NOW,
    },
  ],
} as unknown as TurnState;

const PICTURE: PictureView = {
  id: "pic_1",
  state: "failed",
  width: 3,
  height: 2,
  vendor: "openai",
  edit: false,
  message: "The service did not answer.",
  attempt: 1,
};

interface Setup {
  removed?: boolean;
  paged?: boolean;
  archived?: boolean;
  thread?: string;
  advancedMode?: boolean;
}
function setup(
  place: "group" | "channel",
  { archived = false, thread, advancedMode = false, paged = false, removed = false }: Setup = {},
) {
  const group = {
    id: "grp_1",
    name: "Launch team",
    members: removed ? [] : [MEMBER],
    ...(removed ? { formerMembers: [MEMBER] } : {}),
    leadBotId: BOT.id,
    responderMode: "lead" as const,
    roundLimit: 6,
    archived,
    createdAt: NOW,
  };
  const channel = {
    id: "chn_1",
    slug: "prices",
    name: "prices",
    description: "",
    members: removed ? [] : [{ ...MEMBER, subscriptions: [] }],
    ...(removed ? { formerMembers: [MEMBER] } : {}),
    archived,
    createdAt: NOW,
  };
  const message = (id: string, text: string, more: Partial<GroupMessage>): GroupMessage => ({
    ...base,
    ...fromUser,
    id,
    groupId: "grp_1",
    text,
    kind: "normal",
    chips: [],
    ...more,
  });
  const post = (id: string, markdown: string, more: Partial<ChannelPost>): ChannelPost => ({
    ...base,
    ...fromUser,
    id,
    channelId: "chn_1",
    threadId: "cthr_1",
    markdown,
    ...more,
  });
  const saved = {
    reactions: [
      { author: "bot", emoji: "👍", botId: "bot_2", name: "Scout" },
      { author: "bot", emoji: "👍", botId: BOT.id },
    ] as SurfaceReaction[],
  };
  const messages = () => [
    message("m_bot", "The price is 12.\n\nTell me more.", { ...fromBot, stepsOf: "run_1", ...saved }),
    message("m_user", "Is that right?", { quote: QUOTE }),
    message("m_pic", "Here is the poster.", { ...fromBot, pictures: [PICTURE] }),
    message("m_closed", "", fromBot),
    message("m_old", "And this?", { quote: { ...QUOTE, messageId: "gone", text: "An old line" } }),
  ];
  const opening = post("p_open", "New prices", {});
  const replies = () => [
    post("m_bot", "The price is 12.\n\nTell me more.", { ...fromBot, stepsOf: "run_1", ...saved }),
    post("m_pic", "Here is the poster.", { ...fromBot, pictures: [PICTURE] }),
    post("m_closed", "", fromBot),
    post("m_user", "Is that right?", { quote: { ...QUOTE, messageId: "p_open", author: "user", text: "New prices" } }),
  ];
  const summary = { replyCount: 2, replierIds: [BOT.id], lastReplyAt: NOW };
  const threadView = { id: "cthr_1", labels: {}, opening, replies: summary, createdAt: NOW };
  const react = vi.fn(async (_place: string, messageId: string, emoji: string | null) => {
    const others = saved.reactions.filter((x) => x.author === "bot");
    saved.reactions = [...others, ...(emoji ? [{ author: "user" as const, emoji }] : [])];
    return { messageId, reactions: saved.reactions };
  });
  const methods = {
    me: async () => ({ user: { ...USER, timezone: "UTC", advancedMode }, bots: [BOT] }),
    listBots: async () => [BOT],
    listGroups: async () => [group],
    listChannels: async () => [channel],
    groupState: async (): Promise<GroupState> => ({
      group,
      messages: messages().map((m, i) => (paged ? { ...m, seq: i + 80, hasOlder: i === 0 } : m)),
      round: { count: 0, limit: 6 },
      roundLimitReached: false,
      working: [],
    }),
    groupPage: vi.fn(async () => ({
      messages: [message("gone", "Found the original", { seq: 10, hasOlder: true, hasNewer: true })],
    })),
    channelState: async (): Promise<ChannelState> => ({ channel, threads: [threadView], working: [] }),
    getThread: async (): Promise<ThreadDetail> => ({
      thread: threadView,
      replies: replies(),
      roundLimitReached: false,
      working: [],
    }),
    setGroupReaction: react,
    setChannelReaction: react,
    listRunTurns: vi.fn(async () => [TURN]),
    postGroupMessage: vi.fn(async () => ({ ok: true })),
    postReply: vi.fn(async () => ({ ok: true })),
    makePictureAgain: vi.fn(async () => PICTURE),
  };
  const storage = fakeStorage(new Map());
  function App() {
    const [search, setSearch] = useState<Record<string, string>>(thread ? { thread } : {});
    const route =
      place === "group"
        ? { path: "/groups/$group", component: GroupScreen, access: "user" as const }
        : { path: "/channels/$channel", component: ChannelScreen, access: "user" as const };
    return (
      <NavigationProvider
        value={{
          pathname: place === "group" ? "/groups/grp_1" : "/channels/prices",
          search,
          hash: "",
          navigate: (to: unknown) => {
            const next = (to as { search?: Record<string, string | undefined> }).search ?? {};
            setSearch(Object.fromEntries(Object.entries(next).filter((e): e is [string, string] => Boolean(e[1]))));
          },
          back: () => {},
        }}
      >
        <RouteFrame route={route} />
      </NavigationProvider>
    );
  }
  render(
    <Providers client={fakeClient(methods as unknown as Parameters<typeof fakeClient>[0])}>
      <FeaturesRoot config={{ storage }}>
        <App />
      </FeaturesRoot>
    </Providers>,
  );
  const area = () => (place === "group" || !thread ? screen.getByRole("main") : screen.getByTestId("thread"));
  const composer = () => screen.getByTestId(place === "group" ? "composer" : "thread");
  const actionsOf = async (text: string) => {
    await screen.findByRole("main");
    const found = await within(area()).findByText(text, { selector: '[data-slot="bot-markdown"] *' });
    return found.closest<HTMLElement>('[data-slot="message-actions"]')!;
  };
  return {
    methods,
    react,
    area,
    composer,
    actionsOf,
    key: async (text: string, key: string) => {
      const target = await actionsOf(text);
      await act(async () => void fireEvent.keyDown(target, { key }));
    },
    /** The names in the bar and in the More menu. */
    menu: async (text: string) => {
      const target = await actionsOf(text);
      fireEvent.pointerMove(target);
      const bar = within(target)
        .getAllByRole("button")
        .flatMap((b) => b.getAttribute("aria-label") ?? []);
      fireEvent.click(within(target).getByRole("button", { name: "More actions" }));
      const rows = (await screen.findAllByRole("menuitem")).map((row) => row.textContent);
      return { bar: bar.filter((name) => !name.includes("reacted")), rows };
    },
    quote: () => composer().querySelector('[data-slot="composer"] [data-slot="quote"] .truncate')?.textContent,
    editor: () => composer().querySelector<HTMLElement>(".tiptap")!,
  };
}

const PLACES = [
  ["Group", "group", undefined],
  ["Thread", "channel", "cthr_1"],
] as const;

describe.each(PLACES)("Message Actions in a %s (#52)", (_name, place, thread) => {
  const open = (more: Setup = {}) => setup(place, { ...more, ...(thread ? { thread } : {}) });

  it("shows the former author in a Quote after removal", async () => {
    const t = open({ removed: true });
    await t.key("The price is 12.", "r");
    await waitFor(() => expect(t.quote()).toBe(BOT.name + ": The price is 12."));
  });
  it("has the bar and the menu, without Retry and Edit", async () => {
    const t = open();
    await t.actionsOf("The price is 12.");
    expect((await t.menu("The price is 12.")).rows).toEqual(["Copy this part", "Show steps"]);
    cleanup();
    const again = open();
    expect(await again.menu("Is that right?")).toEqual({
      bar: ["React", "Reply", "Copy", "More actions"],
      rows: ["Copy this part"],
    });
  });

  it("shows the pictures of a Bot, and one press starts the Bot that made them (#220)", async () => {
    const t = open();
    await t.actionsOf("Here is the poster.");
    expect(within(t.area()).getByText("The image was not made")).toBeTruthy();
    // The card of a message without text is closed, so its author does not show alone.
    expect(t.area().querySelectorAll('[data-sender="bot"]')).toHaveLength(3);
    await act(async () => void fireEvent.click(within(t.area()).getByRole("button", { name: "Try again" })));
    expect(t.methods.makePictureAgain).toHaveBeenCalledExactlyOnceWith(BOT.slug, "pic_1", 1);
    cleanup();
    const archived = open({ archived: true });
    await archived.actionsOf("Here is the poster.");
    expect(within(archived.area()).queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("stacks the reactions, and the User can add and remove one", async () => {
    const t = open();
    await t.actionsOf("The price is 12.");
    expect(within(t.area()).getByRole("img", { name: `Scout and ${BOT.name} reacted 👍` }).textContent).toBe("👍2");
    await t.key("The price is 12.", "e");
    // The reaction must not disappear between the answer of the server and the new list.
    const shown: boolean[] = [];
    const watch = new MutationObserver(() => shown.push(t.area().querySelector('[aria-label^="You, Scout"]') !== null));
    watch.observe(document.body, { subtree: true, childList: true, attributes: true });
    await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "React 👍" })));
    await act(() => new Promise((done) => setTimeout(done, 50)));
    watch.disconnect();
    expect(shown.slice(shown.indexOf(true))).not.toContain(false);
    expect(shown).toContain(true);
    expect(t.react).toHaveBeenCalledExactlyOnceWith(place === "group" ? "grp_1" : "prices", "m_bot", "👍");
    const mine = within(t.area()).getByRole("button", {
      name: `You, Scout and ${BOT.name} reacted 👍. Remove`,
      hidden: true,
    });
    expect(mine.textContent).toBe("👍3");
    expect(mine.className).toContain("border-foreground");
    await act(async () => void fireEvent.click(mine));
    expect(t.react).toHaveBeenLastCalledWith(expect.any(String), "m_bot", null);
    await waitFor(() =>
      expect(
        within(t.area()).getByRole("img", { name: `Scout and ${BOT.name} reacted 👍`, hidden: true }),
      ).toBeTruthy(),
    );
  });

  it("R quotes with the author, and the Quote goes out with the message", async () => {
    const t = open();
    await t.key("The price is 12.", "r");
    await waitFor(() => expect(t.quote()).toBe(`${BOT.name}: The price is 12.`));
    const editor = t.editor() as HTMLElement & { editor: { commands: { insertContent(text: string): boolean } } };
    act(() => void editor.editor.commands.insertContent("Why?"));
    await act(async () => void fireEvent.click(within(t.composer()).getByRole("button", { name: "Send" })));
    const quote = expect.objectContaining({ messageId: "m_bot", author: "bot", text: "The price is 12." });
    if (place === "group")
      expect(t.methods.postGroupMessage).toHaveBeenCalledWith("grp_1", "Why?", expect.any(String), undefined, quote);
    else
      expect(t.methods.postReply).toHaveBeenCalledWith(
        "prices",
        "cthr_1",
        expect.objectContaining({ markdown: "Why?", quote }),
      );
    expect(t.quote()).toBeUndefined();
  });

  it("Show steps opens the steps of that Run, and Hide steps closes them", async () => {
    const t = open();
    expect((await t.menu("The price is 12.")).rows).toContain("Show steps");
    expect(t.methods.listRunTurns).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("menuitem", { name: "Show steps" }));
    expect(await within(t.area()).findByText("Read the price list")).toBeTruthy();
    expect(t.methods.listRunTurns).toHaveBeenCalledExactlyOnceWith(BOT.slug, "run_1");
    expect((await t.menu("The price is 12.")).rows).toContain("Hide steps");
    fireEvent.click(screen.getByRole("menuitem", { name: "Hide steps" }));
    await waitFor(() => expect(within(t.area()).queryByText("Read the price list")).toBeNull());
  });

  it.each([false, true])("Advanced Mode of the account decides if a step opens (%s)", async (advancedMode) => {
    const t = open({ advancedMode });
    await t.menu("The price is 12.");
    fireEvent.click(screen.getByRole("menuitem", { name: "Show steps" }));
    const step = await within(t.area()).findByText("Read the price list");
    expect(step.closest("button") !== null).toBe(advancedMode);
  });

  it("the arrow up in an empty Composer opens no old message", async () => {
    const t = open();
    await t.actionsOf("Is that right?");
    await waitFor(() => expect(t.editor()).toBeTruthy());
    fireEvent.keyDown(t.editor(), { key: "ArrowUp" });
    expect(t.editor().textContent).toBe("");
  });

  it("is read-only when it is archived", async () => {
    const t = open({ archived: true });
    expect(await t.menu("The price is 12.")).toEqual({
      bar: ["Copy", "More actions"],
      rows: ["Copy this part", "Show steps"],
    });
    expect(within(t.area()).getByRole("img", { name: /reacted 👍/, hidden: true })).toBeTruthy();
  });
});

it("a Quote in a Group is a link only when its message is there", async () => {
  const t = setup("group");
  await t.actionsOf("And this?");
  expect(within(t.area()).getByRole("button", { name: /Reply to\s*Chief of Staff:\s*The price is 12\./ })).toBeTruthy();
  expect(within(t.area()).queryByRole("button", { name: /An old line/ })).toBeNull();
});

it("a Quote in a Thread goes to the opening message", async () => {
  const t = setup("channel", { thread: "cthr_1" });
  await t.actionsOf("Is that right?");
  fireEvent.click(within(t.area()).getByRole("button", { name: /Reply to\s*You:\s*New prices/ }));
  expect(scrolled.mock.contexts[0]).toMatchObject({ id: "thread-p_open" });
});

it("Reply on an opening message of a Channel opens its Thread with the Quote", async () => {
  const t = setup("channel");
  await t.key("New prices", "r");
  await waitFor(() => expect(t.quote()).toBe("You: New prices"));
  // The Thread is open now: a second Reply changes the Quote there.
  await act(async () => void fireEvent.click(within(t.composer()).getByRole("button", { name: "Remove quote" })));
  expect(t.quote()).toBeUndefined();
  await t.key("New prices", "r");
  expect(t.quote()).toBe("You: New prices");
});

it("opens an older Group Quote and returns to the latest page", async () => {
  const t = setup("group", { paged: true });
  await t.actionsOf("And this?");
  fireEvent.click(within(t.area()).getByRole("button", { name: /An old line/ }));
  await t.actionsOf("Found the original");
  expect(t.methods.groupPage).toHaveBeenCalledExactlyOnceWith("grp_1", "around:gone");
  fireEvent.click(screen.getByRole("button", { name: "Return to latest" }));
  await t.actionsOf("And this?");
});
