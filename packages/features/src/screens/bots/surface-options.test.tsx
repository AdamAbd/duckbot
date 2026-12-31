// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import type { ChannelState, GroupState } from "@duckbot/domain";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { RouteFrame } from "../../app/route-frame";
import { NavigationProvider } from "../../navigation";
import { ChannelScreen } from "../channels/channel-screen";
import { GroupScreen } from "../groups/group-screen";
import { BOT, NOW, Providers, USER, fakeClient, fakeStorage, stubDom } from "../settings/test-utils";

vi.mock("../../app/app-page", () => ({
  AppPage: ({ topBar, composer, children }: Record<"topBar" | "composer" | "children", ReactNode>) => (
    <>
      <header>{topBar}</header>
      <main>{children}</main>
      <footer>{composer}</footer>
    </>
  ),
}));

beforeAll(stubDom);

const MEMBER = { id: BOT.id, slug: BOT.slug, name: BOT.name, character: "chief-of-staff" as const, description: "" };
const refused = () => Promise.reject(new ApiError(409, "conflict", "The server refused it"));

function fakeServer() {
  let group = {
    id: "grp_1",
    name: "Launch team",
    members: [MEMBER],
    leadBotId: BOT.id,
    responderMode: "lead" as GroupState["group"]["responderMode"],
    roundLimit: 6,
    archived: false,
    createdAt: NOW,
  };
  let channel = {
    id: "chn_1",
    slug: "pricing-desk",
    name: "pricing-desk",
    description: "",
    members: [{ ...MEMBER, subscriptions: [] }],
    archived: false,
    createdAt: NOW,
  };
  return {
    me: vi.fn(async () => ({ user: { ...USER, timezone: "UTC" }, bots: [BOT] })),
    listBots: vi.fn(async () => [BOT]),
    listGroups: vi.fn(async () => [group]),
    listChannels: vi.fn(async () => [channel]),
    groupState: vi.fn(async (): Promise<GroupState> => ({
      group,
      messages: [],
      round: { count: 6, limit: 6 },
      roundLimitReached: true,
      working: [],
    })),
    channelState: vi.fn(async (): Promise<ChannelState> => ({ channel, threads: [], working: [] })),
    updateGroup: vi.fn(async (_id: string, change: object) => (group = { ...group, ...change })),
    updateChannel: vi.fn(async (_slug: string, change: object) => (channel = { ...channel, ...change })),
    deleteGroup: vi.fn(async () => ({ ok: true })),
    deleteChannel: vi.fn(async () => ({ ok: true })),
  };
}

const PLACES = {
  Group: {
    path: "/groups/grp_1",
    route: "/groups/$group",
    component: GroupScreen,
    update: "updateGroup",
    remove: "deleteGroup",
    address: "grp_1",
    name: "Launch team",
  },
  Channel: {
    path: "/channels/pricing-desk",
    route: "/channels/$channel",
    component: ChannelScreen,
    update: "updateChannel",
    remove: "deleteChannel",
    address: "pricing-desk",
    name: "pricing-desk",
  },
} as const;
type Kind = keyof typeof PLACES;
const KINDS = ["Group", "Channel"] as const;

const navigate = vi.fn();
let server: ReturnType<typeof fakeServer>;

async function openMenu(kind: Kind) {
  const { path, route, component } = PLACES[kind];
  render(
    <Providers client={fakeClient(server as unknown as Parameters<typeof fakeClient>[0])}>
      <NavigationProvider value={{ pathname: path, search: {}, hash: "", navigate, back: vi.fn() }}>
        <FeaturesRoot config={{ storage: fakeStorage(new Map()) }}>
          <RouteFrame route={{ path: route, component, access: "user" }} />
        </FeaturesRoot>
      </NavigationProvider>
    </Providers>,
  );
  await reopen(kind);
}
async function reopen(kind: Kind) {
  fireEvent.click(await screen.findByRole("button", { name: `${kind} options` }));
  await screen.findByRole("menu");
}
const pick = async (name: string) => fireEvent.click(await screen.findByRole("menuitem", { name }));
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

beforeEach(() => {
  server = fakeServer();
  navigate.mockReset();
});
afterEach(cleanup);

it.each([
  ["Group", ["Rename", "Who replies", "Archive", "Delete"]],
  ["Channel", ["Rename", "Archive", "Delete"]],
] as const)("the menu of a %s has its own options", async (kind, items) => {
  await openMenu(kind);
  expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(items);
});

