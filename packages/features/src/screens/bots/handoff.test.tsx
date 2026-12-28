// @vitest-environment jsdom
import type { ChannelPost, ChannelState, Delegation, GroupState, ThreadDetail } from "@duckbot/domain";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { RouteFrame } from "../../app/route-frame";
import { NavigationProvider } from "../../navigation";
import { ChannelScreen } from "../channels/channel-screen";
import { GroupScreen } from "../groups/group-screen";
import { BOT, NOW, Providers, USER, fakeClient, fakeStorage, stubDom } from "../settings/test-utils";

vi.mock("../../app/app-page", () => ({
  AppPage: ({ rightPanel, children }: Record<"rightPanel" | "children", ReactNode>) => (
    <>
      <main>{children}</main>
      <aside>{rightPanel}</aside>
    </>
  ),
}));

beforeAll(() => {
  stubDom();
  document.elementFromPoint = () => null;
});
afterEach(cleanup);

const BOTS = [
  { ...BOT, character: "chief-of-staff" as const, tint: "chief-of-staff" as const },
  {
    ...BOT,
    id: "bot_2",
    slug: "research-bot",
    name: "Research Bot",
    character: "research-bot" as const,
    tint: "research-bot" as const,
  },
  { ...BOT, id: "bot_3", slug: "my-bot", name: "My Bot", character: "research-bot" as const, tint: "blue" as const },
];
const MEMBERS = BOTS.map(({ id, slug, name, character }) => ({ id, slug, name, character, description: "" }));
const started = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
const post = (id: string, botId: string): ChannelPost => ({
  id,
  channelId: "chn_1",
  threadId: "cthr_1",
  author: { kind: "bot", botId },
  markdown: `Text of ${botId}`,
  attachments: [],
  cards: [],
  createdAt: NOW,
});
const handoff = (threadId: string, extra: Partial<Delegation> = {}): Delegation => ({
  id: "d1",
  kind: "task",
  fromBotId: BOT.id,
  toBotId: "bot_2",
  toName: "Research Bot",
  task: "Compare the prices\nof three plans",
  hop: 1,
  chain: [BOT.id],
  status: "working",
  refusal: null,
  threadId,
  traceRunId: "dlg_d1",
  remoteRunId: "run_1",
  createdAt: started(124),
  endedAt: null,
  ...extra,
});

let open: Delegation[];
const delegationAction = vi.fn();
beforeEach(() => {
  open = [];
  delegationAction.mockReset();
});

function show(path: string, search: Record<string, string> = {}, working: GroupState["working"] = [], next?: string[]) {
  const replies = { replyCount: 1, replierIds: ["bot_3"], lastReplyAt: NOW };
  const base = { name: "launch", archived: false, createdAt: NOW };
  const channel = {
    ...base,
    id: "chn_1",
    slug: "launch",
    description: "",
    members: MEMBERS.map((m) => ({ ...m, subscriptions: [] })),
  };
  const thread = { id: "cthr_1", labels: {}, opening: post("p1", "bot_2"), replies, createdAt: NOW };
  const client = fakeClient({
    me: async () => ({ user: { ...USER, timezone: "UTC" }, bots: BOTS }),
    listBots: async () => BOTS,
    listGroups: async () => [],
    listChannels: async () => [channel],
    listDelegations: async (bot: string) => (bot === BOT.slug ? open : []),
    delegationAction,
    groupState: async (): Promise<GroupState> => ({
      group: { ...base, id: "grp_1", members: MEMBERS, leadBotId: BOT.id, responderMode: "lead", roundLimit: 6 },
      messages: ["bot_1", "bot_3", "bot_gone"].map((botId) => ({
        id: `m_${botId}`,
        groupId: "grp_1",
        author: { kind: "bot", botId, ...(botId === "bot_gone" ? { name: "Old Bot" } : {}) },
        text: `Text of ${botId}`,
        attachments: [],
        kind: "normal",
        cards: [],
        chips: [],
        createdAt: NOW,
      })),
      round: { count: 1, limit: 6 },
      roundLimitReached: false,
      working,
      ...(next ? { next } : {}),
    }),
    channelState: async (): Promise<ChannelState> => ({ channel, threads: [thread], working: [] }),
    getThread: async (): Promise<ThreadDetail> => ({
      thread,
      replies: [post("p2", "bot_3")],
      roundLimitReached: false,
      working: [],
    }),
  } as unknown as Parameters<typeof fakeClient>[0]);
  const group = path.startsWith("/groups");
  const route = group
    ? { path: "/groups/$group", component: GroupScreen, access: "user" as const }
    : { path: "/channels/$channel", component: ChannelScreen, access: "user" as const };
  render(
    <Providers client={client}>
      <NavigationProvider value={{ pathname: path, search, hash: "", navigate: vi.fn(), back: vi.fn() }}>
        <FeaturesRoot config={{ storage: fakeStorage(new Map()) }}>
          <RouteFrame route={route} />
        </FeaturesRoot>
      </NavigationProvider>
    </Providers>,
  );
}
const bubbles = (botId: string) =>
  screen.getAllByText(`Text of ${botId}`).map((e) => e.closest('[data-slot="bubble"]')!.className);
