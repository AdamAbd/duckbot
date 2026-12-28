// @vitest-environment jsdom
import { ApiClientProvider, ApiError, PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import type { ComposerProps } from "@duckbot/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useMemo, useState } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import {
  NavigationProvider,
  createGuards,
  parseSearch,
  resolveHref,
  type LeaveGuard,
  type Navigation,
} from "../navigation";
import { RegistryOutlet } from "../routes";
import { BOT, NOW, USER, fakeClient, fakeStorage, stubDom } from "../screens/settings/test-utils";
import { FeaturesRoot } from "./config";

// The mobile app: the shared screens with the native shell. React Native is the test double of `packages/ui`.
// This package has no React Native, so each mock names the file that `packages/ui` loads.
const mocks = vi.hoisted(() => "../../../ui/src/test/native-mocks");
type Mocks = Record<"uniwind" | "lucide" | "svg" | "safeArea", object>;
vi.mock("../../../ui/node_modules/react-native/index.js", () => vi.importActual("../../../ui/src/test/rn-mock.native"));
vi.mock(
  "../../../ui/node_modules/uniwind/dist/module/index.js",
  async () => (await vi.importActual<Mocks>(mocks)).uniwind,
);
vi.mock(
  "../../../ui/node_modules/lucide-react-native/dist/esm/lucide-react-native.mjs",
  async () => (await vi.importActual<Mocks>(mocks)).lucide,
);
vi.mock(
  "../../../ui/node_modules/react-native-svg/lib/commonjs/index.js",
  async () => (await vi.importActual<Mocks>(mocks)).svg,
);
vi.mock(
  "../../../ui/node_modules/react-native-safe-area-context/lib/commonjs/index.js",
  async () => (await vi.importActual<Mocks>(mocks)).safeArea,
);
// Its ES module does not load in Node.
vi.mock("../../../ui/node_modules/@rn-primitives/separator/dist/index.mjs", () => ({ Root: () => null }));
vi.mock("@duckbot/ui", async (original) => {
  const native = await Promise.all(
    ["shell/app-shell", "shell/app-sidebar", "shell/mobile-shell", "shell/top-bar", "settings/settings-modal"].map(
      (file) => vi.importActual<object>(`../../../ui/src/components/${file}.native`),
    ),
  );
  return {
    ...(await original<typeof import("@duckbot/ui")>()),
    ...Object.assign({}, ...native),
    PLATFORM: "native",
    useIsMobile: () => true,
    Composer: ({ defaultValue, onChange, placeholder }: ComposerProps) => (
      <textarea aria-label={placeholder} defaultValue={defaultValue} onChange={(e) => onChange?.(e.target.value)} />
    ),
  };
});

beforeAll(() => {
  stubDom();
  vi.stubGlobal(
    "WebSocket",
    class {
      close() {}
    },
  );
});
afterEach(cleanup);

const CHANNEL = {
  id: "chn_1",
  slug: "pricing-desk",
  name: "pricing-desk",
  description: "",
  members: [],
  archived: false,
  createdAt: NOW,
};

function openApp(href: string, methods: Parameters<typeof fakeClient>[0] = {}) {
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [BOT] }),
    listBots: async () => [BOT],
    listGroups: async () => [],
    listChannels: async () => [CHANNEL],
    listConversations: async () => [],
    channelState: () => new Promise(() => {}),
    listDelegations: async () => [],
    listDesk: async () => ({ needsYou: [], doneWhileAway: [] }),
    chatSocketUrl: () => "ws://test",
    ...methods,
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const platform = { ...createBrowserPlatform(), kind: "mobile" as const };
  const config = { storage: fakeStorage(new Map()) };
  const nav = { current: null as unknown as Navigation };
  function App() {
    const [stack, setStack] = useState([href]);
    const [guards] = useState(createGuards);
    const at = stack.at(-1)!;
    nav.current = useMemo(() => {
      const url = new URL(at, "http://test");
      const state = { pathname: url.pathname, search: parseSearch(url.search), hash: url.hash.slice(1) };
      return {
        ...state,
        navigate: (to) => {
          const next = resolveHref(state, to);
          const { pathname, searchParams } = new URL(next, "http://test");
          guards.run({ pathname, search: Object.fromEntries(searchParams) }, () => setStack((s) => [...s, next]));
        },
        back: () => guards.run({ pathname: "", search: {} }, () => setStack((s) => s.slice(0, -1))),
        guard: guards.guard,
      };
    }, [at, guards]);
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
  render(<App />);
  return {
    nav,
    at: () => resolveHref(nav.current, { search: nav.current.search }),
    press: async (label: string) => {
      const target = await screen.findByLabelText(label);
      await act(async () => void fireEvent.click(target));
    },
    pressText: async (text: string) => {
      const target = await screen.findByText(text);
      await act(async () => void fireEvent.click(target));
    },
  };
}
const tabBar = () => screen.queryByRole("tablist", { name: "Main" });