describe.each(KINDS)("Rename and Delete (%s)", (kind) => {
  const { update, remove, address, name } = PLACES[kind];

  it("Cancel in Rename changes nothing", async () => {
    await openMenu(kind);
    await pick("Rename");
    fireEvent.change(await screen.findByLabelText(`${kind} name`), { target: { value: "Other" } });
    press("Cancel");
    await closed();
    expect(server[update]).not.toHaveBeenCalled();
    await reopen(kind);
    await pick("Rename");
    expect((await screen.findByLabelText<HTMLInputElement>(`${kind} name`)).value).toBe(name);
  });

  it("a failed Rename shows the error, and a second try saves the name", async () => {
    server[update].mockImplementationOnce(refused);
    await openMenu(kind);
    await pick("Rename");
    fireEvent.change(await screen.findByLabelText(`${kind} name`), { target: { value: "price-team" } });
    press("Save");
    expect(await within(screen.getByRole("dialog")).findByText("The server refused it")).toBeTruthy();
    press("Save");
    await closed();
    expect(server[update]).toHaveBeenLastCalledWith(address, { name: "price-team" });
    await waitFor(() => expect(document.querySelector("header")?.textContent).toContain("price-team"));
    expect(navigate).not.toHaveBeenCalled();
  });

  it("Cancel in Delete changes nothing", async () => {
    await openMenu(kind);
    await pick("Delete");
    await screen.findByText(new RegExp(`This action removes the ${kind} and its conversation`));
    press("Cancel");
    await waitFor(() => expect(screen.queryByText(/This action removes/)).toBeNull());
    expect(server[remove]).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("a failed Delete shows the error in the dialog and stays on the page", async () => {
    server[remove].mockImplementationOnce(refused);
    await openMenu(kind);
    await pick("Delete");
    fireEvent.click(await screen.findByRole("button", { name: /^Delete/ }));
    expect(await screen.findByText("The server refused it")).toBeTruthy();
    expect(screen.getByText(/This action removes/)).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("Archive replaces the Composer, and the menu then has Unarchive", async () => {
    await openMenu(kind);
    await pick("Archive");
    expect(await screen.findByText(/is archived\.$/)).toBeTruthy();
    expect(server[update]).toHaveBeenLastCalledWith(address, { archived: true });
    expect(screen.queryByText("Round limit reached")).toBeNull();
    await reopen(kind);
    expect(screen.queryByRole("menuitem", { name: "Archive" })).toBeNull();
    await pick("Unarchive");
    await waitFor(() => expect(screen.queryByText(/is archived\.$/)).toBeNull());
    expect(server[update]).toHaveBeenLastCalledWith(address, { archived: false });
  });
});

it("keeps earlier round notices and shows the active limit only on its card", async () => {
  const state = await server.groupState();
  const notice = {
    groupId: "grp_1",
    author: { kind: "system" as const },
    text: "Round limit reached",
    attachments: [],
    kind: "notice" as const,
    cards: [{ type: "round-limit" as const }],
    chips: [],
    createdAt: NOW,
  };
  server.groupState.mockResolvedValue({
    ...state,
    messages: [
      { ...notice, id: "gmsg_old", text: "Earlier limit" },
      { ...notice, id: "gmsg_latest" },
    ],
  });
  await openMenu("Group");
  expect(screen.getByText("Earlier limit")).toBeTruthy();
  expect(screen.getAllByText("Round limit reached")).toHaveLength(1);
});

it("an archived Group offers no suggestions, because each one sends a message", async () => {
  const state = await server.groupState();
  const intro = {
    id: "gmsg_1",
    groupId: "grp_1",
    author: { kind: "bot" as const, botId: BOT.id },
    text: "Hi",
    attachments: [],
    kind: "intro" as const,
    cards: [],
    chips: ["Plan the launch post"],
    createdAt: NOW,
  };
  server.groupState.mockImplementation(async () => ({
    ...state,
    group: (await server.listGroups())[0]!,
    messages: [intro],
  }));
  await openMenu("Group");
  expect(screen.getByText("Plan the launch post")).toBeTruthy();
  await pick("Archive");
  await screen.findByText("This group is archived.");
  expect(screen.queryByText("Plan the launch post")).toBeNull();
});

describe("Who replies", () => {
  const limit = () => screen.getByRole("combobox", { name: "Round limit" });

  it("saves the Responder Mode and the Round Limit together", async () => {
    await openMenu("Group");
    await pick("Who replies");
    expect((await screen.findAllByRole("radio")).map((r) => r.getAttribute("aria-label"))).toEqual([
      "Lead",
      "Auto",
      "All",
      "Mention",
    ]);
    expect(screen.getByRole("radio", { name: "Lead" }).getAttribute("aria-checked")).toBe("true");
    expect(limit().textContent).toContain("6 rounds");
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    fireEvent.click(limit());
    const option = await screen.findByRole("option", { name: "3 rounds" });
    fireEvent.pointerDown(option);
    fireEvent.click(option);
    await waitFor(() => expect(limit().textContent).toContain("3 rounds"));
    press("Save");
    await closed();
    expect(server.updateGroup).toHaveBeenCalledExactlyOnceWith("grp_1", { responderMode: "all", roundLimit: 3 });
  });

  it("a failed save shows an error and keeps the old values", async () => {
    server.updateGroup.mockImplementationOnce(refused);
    await openMenu("Group");
    await pick("Who replies");
    fireEvent.click(await screen.findByRole("radio", { name: "Mention" }));
    press("Save");
    expect(await within(screen.getByRole("dialog")).findByText("The server refused it")).toBeTruthy();
    press("Cancel");
    await closed();
    await reopen("Group");
    await pick("Who replies");
    expect((await screen.findByRole("radio", { name: "Lead" })).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByText("The server refused it")).toBeNull();
  });
});

it("keeps the Group members and round counter in the conversation scroll area", async () => {
  await openMenu("Group");
  const conversation = screen.getByLabelText(`Launch team, led by ${BOT.name}`);
  expect(conversation.querySelector('[data-slot="group-bar"] img')?.getAttribute("width")).toBe("16");
  expect(within(conversation).getByText("Round 6 of 6")).toBeTruthy();
  expect(within(conversation).getByText(`You, ${BOT.name} (lead)`)).toBeTruthy();
});
