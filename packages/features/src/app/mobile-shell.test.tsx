// @vitest-environment jsdom
import { ApiClientProvider, ApiError, PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import type { TaskStatus, TaskView } from "@duckbot/domain";
import type { ComposerProps } from "@duckbot/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useMemo, useState, type ReactNode } from "react";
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
// Their ES modules do not load in Node.
vi.mock("../../../ui/node_modules/@rn-primitives/avatar/dist/index.mjs", () => ({
  Root: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Image: () => null,
  Fallback: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../../../ui/node_modules/@rn-primitives/separator/dist/index.mjs", () => ({ Root: () => null }));
vi.mock("@duckbot/ui", async (original) => {
  const native = await Promise.all(
    [
      "shell/app-shell",
      "shell/app-sidebar",
      "shell/mobile-shell",
      "shell/top-bar",
      "settings/settings-modal",
      "tasks/tasks",
    ].map((file) => vi.importActual<object>(`../../../ui/src/components/${file}.native`)),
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

const task = (id: string, title: string, status: TaskStatus): TaskView => ({
  id,
  title,
  notes: "",
  status,
  assignedBotId: BOT.id,
  origin: { kind: "user" },
  dependsOn: [],
  labels: [],
  lease: null,
  link: null,
  thread: null,
  detail: "",
  detailLine: "From you",
  createdAt: NOW,
  updatedAt: NOW,
});

/** A phone with the Task board. `move` can refuse: it runs before the server saves. */
function openBoard(move: () => Promise<void> = async () => {}) {
  const tasks = [
    task("t_copy", "Review launch copy", "todo"),
    task("t_domain", "Renew domain", "todo"),
    task("t_pricing", "Compare pricing", "in_progress"),
  ];
  const moveTask = vi.fn(async (id: string, { status }: { status: TaskStatus }) => {
    await move();
    const at = tasks.findIndex((t) => t.id === id);
    return (tasks[at] = { ...tasks[at]!, status });
  });
  const app = openApp("/tasks?view=board", {
    listTasks: async () => [...tasks],
    getTask: async (id: string) => tasks.find((t) => t.id === id)!,
    moveTask,
  });
  return { ...app, moveTask };
}
const column = (name: string) => screen.findByRole("heading", { name });
const card = (title: string) => screen.findByRole("button", { name: new RegExp(`^${title}`) });
const swipe = async (page: number) => {
  const pager = screen.getByTestId("pager");
  pager.scrollLeft = page * 390;
  await act(async () => void fireEvent.scroll(pager));
};

it("the Task board shows one column with its name, position, and number of Tasks", async () => {
  openBoard();
  const header = await column("To do, column 1 of 4, 2 Tasks");
  expect(header.textContent).toBe("To do2");
  expect(screen.getByText("1 / 4")).toBeTruthy();
  expect(await card("Review launch copy")).toBeTruthy();
  // A screen reader does not find the Tasks of the other columns.
  expect(screen.queryByRole("button", { name: /^Compare pricing/ })).toBeNull();
});

it("a swipe changes the column and never moves a Task", async () => {
  const { moveTask, at } = openBoard();
  await column("To do, column 1 of 4, 2 Tasks");
  await swipe(1);
  await column("In progress, column 2 of 4, 1 Task");
  expect(await card("Compare pricing")).toBeTruthy();
  await swipe(2);
  await column("Blocked, column 3 of 4, 0 Tasks");
  expect(moveTask).not.toHaveBeenCalled();
  expect(at()).toBe("/tasks?view=board");
});

it("the visible column stays after the User closes a Task", async () => {
  const app = openBoard();
  await app.press("Next column");
  await column("In progress, column 2 of 4, 1 Task");
  await act(async () => void fireEvent.click(await card("Compare pricing")));
  expect(app.at()).toContain("task=t_pricing");
  await app.press("Close");
  expect(app.at()).toBe("/tasks?view=board");
  await column("In progress, column 2 of 4, 1 Task");
  expect(screen.getByTestId("pager").scrollLeft).toBe(390);
});

it("the User moves a Task in a drawer, and the board shows its new column", async () => {
  const app = openBoard();
  await act(async () => void fireEvent.click(await card("Review launch copy")));
  expect(screen.queryByRole("button", { name: "Next column" })).toBeNull();
  await app.press("Status, To do");
  const drawer = screen.getByRole("dialog");
  expect(within(drawer).getByText("Review launch copy")).toBeTruthy();
  expect(within(drawer).getByRole("radio", { checked: true }).textContent).toBe("To do");
  await act(async () => void fireEvent.click(within(drawer).getByRole("radio", { name: "Blocked" })));
  expect(app.moveTask).toHaveBeenCalledExactlyOnceWith("t_copy", { status: "blocked" });
  expect(screen.queryByRole("dialog")).toBeNull();
  await screen.findByLabelText("Status, Blocked");
  await app.press("Close");
  await column("Blocked, column 3 of 4, 1 Task");
  expect(await card("Review launch copy")).toBeTruthy();
  expect(screen.getByTestId("pager").scrollLeft).toBe(780);
});

it("the board shows the new column when the User closes the Task before the answer", async () => {
  let answer = () => {};
  const app = openBoard(() => new Promise((resolve) => (answer = resolve)));
  await act(async () => void fireEvent.click(await card("Review launch copy")));
  await app.press("Status, To do");
  await act(async () => void fireEvent.click(screen.getByRole("radio", { name: "Done" })));
  await app.press("Close");
  await column("To do, column 1 of 4, 1 Task");
  await act(async () => answer());
  await column("Done, column 4 of 4, 1 Task");
});

it.each([
  ["refused", new ApiError(409, "conflict", "Stop"), "It stays in its original column."],
  ["gone", new ApiError(404, "not_found", "Not found"), "It is no longer available."],
  ["offline", new TypeError("Failed to fetch"), "Check your connection, then try again."],
])("a move that is %s keeps the Task and its column, with the message of web", async (_name, error, message) => {
  const app = openBoard(() => Promise.reject(error));
  await act(async () => void fireEvent.click(await card("Review launch copy")));
  await app.press("Status, To do");
  await act(async () => void fireEvent.click(screen.getByRole("radio", { name: "Done" })));
  // Earlier messages can still be on the page.
  const toast = (await screen.findByText(message)).closest("li")!;
  expect(within(toast).getByText("Could not move this Task")).toBeTruthy();
  await screen.findByLabelText("Status, To do");
  await app.press("Close");
  await column("To do, column 1 of 4, 2 Tasks");
  expect(await card("Review launch copy")).toBeTruthy();
});

it("Cancel and the present status do not move the Task", async () => {
  const app = openBoard();
  await act(async () => void fireEvent.click(await card("Review launch copy")));
  await app.press("Status, To do");
  await app.pressText("Cancel");
  await app.press("Status, To do");
  await act(async () => void fireEvent.click(screen.getByRole("radio", { name: "To do" })));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(app.moveTask).not.toHaveBeenCalled();
});

it("the column stays after a visit to List, and a status filter shows one column", async () => {
  const app = openBoard();
  await app.press("Next column");
  await act(async () => app.nav.current.navigate("/tasks"));
  await act(async () => app.nav.current.navigate("/tasks?view=board"));
  await column("In progress, column 2 of 4, 1 Task");
  expect(screen.getByTestId("pager").scrollLeft).toBe(390);
  await act(async () => app.nav.current.navigate("/tasks?view=board&status=todo"));
  await column("To do, column 1 of 1, 2 Tasks");
  expect(screen.queryByLabelText("Next column")).toBeNull();
  await act(async () => app.nav.current.navigate("/tasks?view=board"));
  await column("In progress, column 2 of 4, 1 Task");
});

it("outlines Log out all like the other device actions", async () => {
  openApp("/desk?settings=account&show=devices", {
    listDevices: async () => [
      { id: "s_1", name: "Pixel", app: "android", lastUsedAt: NOW, current: true },
      { id: "s_2", name: "Browser", app: "web", lastUsedAt: NOW, current: false },
    ],
  });
  const action = await screen.findByRole("button", { name: "Log out all" });
  expect(action.getAttribute("data-variant")).toBe("outline");
});

it("uses secondary text for the linked sign-in email", async () => {
  openApp("/desk?settings=account&show=sign-in", {
    listAccounts: async () => [{ id: "a", providerId: "credential", accountId: "1" }],
  });
  await screen.findByText("Email and password");
  expect(screen.getAllByText(USER.email).some((node) => node.classList.contains("text-muted-foreground"))).toBe(true);
});

it("offers a retry without exposing the Android transport error in Usage", async () => {
  openApp("/desk?settings=usage", {
    getUsage: async () => {
      throw new Error("fetch failed: java.io.IOException: unexpected end of stream on http://localhost:3377/...");
    },
  });
  expect(await screen.findByText("Check your connection. Then try again.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
});

it("keeps Connect below the App information", async () => {
  const app = { toolkit: "gmail", name: "Gmail", description: "Email", connected: false, category: "email" };
  openApp("/desk?settings=apps&app=gmail", {
    listApps: async () => ({ configured: false, catalog: [app], connections: [] }),
    getApp: async () => ({ ...app, tools: null }),
    getBotSettings: async () => ({ disabledApps: [] }),
  });
  const section = await screen.findByText("What it can do");
  const button = await screen.findByRole("button", { name: "Connect Gmail" });
  expect(screen.queryByRole("heading", { name: "Apps" })).toBeNull();
  expect(section.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("keeps Try in chat below the installed Skill", async () => {
  openApp("/desk?settings=skills&skill=report", {
    listSkills: async () => [
      {
        id: "report",
        slug: "report",
        name: "Report",
        description: "Write a report.",
        source: "github",
        repo: "acme/skills",
        path: "report",
        ref: "long-name-".repeat(12),
        commitSha: "a".repeat(40),
        files: [],
        actionClasses: ["read"],
        installedAt: NOW,
      },
    ],
    getBotSettings: async () => ({ disabledSkills: [] }),
  });
  const section = await screen.findByText("What it can do");
  const button = await screen.findByRole("button", { name: "Try in chat" });
  const prompt = await screen.findByRole("button", { name: "/report" });
  expect(prompt.className).toContain("min-h-13");
  expect(screen.getByText("long-name-".repeat(12)).className).toContain("text-right");
  expect(screen.getByText("Show me an example first.").className).toContain("font-normal");
  const options = screen.getByRole("button", { name: "Report options" });
  expect(
    options.compareDocumentPosition(screen.getByRole("heading", { name: "Report" })) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(section.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("puts the first four Skill topics in two rows on a phone", async () => {
  openApp("/desk?settings=skills", {
    listSkills: async () => [],
    call: async () => [
      {
        id: "one",
        slug: "review",
        name: "Review",
        publisher: "acme",
        topic: "Writing",
        description: "Read a draft.",
        installs: 10,
      },
    ],
  });
  const first = (await screen.findByText("Official")).closest("button")!;
  expect(first.firstElementChild?.className).toContain("mb-2.5");
  expect(screen.getByText("Read a draft.").className).toContain("font-normal");
  expect(first.parentElement?.children).toHaveLength(2);
  expect(first.parentElement?.textContent).toContain("Writing");
  expect(first.parentElement?.nextElementSibling?.textContent).toContain("All topics");
});

it("identifies the selected account above Rename and Disconnect", async () => {
  const app = { toolkit: "gmail", name: "Gmail", description: "Email", connected: true, category: "email" };
  const accounts = ["Work", "Personal"].map((name) => ({
    id: name,
    name,
    identity: name + "@example.com",
    status: "connected",
    connectedAt: NOW,
    onForBots: true,
  }));
  openApp("/desk?settings=apps&app=gmail", {
    listApps: async () => ({
      configured: true,
      catalog: [app],
      connections: [{ ...app, status: "connected", accounts }],
    }),
    getApp: async () => ({ ...app, tools: null }),
    getBotSettings: async () => ({ disabledApps: [], disabledAppAccounts: [] }),
  });
  const accountsTitle = await screen.findByText("Accounts");
  const botsTitle = await screen.findByText("Bots that can use it");
  expect(accountsTitle.compareDocumentPosition(botsTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(
    botsTitle.compareDocumentPosition(screen.getByText("What it can do")) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Personal options" }));
  expect(await screen.findByRole("heading", { name: "Personal" })).toBeTruthy();
  expect(screen.getAllByText("Personal@example.com")).toHaveLength(2);
  expect(screen.getByText("Rename")).toBeTruthy();
  expect(screen.getByText("Disconnect")).toBeTruthy();
});

it("keeps the custom MCP action after the fields", async () => {
  openApp("/desk?settings=apps&add=mcp", { listSecrets: async () => [] });
  const field = await screen.findByText("Server URL");
  const button = await screen.findByRole("button", { name: "Connect" });
  expect(field.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Add custom MCP" }).className).toContain("text-2xl");
});

it("reserves height for the Vault error above Retry", async () => {
  openApp("/desk?settings=vault", {
    listSecrets: async () => {
      throw new Error("Offline");
    },
    getVaultStatus: async () => ({ defaultBackend: "built-in", infisical: null }),
  });
  const title = await screen.findByText("Could not load this page");
  expect(title.parentElement?.parentElement?.parentElement?.className).toContain("flex-1");
});

it("uses the transparent M14 action for MCP Disconnect", async () => {
  openApp("/desk?settings=apps&mcp=m1", {
    listApps: async () => ({ configured: false, catalog: [], connections: [] }),
    listMcpServers: async () => [
      { id: "m1", name: "Acme CRM", url: "https://acme.test/mcp", status: "connected", tools: [] },
    ],
  });
  const disconnect = await screen.findByRole("button", { name: "Disconnect" });
  expect(disconnect.getAttribute("data-variant")).toBe("ghost");
});

it("leaves the All topics header clear of the installed count", async () => {
  openApp("/desk?settings=skills&show=All%20topics", {
    listSkills: async () => [
      {
        slug: "report",
        name: "Report",
        repo: "acme/skills",
        path: "report",
        source: "github",
        commitSha: "a".repeat(40),
        files: [],
        actionClasses: [],
        installedAt: NOW,
      },
    ],
    call: async () => [
      {
        id: "one",
        slug: "review",
        name: "Review",
        publisher: "acme",
        topic: "Writing",
        description: "Read a draft.",
        installs: 10,
      },
    ],
  });
  await screen.findByText("Databases");
  expect(screen.queryByRole("button", { name: "1 installed" })).toBeNull();
});
