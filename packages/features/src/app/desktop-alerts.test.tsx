// @vitest-environment jsdom
import { ApiClientProvider, PlatformProvider, createBrowserPlatform, type Platform } from "@duckbot/data";
import { NOTIFICATION_CHOICES, type NotificationChoice } from "@duckbot/domain";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { BOT, USER, fakeClient, fakeStorage } from "../screens/settings/test-utils";
import { FeaturesRoot } from "./config";
import { DesktopAlerts } from "./desktop-alerts";

const item = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  type: "approval",
  botId: BOT.id,
  refId: `apr_${id}`,
  title: "Send",
  body: "",
  state: "open",
  meta: { toolName: "echo_send" },
  createdAt: "2026-12-29T10:00:00.000Z",
  updatedAt: "2026-12-29T10:00:00.000Z",
  ...more,
});
type Item = ReturnType<typeof item>;

let server: {
  items: Item[];
  choice: NotificationChoice;
  failures: number;
  offline: boolean;
  /** The switch of this Desktop. Null: the server does not know it. */
  on: boolean | null;
  switchFails: boolean;
  quietNow: boolean;
  tests?: string[];
  afterRead?: (hint: () => void) => Promise<void>;
};
let values: Map<string, string>;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-29T10:30:00.000Z") });
  server = {
    items: [],
    choice: "needs-you",
    failures: 0,
    offline: false,
    on: null,
    switchFails: false,
    quietNow: false,
  };
  values = new Map();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
/** The next check of Desk. */
const check = () => wait(31_000);