/** The text of the progress rows. A loading spinner is a `status` too, but it has no text. */
const seesRow = (text: RegExp) =>
  waitFor(() =>
    expect(screen.getAllByRole("status").map((e) => e.textContent)).toContainEqual(expect.stringMatching(text)),
  );
const menu = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Handoff options for Research Bot" }));
  await screen.findByRole("menu");
};

it("each Bot has its saved tint and its name in a Group, a Channel, and a Thread", async () => {
  show("/groups/grp_1");
  await waitFor(() => expect(bubbles("bot_3")).toEqual([expect.stringContaining("bg-tint-blue")]));
  expect(bubbles("bot_1")[0]).toContain("bg-tint-chief-of-staff");
  // A deleted Bot has no tint, but its name stays.
  expect(bubbles("bot_gone")[0]).not.toContain("bg-tint");
  for (const name of ["Chief of Staff", "My Bot", "Old Bot"]) expect(screen.getByText(name)).toBeTruthy();
  cleanup();
  show("/channels/launch", { thread: "cthr_1" });
  await waitFor(() => expect(bubbles("bot_3")).toEqual([expect.stringContaining("bg-tint-blue")]));
  // The opening message is in the Channel and in the Thread Panel.
  expect(bubbles("bot_2")).toEqual(Array(2).fill(expect.stringContaining("bg-tint-research-bot")));
});

it("shows the working Bot, its step, the time, and the next Bot", async () => {
  const work = { botId: "bot_1", runId: "r1", status: "working" as const, startedAt: started(64) };
  show("/groups/grp_1", {}, [{ ...work, step: "Handing the task to Research Bot" }], ["bot_2", "bot_3"]);
  await seesRow(/^Chief of Staff ·Handing the task to Research Bot · 1m [45]s$/);
  expect(screen.getByText("Next: Research Bot, My Bot")).toBeTruthy();
});

it.each([
  ["Group", "/groups/grp_1", {}, "group:grp_1"],
  ["Thread", "/channels/launch", { thread: "cthr_1" }, "channel:chn_1:cthr_1"],
] as const)("a %s shows its own open Handoffs only", async (_kind, path, search, threadId) => {
  open = [
    handoff(threadId),
    handoff("main", { id: "d2", toName: "Direct Bot" }),
    handoff(threadId, { id: "d3", toName: "Done Bot", status: "done" }),
  ];
  show(path, search);
  await seesRow(/^Chief of Staff → Research Bot ·Compare the prices · 2m [4-6]s$/);
  expect(screen.queryByText(/Direct Bot|Done Bot/)).toBeNull();
});

it("Pause sends one request, and a second click cannot send another one", async () => {
  let answer!: (value: unknown) => void;
  delegationAction.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  open = [handoff("group:grp_1")];
  show("/groups/grp_1");
  await menu();
  expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Pause", "Reassign"]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Pause" }));
  expect((await screen.findByRole("status")).textContent).toContain("Pausing…");
  const trigger = screen.getByRole<HTMLButtonElement>("button", { name: "Handoff options for Research Bot" });
  expect(trigger.disabled || trigger.getAttribute("aria-disabled") === "true").toBe(true);
  expect(delegationAction.mock.calls).toEqual([[BOT.slug, "d1", { action: "pause" }]]);
  open = [];
  await act(async () => answer({ delegation: null, result: null }));
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
});

it("Reassign lists the other Bots and loads the state again after an error", async () => {
  delegationAction.mockImplementation(async () => {
    open = [];
    throw new Error("This handoff already ended.");
  });
  open = [handoff("group:grp_1")];
  show("/groups/grp_1");
  await menu();
  fireEvent.click(screen.getByRole("menuitem", { name: "Reassign" }));
  // Not the Bot that has the work, and not the Bot that handed it over.
  const other = await screen.findByRole("menuitem", { name: "My Bot" });
  expect(screen.queryByRole("menuitem", { name: /Research Bot|Chief of Staff/ })).toBeNull();
  fireEvent.click(other);
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  expect(delegationAction.mock.calls).toEqual([[BOT.slug, "d1", { action: "reassign", bot: "my-bot" }]]);
});