it("the tabs open Desk, Chats, Tasks, and Routines", async () => {
  const app = openApp("/chat");
  for (const [tab, path] of [
    ["Tasks", "/tasks"],
    ["Routines", "/routines"],
    ["Desk", "/desk"],
    ["Chats", "/chat"],
  ] as const) {
    await app.press(tab);
    expect(app.at()).toBe(path);
    expect(within(tabBar()!).getByRole("tab", { selected: true }).textContent).toBe(tab);
  }
});

it("Desk shows the number of items under Needs you", async () => {
  openApp("/chat", { listDesk: async () => ({ needsYou: [{}, {}], doneWhileAway: [{}] }) });
  expect((await screen.findByLabelText("Desk, 2 items need you")).textContent).toBe("2");
});

it("the + menu opens each dialog and the Apps", async () => {
  const app = openApp("/chat");
  for (const [item, at] of [
    ["New Bot", "/chat?new=bot"],
    ["New group", "/chat?new=group"],
    ["New channel", "/chat?new=channel"],
    ["Connect apps", "/chat?settings=apps"],
  ] as const) {
    await app.press("New");
    await app.pressText(item);
    expect(app.at()).toBe(at);
    await act(async () => app.nav.current.back());
  }
});

it.each([
  ["a chat", "/chat/chief-of-staff", {}],
  ["a Channel", "/channels/pricing-desk", {}],
  ["a Channel that loads", "/channels/pricing-desk", { listChannels: () => new Promise(() => {}) }],
])("%s has Back to Chats and no tab bar", async (name, path, methods) => {
  const app = openApp(path, methods);
  if (name === "a Channel") await screen.findByText("pricing-desk");
  await screen.findByLabelText("Back");
  expect(tabBar()).toBeNull();
  await app.press("Back");
  expect(app.at()).toBe("/chat");
  expect(tabBar()).toBeTruthy();
});

it("Approvals have Back and no tab bar", async () => {
  const app = openApp("/tasks");
  await act(async () => app.nav.current.navigate("/desk?item=apr_1"));
  await screen.findByLabelText("Back");
  expect(tabBar()).toBeNull();
  await app.press("Back");
  expect(app.at()).toBe("/tasks");

  await act(async () => app.nav.current.navigate("/desk?type=approval"));
  expect(tabBar()).toBeNull();
  await app.press("Back");
  expect(app.at()).toBe("/desk");
  expect(tabBar()).toBeTruthy();
});

it("the Desk tab keeps the last filters, but does not open Approvals", async () => {
  const app = openApp("/desk?bot=chief-of-staff&type=approval");
  await screen.findByLabelText("Back");
  await act(async () => app.nav.current.navigate("/tasks"));
  await app.press("Desk");
  expect(app.at()).toBe("/desk?bot=chief-of-staff");
  await act(async () => app.nav.current.navigate("/desk?type=routine"));
  await app.press("Tasks");
  await app.press("Desk");
  expect(app.at()).toBe("/desk?type=routine");
});

it("the draft stays after a visit to Desk", async () => {
  const app = openApp("/chat/chief-of-staff");
  fireEvent.change(await screen.findByLabelText("Message Chief of Staff"), { target: { value: "Ask Dana about" } });
  await app.press("Back");
  await app.press("Desk");
  await app.press("Chats");
  await app.pressText("Chief of Staff");
  const composer = await screen.findByLabelText<HTMLTextAreaElement>("Message Chief of Staff");
  expect(composer.value).toBe("Ask Dana about");
});

it("Search shows the search field of Chats from each tab", async () => {
  const app = openApp("/tasks");
  await app.press("Search chats");
  expect(app.at()).toBe("/chat?search=1");
  const field = await screen.findByRole("textbox", { name: "Search chats" });
  await screen.findByText("pricing-desk");
  fireEvent.change(field, { target: { value: "chief" } });
  expect(screen.queryByText("pricing-desk")).toBeNull();
  await app.press("Close search");
  expect(app.at()).toBe("/chat");
  expect(await screen.findByText("pricing-desk")).toBeTruthy();
});

it("the avatar opens Settings with Usage and Log out", async () => {
  let session = true;
  const signOut = vi.fn(async () => void (session = false));
  const me = async () => {
    if (!session) throw new ApiError(401, "unauthorized", "Signed out");
    return { user: USER, bots: [BOT] };
  };
  const app = openApp("/desk", { signOut, me });
  await app.press("Account and Settings");
  for (const row of ["Account", "Usage"]) expect(await screen.findByText(row)).toBeTruthy();
  await app.pressText("Log out");
  await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
  await waitFor(() => expect(app.nav.current.pathname).toBe("/sign-in"));
});

it("a tab, the + menu, and the avatar ask before text that is not saved goes away", async () => {
  const app = openApp("/chat");
  await screen.findByLabelText("New");
  const ask = vi.fn<LeaveGuard>(async () => false);
  const stop = app.nav.current.guard!(ask);
  await app.press("Tasks");
  await app.press("Search chats");
  await app.press("Account and Settings");
  await app.press("New");
  await app.pressText("New Bot");
  expect(ask).toHaveBeenCalledTimes(4);
  expect(app.at()).toBe("/chat");
  stop();
  await app.press("Tasks");
  expect(app.at()).toBe("/tasks");
});
