// @vitest-environment jsdom
import {
  queryKeys,
  ApiClientProvider,
  ApiError,
  PlatformProvider,
  createBrowserPlatform,
  type BridgeStatus,
  type DesktopBridge,
  type Platform,
} from "@duckbot/data";
import { presetPolicy } from "@duckbot/domain";
import { Toaster } from "@duckbot/ui";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import {
  RouterProvider,
  createBrowserHistory,
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { OverlayBridge } from "../../app/hosts";
import { createGuards } from "../../navigation";
import { TanstackNavigation } from "../../tanstack";
import { BotPanelHost } from "../bot/bot-panel-host";
import { SettingsHost } from "./settings-host";
import { BOT, NOW, USER, fakeClient, stubDom } from "./test-utils";

beforeAll(stubDom);
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

const SECRET = "sk-typed-secret-value-1234";
const BOT_SETTINGS = {
  brain: {},
  policy: presetPolicy("ask-for-changes"),
  execution: "computer",
  sandboxAccount: "PRIMARY",
  disabledApps: [],
  disabledSkills: [],
  disabledMcpServers: [],
  instructions: "Keep my week clear.",
};
const COMPUTER = {
  account: "PRIMARY",
  hasKey: true,
  status: "running",
  computer: { id: "cmp_1", name: "Test box", autoPauseMinutes: 30, createdAt: NOW },
  folder: "work",
  agents: [],
  checkedAt: NOW,
};
const entry = {
  vendor: "openai",
  label: "OpenAI",
  baseUrl: null,
  models: [{ id: "gpt-5.5", enabled: true }],
  hasKey: true,
  keyHint: null,
  usedBySlots: [],
  createdAt: NOW,
};

/** The real router over the real history of the browser, with Settings and the Bot Panel. */
async function open(path: string, methods: Parameters<typeof fakeClient>[0] = {}, platform: Partial<Platform> = {}) {
  const desktop = platform.kind === "desktop";
  const url = (to: string) => (desktop ? `/#${to}` : to);
  // One entry before the page, for Back of the browser. The router counts its entries in their state.
  window.history.pushState({ key: "0", __TSR_index: 0 }, "", url("/chat/chief-of-staff?before"));
  window.history.pushState({ key: "1", __TSR_index: 1 }, "", url(path));
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
    listBots: async () => [BOT],
    listAccounts: async () => [],
    listSecrets: async () => [],
    listSkills: async () => [],
    listVendors: async () => [entry],
    listApps: async () => ({ configured: true, catalog: [], connections: [] }),
    listMcpServers: async () => [],
    getVaultStatus: async () => ({ defaultBackend: "built-in", infisical: null }),
    getBotSettings: async () => BOT_SETTINGS,
    getComputers: async () => ({ desktops: [], computer: COMPUTER, sandboxes: [COMPUTER] }),
    ...methods,
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const root = createRootRoute({
    component: () => (
      <TanstackNavigation>
        <OverlayBridge>
          <SettingsHost />
          <BotPanelHost />
          <Toaster />
        </OverlayBridge>
      </TanstackNavigation>
    ),
  });
  const splat = createRoute({ getParentRoute: () => root, path: "$", component: () => null });
  const router = createRouter({
    routeTree: root.addChildren([splat]),
    history: desktop ? createHashHistory() : createBrowserHistory(),
  });
  render(
    <QueryClientProvider client={qc}>
      <ApiClientProvider client={client}>
        <PlatformProvider platform={{ ...createBrowserPlatform(), ...platform }}>
          <RouterProvider router={router as never} />
        </PlatformProvider>
      </ApiClientProvider>
    </QueryClientProvider>,
  );
  return { qc };
}

const at = () => window.location.pathname + window.location.search;
const button = (name: string) => screen.findByRole("button", { name });
const press = async (name: string) => fireEvent.click(await button(name));
const field = (name: string) => screen.findByLabelText<HTMLInputElement>(name);
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const question = () => screen.findByRole("alertdialog", { name: "Discard your changes?" });
const noQuestion = () => expect(screen.queryByText("Discard your changes?")).toBeNull();
const clickOutside = (slot: string) => {
  const overlay = [...document.querySelectorAll(`[data-slot="${slot}"]`)].at(-1)!;
  fireEvent.pointerDown(overlay);
  fireEvent.mouseDown(overlay);
  fireEvent.click(overlay);
};

const MCP = "/chat/chief-of-staff?settings=apps&add=mcp";
const SANDBOX = "/chat/chief-of-staff?panel=profile&view=computers";

/** Each way to leave a page with typed text, and the address after `Discard`. */
const WAYS: Record<string, { page: string; label: string; leave: () => unknown; to: string }> = {
  "× of Settings": { page: MCP, label: "Name", leave: () => press("Close"), to: "/chat/chief-of-staff" },
  "Back in Settings": {
    page: MCP,
    label: "Name",
    leave: () => press("Back"),
    to: "/chat/chief-of-staff?settings=apps",
  },
  "Escape in Settings": {
    page: MCP,
    label: "Name",
    leave: async () => fireEvent.keyDown(await field("Name"), { key: "Escape" }),
    to: "/chat/chief-of-staff",
  },
  "a click outside Settings": {
    page: MCP,
    label: "Name",
    leave: () => clickOutside("dialog-overlay"),
    to: "/chat/chief-of-staff",
  },
  "another page of Settings": {
    page: MCP,
    label: "Name",
    leave: () => press("Vault"),
    to: "/chat/chief-of-staff?settings=vault",
  },
  "Back of the browser from Settings": {
    page: MCP,
    label: "Name",
    leave: () => window.history.back(),
    to: "/chat/chief-of-staff?before",
  },
  "× of the Bot Panel": {
    page: SANDBOX,
    label: "Working folder",
    leave: () => press("Close"),
    to: "/chat/chief-of-staff",
  },
  "Back in the Bot Panel": {
    page: SANDBOX,
    label: "Working folder",
    leave: () => press("Back"),
    to: "/chat/chief-of-staff?panel=profile",
  },
  "Escape in the Bot Panel": {
    page: SANDBOX,
    label: "Working folder",
    leave: async () => fireEvent.keyDown(await field("Working folder"), { key: "Escape" }),
    to: "/chat/chief-of-staff?panel=profile",
  },
  "Back of the browser from the Bot Panel": {
    page: SANDBOX,
    label: "Working folder",
    leave: () => window.history.back(),
    to: "/chat/chief-of-staff?before",
  },
};

describe.each(Object.entries(WAYS))("%s", (_name, { page, label, leave, to }) => {
  it("asks before typed text goes away: Keep editing keeps it, Discard leaves", async () => {
    await open(page);
    type(await field(label), "typed");
    await leave();
    fireEvent.click(within(await question()).getByRole("button", { name: "Keep editing" }));
    await waitFor(noQuestion);
    // Back of the browser returns to the page in a later event.
    await waitFor(() => expect(at()).toBe(page));
    expect((await field(label)).value).toBe("typed");

    await leave();
    fireEvent.click(within(await question()).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(at()).toBe(to));
    await waitFor(noQuestion);
  });

  it("asks nothing without a change", async () => {
    await open(page);
    const input = await field(label);
    const before = input.value;
    type(input, "typed");
    type(input, before);
    await leave();
    await waitFor(() => expect(at()).toBe(to));
    noQuestion();
  });
});

it.each(["×", "Back of the history"])("%s asks in the Desktop app, which has its address after #", async (way) => {
  await open(MCP, {}, { kind: "desktop" });
  const leave = () => (way === "×" ? press("Close") : window.history.back());
  type(await field("Name"), "typed");
  await leave();
  fireEvent.click(within(await question()).getByRole("button", { name: "Keep editing" }));
  await waitFor(noQuestion);
  await waitFor(() => expect(window.location.hash).toBe(`#${MCP}`));
  expect((await field("Name")).value).toBe("typed");
  await leave();
  fireEvent.click(within(await question()).getByRole("button", { name: "Discard" }));
  await waitFor(() => expect(window.location.hash).not.toContain("settings"));
});

it("Settings over the Bot Panel does not close the panel, so it asks nothing about the panel", async () => {
  await open(SANDBOX);
  type(await field("Working folder"), "typed");
  act(() => window.history.pushState(null, "", `${SANDBOX}&settings=vault`));
  await waitFor(() => expect(screen.getByRole("dialog", { name: "Vault" })).toBeTruthy());
  noQuestion();
  await press("Close");
  await waitFor(() => expect(at()).toBe(SANDBOX));
  expect((await field("Working folder")).value).toBe("typed");
});

describe("a dialog with a Secret", () => {
  const start = async (methods = {}) => {
    const app = await open("/chat/chief-of-staff?settings=vault", methods);
    await press("Add secret");
    type(await field("Name"), "ACME_TOKEN");
    type(await field("Site"), "api.example.com");
    type(await field("Value"), SECRET);
    return app;
  };
  const dialog = () => screen.queryByRole("dialog", { name: "Add secret" });

  it.each([
    ["Escape", () => fireEvent.keyDown(document.getElementById("secret-name")!, { key: "Escape" })],
    ["a click outside", () => clickOutside("dialog-overlay")],
  ])("%s asks, and Keep editing keeps each field", async (_way, leave) => {
    const { qc } = await start();
    leave();
    const asked = await question();
    // The typed value is only in its field.
    expect(document.documentElement.outerHTML).not.toContain(SECRET);
    expect(
      JSON.stringify(
        qc
          .getQueryCache()
          .getAll()
          .map((q) => [q.queryKey, q.state]),
      ),
    ).not.toContain(SECRET);
    fireEvent.click(within(asked).getByRole("button", { name: "Keep editing" }));
    await waitFor(noQuestion);
    expect((await field("Name")).value).toBe("ACME_TOKEN");
    expect((await field("Value")).value).toBe(SECRET);
    leave();
    fireEvent.click(within(await question()).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(at()).toBe("/chat/chief-of-staff?settings=vault");
  });

  it("Back of the browser asks too", async () => {
    await start();
    window.history.back();
    fireEvent.click(within(await question()).getByRole("button", { name: "Keep editing" }));
    await waitFor(noQuestion);
    expect((await field("Value")).value).toBe(SECRET);
  });

  it("Cancel closes the dialog and asks nothing", async () => {
    await start();
    await press("Cancel");
    await waitFor(() => expect(dialog()).toBeNull());
    noQuestion();
  });

  it("a failed save keeps the other fields, and its error has no Secret", async () => {
    await start({ saveSecret: async () => Promise.reject(new ApiError(500, "internal", "Vault did not answer.")) });
    await press("Save");
    expect(await screen.findByText("Vault did not answer.")).toBeTruthy();
    expect((await field("Name")).value).toBe("ACME_TOKEN");
    expect((await field("Site")).value).toBe("api.example.com");
    expect(document.documentElement.outerHTML).not.toContain(SECRET);
  });

  it("closes after a save and asks nothing", async () => {
    await start({ saveSecret: async () => ({}) });
    await press("Save");
    await waitFor(() => expect(dialog()).toBeNull());
    noQuestion();
  });
});

describe("Log out", () => {
  const ACCOUNT = "/chat/chief-of-staff?settings=account";
  const TITLE = "Log out and discard your changes?";

  it("asks when the draft of a Bot is not saved, and keeps it", async () => {
    const signOut = vi.fn(async () => undefined);
    const { qc } = await open("/chat/chief-of-staff?panel=profile", { signOut });
    type(await field("Instructions"), "Write short answers.");
    act(() => window.history.pushState(null, "", ACCOUNT));
    await press("Log out");
    fireEvent.click(
      within(await screen.findByRole("alertdialog", { name: TITLE })).getByRole("button", { name: "Keep editing" }),
    );
    await waitFor(() => expect(screen.queryByText(TITLE)).toBeNull());
    expect(signOut).not.toHaveBeenCalled();
    expect(qc.getQueryData(queryKeys.botDraft(BOT.slug))).toMatchObject({ instructions: "Write short answers." });

    await press("Log out");
    fireEvent.click(
      within(await screen.findByRole("alertdialog", { name: TITLE })).getByRole("button", { name: "Log out" }),
    );
    await waitFor(() => expect(at()).toBe("/sign-in"));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("asks nothing without a change", async () => {
    await open(ACCOUNT, { signOut: async () => undefined });
    await press("Log out");
    await waitFor(() => expect(at()).toBe("/sign-in"));
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it("without a connection, fails at once with one message", async () => {
    const signOut = vi.fn(async () => Promise.reject(new TypeError("Failed to fetch")));
    await open(ACCOUNT, { signOut });
    await button("Log out");
    act(() => onlineManager.setOnline(false));
    await press("Log out");
    expect(await screen.findAllByText("Could not log out. Try again.")).toHaveLength(1);
    expect(at()).toBe(ACCOUNT);
  });
});

describe("an error beside its field", () => {
  const errorOf = (input: HTMLElement) =>
    document.getElementById(input.getAttribute("aria-describedby") ?? "")?.textContent;

  it.each([
    ["the name of an MCP server", MCP, "Name", "x".repeat(81), "Use 80 characters or fewer."],
    ["an empty name of an MCP server", MCP, "Name", " ", "Enter a name."],
    ["the address of an MCP server", MCP, "Server URL", "http://example.com/mcp", "Use an HTTPS address."],
    [
      "the Sandbox folder of a Bot",
      SANDBOX,
      "Working folder",
      "/etc",
      "Use a relative folder such as projects/app. The runs directory is reserved.",
    ],
    [
      "the folder of a Computer",
      "/chat/chief-of-staff?settings=computers",
      "Working folder for Test box",
      "/etc",
      "Use a relative folder such as projects/app. The runs directory is reserved.",
    ],
  ])("%s", async (_name, page, label, value, error) => {
    await open(page);
    const input = await field(label);
    type(input, value);
    await waitFor(() => expect(errorOf(input)).toBe(error));
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.value).toBe(value);
  });

  it("the name of the User", async () => {
    await open("/chat/chief-of-staff?settings=account");
    await screen.findByText(USER.name);
    await press("Edit name and picture");
    const input = await screen.findByRole<HTMLInputElement>("textbox", { name: "Name" });
    type(input, "x".repeat(121));
    await waitFor(() => expect(errorOf(input)).toBe("Use 120 characters or fewer."));
    type(input, " ");
    await waitFor(() => expect(errorOf(input)).toBe("Enter your name."));
  });

  it("the Cloudflare account ID, and not the key", async () => {
    await open("/chat/chief-of-staff?settings=models&add=provider");
    await press("Add Workers AI");
    const input = await field("Cloudflare account ID");
    type(input, "short");
    await waitFor(() => expect(input.getAttribute("aria-invalid")).toBe("true"));
    expect(errorOf(input)).toBeTruthy();
    expect(document.getElementById("service-key")!.getAttribute("aria-invalid")).toBeNull();
  });
});

it("Refresh of Computers keeps a folder that is not saved", async () => {
  const getComputers = vi.fn(async () => ({ desktops: [], computer: COMPUTER, sandboxes: [COMPUTER] }));
  await open("/chat/chief-of-staff?settings=computers", { getComputers });
  type(await field("Working folder for Test box"), "projects/app");
  const before = getComputers.mock.calls.length;
  await press("Refresh");
  await waitFor(() => expect(getComputers.mock.calls.length).toBeGreaterThan(before));
  expect((await field("Working folder for Test box")).value).toBe("projects/app");
});

describe("without a connection", () => {
  const offline = async () => Promise.reject(new TypeError("Failed to fetch"));

  it.each([
    ["Models", "settings=models", ["getModelSlots", "listVendors"]],
    ["Providers", "settings=models&add=provider", ["listVendors"]],
    ["Apps", "settings=apps", ["listApps", "listMcpServers"]],
    ["Skills", "settings=skills", ["listSkills"]],
    ["Vault", "settings=vault", ["listSecrets", "getVaultStatus"]],
    ["Usage", "settings=usage", ["getUsage"]],
    ["Notifications", "settings=notifications", ["getNotificationSettings"]],
    ["Computers", "settings=computers", ["getComputers"]],
    ["Policy of a Bot", "panel=policy", ["getBotSettings"]],
    ["Models of a Bot", "panel=profile&view=models", ["getBotSettings", "getModelSlots", "listVendors"]],
    ["Apps of a Bot", "panel=profile&view=apps", ["getBotSettings", "listApps", "listMcpServers"]],
    ["Skills of a Bot", "panel=profile&view=skills", ["getBotSettings", "listSkills"]],
    ["Computers of a Bot", "panel=profile&view=computers", ["getBotSettings", "getComputers"]],
  ])("the first load of %s ends in an error state", async (_name, search, methods) => {
    await open(`/chat/chief-of-staff?${search}`, Object.fromEntries(methods.map((name) => [name, offline])));
    expect((await screen.findAllByRole("button", { name: /Try again|Retry/ })).length).toBeGreaterThan(0);
    // The text of the browser is not for the User.
    expect(document.body.textContent).not.toContain("Failed to fetch");
  });
});

describe("the place to allow notifications", () => {
  const STATUS = { paired: false, connection: { state: "unpaired" }, folders: [], activeRuns: 0 };
  const bridge = {
    status: async () => STATUS as unknown as BridgeStatus,
    onStatus: async () => () => undefined,
    onSession: async () => () => undefined,
  } as unknown as DesktopBridge;
  const settings = { getNotificationSettings: async () => ({ needsYou: true, doneWhileAway: true }) };
  const PAGE = "/chat/chief-of-staff?settings=notifications";

  it("is the site settings of the browser on web", async () => {
    const push = { permission: () => "denied", isSubscribed: async () => false } as unknown as Platform["push"];
    await open(PAGE, settings, { push });
    expect(await screen.findByText("Allow them in the site settings of this browser.")).toBeTruthy();
  });

  it("is the notification settings of the system on Desktop", async () => {
    const desktop = { ...settings, reportNotificationDevice: async () => ({ state: "on" }) };
    await open(PAGE, desktop, { kind: "desktop", bridge } as Partial<Platform>);
    expect(await screen.findByText(/allow Duck Bot in the notification settings of your system/)).toBeTruthy();
  });

  it("is the phone settings on mobile", async () => {
    await open(PAGE, settings, { kind: "mobile", phonePush: async () => "denied" });
    expect(await screen.findByText("Allow them for Duck Bot in your phone settings.")).toBeTruthy();
  });
});

describe("createGuards", () => {
  it("runs the change only after each guard agrees, and forgets a guard that ended", async () => {
    const guards = createGuards();
    const change = vi.fn();
    guards.run({ pathname: "/", search: {} }, change);
    expect(change).toHaveBeenCalledTimes(1);

    const answer = vi.fn(async () => false);
    const stop = guards.guard(answer);
    guards.guard(async () => true);
    guards.run({ pathname: "/", search: { settings: "vault" } }, change);
    await waitFor(() => expect(answer).toHaveBeenCalledWith({ pathname: "/", search: { settings: "vault" } }));
    expect(change).toHaveBeenCalledTimes(1);
    stop();
    guards.run({ pathname: "/", search: {} }, change);
    await waitFor(() => expect(change).toHaveBeenCalledTimes(2));
  });
});
