// @vitest-environment jsdom
import { ApiClientProvider, PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useMemo, useState } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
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
};
beforeEach(() => {
  values = new Map();
  server = { user: USER, bots: [BOT, SPECIALIST], channels: [CHANNEL], needsYou: [], groups: async () => [GROUP] };
});

/** One start of the app on this device. */
function openApp(href: string) {
  const client = fakeClient({
    me: async () => ({ user: server.user, bots: server.bots }),
    listBots: async () => server.bots,
    listGroups: () => server.groups(),
    listChannels: async () => server.channels,
    channelState: async () => ({ channel: CHANNEL, threads: [], working: [] }),
    listDesk: async () => ({ needsYou: server.needsYou, doneWhileAway: [] }),
    chatSocketUrl: () => "ws://test",
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const platform = createBrowserPlatform();
  const config = { storage: fakeStorage(values) };
  const nav = { current: null as unknown as Navigation };
  function App() {
    const [at, setAt] = useState(href);
    nav.current = useMemo(() => {
      const url = new URL(at, "http://test");
      const state = { pathname: url.pathname, search: parseSearch(url.search), hash: url.hash.slice(1) };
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
    path: () => nav.current.pathname,
    search: () => nav.current.search,
    go: (to: string) => act(async () => nav.current.navigate(to)),
    click: async (name: string) => {
      const target = await screen.findByRole("button", { name });
      await act(async () => void fireEvent.click(target));
    },
  };
}
const row = (name: string) => within(document.body).findByRole("button", { name });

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
  ["New group or channel", { new: "bot" }],
])("%s opens on the current page", async (name, search) => {
  const app = openApp("/tasks");
  await app.click(name);
  expect(app.path()).toBe("/tasks");
  expect(app.search()).toEqual(search);
});