/** One window of the app on a page without a chat. */
async function openWindow(kind: Platform["kind"] = "desktop", live?: boolean) {
  let change = (_value: unknown) => {};
  let hint = () => {};
  const online = (deskConnection: string) => ({ connection: { state: "online", deskConnection } });
  const bridge =
    live === undefined
      ? undefined
      : ({
          status: async () => online("first"),
          onStatus: async (fn: typeof change) => {
            change = fn;
            return () => {};
          },
          onDesk: async (fn: typeof hint) => {
            hint = fn;
            return () => {};
          },
        } as unknown as Platform["bridge"]);
  const notify = vi.fn(async (_input: Parameters<Platform["notify"]>[0]) => undefined);
  const listDesk = vi.fn(async () => {
    if (server.offline) throw new Error("offline");
    const view = {
      live,
      needsYou: server.items.filter((i) => i.state === "open"),
      doneWhileAway: server.items.filter((i) => i.state !== "open"),
      ...(server.tests ? { tests: server.tests } : {}),
    };
    await server.afterRead?.(hint);
    return view;
  });
  const userActivity = vi.fn(async () => ({ ok: true }));
  const client = fakeClient({
    userActivity,
    me: async () => ({ user: USER, bots: [BOT] }),
    listBots: async () => [BOT],
    listDesk,
    getNotificationSettings: async () => {
      if (server.failures-- > 0) throw new Error("offline");
      return { ...NOTIFICATION_CHOICES[server.choice], quietNow: server.quietNow };
    },
    reportNotificationDevice: async ({ state }: { state: string }) => {
      if (server.switchFails) throw new Error("offline");
      server.on ??= state === "on";
      return { state: server.on ? "on" : "off" };
    },
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ApiClientProvider client={client}>
        <PlatformProvider platform={{ ...createBrowserPlatform(), kind, notify, bridge }}>
          <FeaturesRoot config={{ storage: fakeStorage(values) }}>
            <DesktopAlerts />
          </FeaturesRoot>
        </PlatformProvider>
      </ApiClientProvider>
    </QueryClientProvider>,
  );
  if (kind === "desktop") await waitFor(() => expect(listDesk).toHaveBeenCalled());
  await wait(100);
  return {
    notify,
    userActivity,
    listDesk,
    hint: () => hint(),
    offline: () => change({ connection: { state: "offline" } }),
    reconnect: () => change(online("second")),
    ids: () => notify.mock.calls.map(([n]) => n.deskItemId),
  };
}

it("shows one alert for a new item, and none for the items from before the start", async () => {
  server.items = [item("old")];
  const app = await openWindow();
  await check();
  expect(app.notify).not.toHaveBeenCalled();

  server.items = [item("new"), ...server.items];
  await check();
  await check();
  expect(app.notify).toHaveBeenCalledTimes(1);
  expect(app.notify).toHaveBeenCalledWith({
    title: BOT.name,
    body: "Needs your approval.",
    deskItemId: "new",
    approval: { deskItemId: "new", bot: BOT.slug },
  });
});

it("shows one alert with two open windows", async () => {
  const [a, b] = [await openWindow(), await openWindow()];
  server.items = [item("new")];
  await check();
  expect([...a.ids(), ...b.ids()]).toEqual(["new"]);
});

it("has no buttons for a request that the User must read first", async () => {
  const app = await openWindow();
  server.items = [item("command", { meta: { toolName: "terminal" } })];
  await check();
  expect(app.ids()).toEqual(["command"]);
  expect(app.notify.mock.calls[0]![0]).not.toHaveProperty("approval");
});

it("obeys the card that is saved now, and the switch of this Desktop", async () => {
  const app = await openWindow();
  server.choice = "nothing";
  server.items = [item("a")];
  await check();
  server.choice = "everything";
  server.items = [item("b", { type: "routine", state: "resolved" }), ...server.items];
  await check();
  expect(app.ids()).toEqual(["b"]);

  // Another device turns this Desktop off.
  server.on = false;
  server.items = [item("c"), ...server.items];
  await check();
  // The alert of that time does not come later.
  server.on = true;
  await check();
  expect(app.ids()).toEqual(["b"]);
  server.items = [item("d"), ...server.items];
  await check();
  expect(app.ids()).toEqual(["b", "d"]);
});

it("tries again when it cannot read the card, also if Desk did not change", async () => {
  const app = await openWindow();
  server.failures = 1;
  server.items = [item("new")];
  await check();
  expect(app.notify).not.toHaveBeenCalled();
  await check();
  expect(app.ids()).toEqual(["new"]);
});

it("shows no alert for an old result that comes back into the list", async () => {
  server.choice = "everything";
  server.items = [item("newest", { type: "routine", state: "resolved" })];
  const app = await openWindow();
  const old = "2026-12-01T10:00:00.000Z";
  server.items = [item("old", { type: "routine", state: "resolved", createdAt: old, updatedAt: old })];
  await check();
  expect(app.notify).not.toHaveBeenCalled();
});

it("shows an alert for an item from after the start, also when Desk first loads later", async () => {
  server.offline = true;
  const app = await openWindow();
  server.offline = false;
  const at = "2026-12-29T10:30:20.000Z";
  server.items = [item("new", { createdAt: at, updatedAt: at }), item("old")];
  await check();
  expect(app.ids()).toEqual(["new"]);
});

it("shows no alert for a reply in the open Channel, but one for the first later reply (#228)", async () => {
  server.choice = "everything";
  // The Thread is older than the newest item from before the start.
  const at = "2026-12-20T10:00:00.000Z";
  const reply = (meta: Record<string, string>) =>
    item("thread", { type: "channel-reply", state: "resolved", createdAt: at, meta } as never);
  server.items = [item("old"), reply({ quiet: "1" })];
  const app = await openWindow();
  await check();
  expect(app.notify).not.toHaveBeenCalled();
  server.items = [item("old"), reply({})];
  await check();
  await check();
  expect(app.ids()).toEqual(["thread"]);
});

it("does nothing on web, which has Web Push", async () => {
  const app = await openWindow("web");
  await check();
  expect(app.listDesk).not.toHaveBeenCalled();
});

it.each(["on", "off"])(
  "moves the choice `%s` of an earlier version to the server and does not change it (#232)",
  async (choice) => {
    values.set("duckbot.deviceEnabled", choice);
    const app = await openWindow();
    await waitFor(() => expect(server.on).toBe(choice === "on"));
    server.items = [item("new")];
    await check();
    expect(app.ids()).toEqual(choice === "on" ? ["new"] : []);
  },
);

it("shows no alert until the server says that this Desktop is on (#232)", async () => {
  server.on = false;
  server.switchFails = true;
  const app = await openWindow();
  server.items = [item("new")];
  await check();
  expect(app.notify).not.toHaveBeenCalled();
  server.switchFails = false;
  await check();
  expect(app.notify).not.toHaveBeenCalled();
  expect(values.get("duckbot.deviceEnabled")).toBe("off");
  // A new sign-in starts with this state.
  server.on = null;
  await openWindow();
  await waitFor(() => expect(server.on).toBe(false));
});

it("shows no alert in the quiet hours, and not after them (#237)", async () => {
  const app = await openWindow();
  server.quietNow = true;
  // From just before the range, and from the range.
  server.items = [item("a"), item("b", { meta: { quiet: "1" } })];
  await check();
  server.quietNow = false;
  await check();
  expect(app.notify).not.toHaveBeenCalled();
  server.items = [item("c"), ...server.items];
  await check();
  expect(app.ids()).toEqual(["c"]);
});

it("shows a test one time, also in the quiet hours and with two windows (#237)", async () => {
  const [a, b] = [await openWindow(), await openWindow()];
  expect(a.listDesk).toHaveBeenCalledWith({ desktop: "1" });
  Object.assign(server, { quietNow: true, tests: ["test_1"] });
  await check();
  await check();
  const shown = [...a.notify.mock.calls, ...b.notify.mock.calls];
  expect(shown).toEqual([[{ title: "Duck Bot", body: "This is a test. Notifications work here." }]]);
  // Two tests between two checks.
  server.tests = ["test_1", "test_2", "test_3"];
  await check();
  expect(a.notify.mock.calls.length + b.notify.mock.calls.length).toBe(3);
});

it("checks once in ten idle minutes and alerts within two seconds of the live event", async () => {
  const app = await openWindow("desktop", true);
  await wait(600_000);
  expect(app.listDesk).toHaveBeenCalledTimes(1);
  expect(app.listDesk).toHaveBeenCalledWith({ desktop: "1", deskConnection: "first" });
  server.items = [item("new")];
  act(app.hint);
  await wait(1_900);
  expect(app.ids()).toEqual(["new"]);
  act(app.hint);
  await wait(100);
  expect(app.ids()).toEqual(["new"]);
});

it("checks once on return and skips answered and dismissed Approvals", async () => {
  const app = await openWindow("desktop", true);
  act(app.offline);
  await wait(100);
  server.items = [item("open"), item("answered", { state: "resolved" })];
  act(app.reconnect);
  await wait(500);
  expect(app.ids()).toEqual(["open"]);
  expect(app.listDesk).toHaveBeenCalledTimes(2);
  expect(app.listDesk).toHaveBeenLastCalledWith({ desktop: "1", deskConnection: "second" });
});

it("keeps polling until the server confirms the connection", async () => {
  const app = await openWindow("desktop", false);
  server.items = [item("fallback")];
  await check();
  expect(app.ids()).toEqual(["fallback"]);
});

it("checks again when a live item arrives during the first Desk read", async () => {
  server.afterRead = async (hint) => {
    delete server.afterRead;
    await new Promise((resolve) => setTimeout(resolve, 50));
    server.items = [item("during", { createdAt: new Date().toISOString() })];
    hint();
  };
  const app = await openWindow("desktop", true);
  await wait(500);
  expect(app.ids()).toEqual(["during"]);
});

it("tries a failed settings read again on a live Desktop", async () => {
  const app = await openWindow("desktop", true);
  server.failures = 1;
  server.items = [item("retry")];
  act(app.hint);
  await wait(100);
  expect(app.ids()).toEqual([]);
  await check();
  expect(app.ids()).toEqual(["retry"]);
  await check();
  expect(app.listDesk).toHaveBeenCalledTimes(3);
});

it("reports a Surface open and the first focus after an hour", async () => {
  vi.setSystemTime(new Date("2027-01-01T10:30:00Z"));
  const { userActivity } = await openWindow("web");
  expect(userActivity).toHaveBeenCalledTimes(1);
  const start = Date.now();
  for (const offset of [1000, 3500000, 3601000]) {
    vi.setSystemTime(start + offset);
    await act(async () => focusManager.onFocus());
  }
  expect(userActivity).toHaveBeenCalledTimes(2);
});
