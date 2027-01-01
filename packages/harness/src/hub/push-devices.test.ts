import { NOTIFICATION_CHOICES } from "@duckbot/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { fakeDoStorage } from "../testing/do-sqlite";

/** Who gets a notification after a log out (#226), in the real `UserHub`. */

const sent = vi.hoisted(() => ({
  endpoints: [] as string[],
  payloads: [] as unknown[],
  web: [] as unknown[],
  deadline: undefined as (() => number) | undefined,
  timeout: false,
  gone: false,
  fail: false,
  /** Runs while the push service answers. */
  during: null as null | (() => Promise<unknown>),
  toasts: [] as unknown[],
}));
vi.mock("../rpc", () => ({
  agentStub: async () => ({ broadcastDeskEvent: async (value: unknown) => void sent.toasts.push(value) }),
}));
vi.mock("agents", () => ({
  Agent: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));
vi.mock("../notifications/android-push", () => ({
  androidCredentials: () => ({}),
  sendAndroidPush: async (_auth: unknown, devices: Array<{ id: string; endpoint: string }>, payload: unknown) => {
    sent.payloads.push(payload);
    sent.endpoints.push(...devices.map((d) => d.endpoint));
    await sent.during?.();
    return devices.map(({ id }) => ({ id, outcome: sent.gone ? "gone" : sent.fail ? "failed" : "sent" }));
  },
}));
vi.mock("../notifications/web-push", async (original) => ({
  ...(await original<object>()),
  sendWebPush: async (_device: unknown, payload: unknown, _keys: unknown, _send: unknown, deadline?: () => number) => {
    sent.deadline = deadline;
    sent.web.push(payload);
    if (sent.timeout) {
      vi.setSystemTime(Date.now() + 8000);
      throw new DOMException("private endpoint", "TimeoutError");
    }
    return "sent";
  },
}));
const { UserHub } = await import("./user-hub");

interface Session {
  id: string;
  app: string | null;
  user_agent: string | null;
  created_at?: number;
}
const OLD_PHONE = { app: null, user_agent: "okhttp/4.12.0" };
const PHONE = { app: "android", user_agent: "okhttp/4.12.0" };
const BROWSER = { app: null, user_agent: "Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36" };

function world() {
  const storage = fakeDoStorage();
  const state = { timings: [] as unknown[][], failures: 0, sessions: [] as Session[], work: [] as Promise<unknown>[] };
  const relay = {
    watchDesk: vi.fn(async () => true),
    sendDesk: vi.fn(async (_id: string, _kind: string) => {}),
    deskSessions: vi.fn(async (): Promise<string[]> => []),
  };
  const start = () => {
    const hub = new UserHub(
      { storage, waitUntil: (work: Promise<unknown>) => void state.work.push(work) } as never,
      {
        ENVIRONMENT: "test",
        DesktopRelay: { idFromName: String, get: () => relay },
        DB: {
          prepare: (query: string) => ({
            bind: (userId: string, ...params: unknown[]) => ({
              run: async () => {
                if (query.includes("admin_health")) state.timings.push([userId, ...params]);
              },
              first: async () => ({ name: "Alex", slug: "alex" }),
              all: async () => {
                if (query.includes("FROM session") && state.failures-- > 0) throw new Error("D1 is not available");
                return {
                  results:
                    query.includes("FROM session") && userId === "user_1"
                      ? state.sessions.map((s) => ({ created_at: 2, ...s }))
                      : [],
                };
              },
            }),
          }),
        },
      } as never,
    );
    Object.assign(hub, { name: "user_1" });
    hub.onStart();
    return hub;
  };
  const hub = start();
  let n = 0;
  /** The phones that get the notification of a new item in `Needs you`. */
  const notified = async () => {
    sent.endpoints = [];
    await hub.putDeskItem({ type: "secret-request", refId: `r_${++n}`, botId: "bot_1", title: "Key", state: "open" });
    for (let i = 0; i < state.work.length; i++) await state.work[i];
    return sent.endpoints.map((e) => e.replace("fcm:android:", "")).sort();
  };
  const oldRecord = (token: string) =>
    storage.db
      .prepare(
        "INSERT INTO push_subscriptions (id, surface, endpoint, keys, created_at) VALUES (?, 'mobile', ?, NULL, 1)",
      )
      .run(token, `fcm:android:${token}`);
  const records = () => storage.db.prepare("SELECT endpoint FROM push_subscriptions").all().length;
  const register = (token: string, sessionId: string) => hub.registerDevice({ platform: "android", token }, sessionId);
  /** `restart`: the object left the memory, and only its storage stays. */
  return { hub, relay, restart: start, state, notified, oldRecord, records, register };
}

beforeEach(() => {
  Object.assign(sent, { gone: false, fail: false, timeout: false, during: null });
  for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("sends only the ID and kind of a new Approval to the relay", async () => {
  const w = world();
  const item = await w.hub.putDeskItem({
    type: "approval",
    refId: "apr_1",
    botId: "bot_1",
    title: "Private",
    state: "open",
  });
  await Promise.all(w.state.work);
  expect(w.relay.sendDesk.mock.calls).toEqual([[item.id, "approval"]]);
});

it("stops the notifications of a phone when its session is gone, and the other phone keeps them", async () => {
  const w = world();
  w.state.sessions = [
    { id: "s_a", ...PHONE },
    { id: "s_b", ...PHONE },
  ];
  await w.register("phone-a-token-0123", "s_a");
  await w.register("phone-b-token-0123", "s_b");
  expect(await w.notified()).toEqual(["phone-a-token-0123", "phone-b-token-0123"]);
  w.state.sessions = w.state.sessions.slice(1);
  expect(await w.notified()).toEqual(["phone-b-token-0123"]);
  expect(w.records()).toBe(1);

  // The phone signs in again: the same token has a new session.
  w.state.sessions.push({ id: "s_c", ...PHONE });
  await w.register("phone-a-token-0123", "s_c");
  expect(await w.notified()).toEqual(["phone-a-token-0123", "phone-b-token-0123"]);
});

it("opens each full request in Desk without notification buttons (#267)", async () => {
  const w = world();
  w.state.sessions = [{ id: "s_a", ...PHONE }];
  await w.register("phone-a-token-0123", "s_a");
  const push = async (toolName: string) => {
    sent.payloads = [];
    const input = { type: "approval", refId: `apr_${toolName}`, botId: "bot_1", title: "Run", meta: { toolName } };
    const item = await w.hub.putDeskItem(input);
    for (let i = 0; i < w.state.work.length; i++) await w.state.work[i];
    expect(sent.payloads).toMatchObject([{ kind: "approval-needed", url: `/desk?item=${item.id}` }]);
    return sent.payloads[0];
  };
  for (const tool of [
    "terminal",
    "run_skill_script",
    "publish_report",
    "send_email",
    "use_app_tool",
    "use_app_tool_with_approval",
    "choose_app_account",
    "use_mcp_tool",
    "create_trigger",
    "pause_trigger",
    "create_routine",
  ]) {
    expect(await push(tool), tool).not.toHaveProperty("approval");
  }
  expect(await push("echo_send")).toHaveProperty("approval.id", "apr_echo_send");
});

it("keeps a record from before #226 until no sign-in from that time is left", async () => {
  const w = world();
  w.oldRecord("old-phone-token-0123");
  w.state.sessions = [
    { id: "s_old", ...OLD_PHONE },
    { id: "s_web", ...BROWSER },
  ];
  expect(await w.notified()).toEqual(["old-phone-token-0123"]);
  // The app starts again and saves its session. The log out of the phone then stops it at once.
  await w.register("old-phone-token-0123", "s_old");
  w.state.sessions = [{ id: "s_web", ...BROWSER }];
  expect(await w.notified()).toEqual([]);

  // Also a phone that did not start again, after a password reset ended each session.
  w.oldRecord("sleeping-phone");
  w.state.sessions = [{ id: "s_new", ...PHONE }];
  expect(await w.notified()).toEqual([]);
  expect(w.records()).toBe(0);
});

it("keeps the old record of a phone that said its name but could not save the token", async () => {
  const w = world();
  w.oldRecord("old-phone-token-0123");
  w.state.sessions = [{ id: "s_old", ...PHONE, created_at: 0 }];
  expect(await w.notified()).toEqual(["old-phone-token-0123"]);
});

it("does not keep an old record for a different phone that saved its own", async () => {
  const w = world();
  w.oldRecord("ended-phone");
  w.state.sessions = [{ id: "s_b", ...OLD_PHONE }];
  await w.register("phone-b-token-0123", "s_b");
  expect(await w.notified()).toEqual(["phone-b-token-0123"]);
});

it("notifies also when D1 fails one time", async () => {
  const w = world();
  w.state.sessions = [{ id: "s_a", ...PHONE }];
  await w.register("phone-a-token-0123", "s_a");
  w.state.failures = 1;
  expect(await w.notified()).toEqual(["phone-a-token-0123"]);
});

it("keeps that the User saw a request in the open chat, and finds an item by its Approval (#223)", async () => {
  const w = world();
  const put = (refId: string, notify?: boolean) =>
    w.hub.putDeskItem({
      type: "approval",
      refId,
      botId: "bot_1",
      title: "Send",
      meta: { toolName: "echo_send" },
      notify,
    });
  expect((await put("apr_seen", false)).meta).toMatchObject({ quiet: "1", toolName: "echo_send" });
  // The Bot can repeat the call after the User left the chat.
  expect((await put("apr_seen", true)).meta).toHaveProperty("quiet");
  const alerted = await put("apr_new");
  expect(alerted.meta).not.toHaveProperty("quiet");
  expect((await put("apr_new", false)).meta).not.toHaveProperty("quiet");

  await w.hub.setDeskItemState("approval", "apr_new", "resolved");
  await w.hub.dismissDeskItem(alerted.id);
  expect(await w.hub.getDeskItem(alerted.id)).toMatchObject({ refId: "apr_new", state: "resolved" });
  expect((await w.hub.getDeskItem("apr_new"))?.id).toBe(alerted.id);
  expect(await w.hub.getDeskItem("apr_unknown")).toBeNull();
});

/** One phone and one browser. `put` gives what each of them gets for one call. */
async function devices(choice: keyof typeof NOTIFICATION_CHOICES) {
  const w = world();
  w.state.sessions = [
    { id: "s_a", ...PHONE },
    { id: "s_b", ...BROWSER },
  ];
  await w.register("phone-a-token-0123", "s_a");
  const keys = { p256dh: "p".repeat(40), auth: "a".repeat(16) };
  await w.hub.savePushSubscription({ surface: "web", endpoint: "https://push.example.com/b", keys }, "s_b");
  await w.hub.updateNotificationSettings(NOTIFICATION_CHOICES[choice]);
  const put = async (type: string, refId: string, notify?: boolean) => {
    Object.assign(sent, { payloads: [], web: [], toasts: [] });
    const item = await w.hub.putDeskItem({
      type,
      refId,
      botId: "bot_1",
      title: "Private title",
      body: "Private text",
      state: ["routine", "channel-reply", "dreaming"].includes(type) ? "resolved" : "open",
      meta: { source: "Private source" },
      notify,
    });
    for (let i = 0; i < w.state.work.length; i++) await w.state.work[i];
    return { item, android: sent.payloads, web: sent.web, toasts: sent.toasts };
  };
  return Object.assign(put, { hub: w.hub, relay: w.relay, restart: w.restart, state: w.state });
}

it.each([
  ["routine", "routine-result"],
  ["channel-reply", "channel-reply"],
])("sends one push for a %s to each device with `Everything`, without its text (#228)", async (type, kind) => {
  const put = await devices("everything");
  const first = await put(type, "ref_1");
  const payload = {
    kind,
    title: "Alex",
    body: "Finished something.",
    url: `/desk?item=${first.item.id}`,
    deskItemId: first.item.id,
  };
  expect(first.android).toEqual([payload]);
  expect(first.web).toEqual([payload]);
  expect(first.toasts).toMatchObject([{ kind, body: "Finished something." }]);
  // An update of the same item.
  expect(await put(type, "ref_1")).toMatchObject({ android: [], web: [], toasts: [] });
  for (const choice of ["needs-you", "nothing"] as const)
    expect(await (await devices(choice))(type, "ref_1")).toMatchObject({ android: [], web: [] });
});

it("sends no push for a result that the User sees now, but one for the first later reply in the Thread (#228)", async () => {
  const put = await devices("everything");
  expect(await put("channel-reply", "thr_1", false)).toMatchObject({ android: [], web: [] });
  expect(await put("channel-reply", "thr_1", false)).toMatchObject({ android: [], web: [] });
  const later = await put("channel-reply", "thr_1", true);
  expect(later.item.meta).not.toHaveProperty("quiet");
  expect([later.android.length, later.web.length]).toEqual([1, 1]);
  expect(await put("channel-reply", "thr_1", true)).toMatchObject({ android: [], web: [] });
  expect(await put("channel-reply", "thr_1", false)).toMatchObject({ android: [], web: [] });

  // A Run has one result: a repeated call is no news.
  expect(await put("routine", "run_1", false)).toMatchObject({ android: [], web: [] });
  expect(await put("routine", "run_1", true)).toMatchObject({ android: [], web: [] });
});

it("sends no push for a usage warning or a Dreaming summary, and the Toast of a warning says what it is (#228)", async () => {
  const put = await devices("everything");
  const warning = await put("usage-warning", "u_1");
  expect(warning).toMatchObject({ android: [], web: [], toasts: [{ body: "A usage limit is close." }] });
  expect(await put("dreaming", "d_1")).toMatchObject({ android: [], web: [] });
});

describe("the switch of each device (#232)", () => {
  const A = "phone-a-token-0123";
  async function onePhone() {
    const w = world();
    w.state.sessions = [{ id: "s_a", ...PHONE }];
    await w.register(A, "s_a");
    const states = async () => (await w.hub.notificationDevices()).map((d) => d.state);
    const [device] = await w.hub.notificationDevices();
    return { ...w, states, id: device!.id };
  }

  it("turns a phone off from another device, and on again", async () => {
    const w = await onePhone();
    await w.hub.switchDevice(w.id, false);
    expect([await w.notified(), await w.states()]).toEqual([[], ["off"]]);
    await w.hub.switchDevice(w.id, true);
    expect([await w.notified(), await w.states()]).toEqual([[A], ["on"]]);
  });

  it("gives no push address and no token", async () => {
    const w = await onePhone();
    expect(JSON.stringify(await w.hub.notificationDevices())).not.toContain(A);
  });

  it("keeps an off phone off when its app starts again, also with a new token", async () => {
    const w = await onePhone();
    await w.hub.switchDevice(w.id, false);
    expect(await w.register(A, "s_a")).toEqual({ ok: true, enabled: false });
    // An earlier app removes its old token first. This one does not.
    expect(await w.hub.removeDevice(A)).toEqual({ ok: true, enabled: false });
    expect(await w.states()).toEqual([]);
    expect(await w.register("phone-a-token-4567", "s_a")).toMatchObject({ enabled: false });
    expect(await w.register("phone-a-token-89ab", "s_a")).toMatchObject({ enabled: false });
    expect([await w.notified(), w.records()]).toEqual([[], 1]);
  });

  it("lets the switch of an earlier app turn it off and on", async () => {
    const w = await onePhone();
    await w.hub.switchDevice(w.id, false);
    await w.hub.removeDevice(A);
    expect(await w.states()).toEqual([]);
    expect(await w.register(A, "s_a")).toMatchObject({ enabled: true });
    expect(await w.notified()).toEqual([A]);
  });

  it("uses the state on the device only for a new record, or when the User changes it there", async () => {
    const w = await onePhone();
    const save = (more: object) => w.hub.registerDevice({ platform: "android", token: A, ...more }, "s_a");
    expect(await save({ enabled: false })).toMatchObject({ enabled: true });
    expect(await save({ enabled: false, changed: true })).toMatchObject({ enabled: false });
    expect(await save({ enabled: true })).toMatchObject({ enabled: false });
    w.state.sessions.push({ id: "s_b", ...PHONE });
    const other = { platform: "android", token: "phone-b-token-0123", enabled: false };
    expect(await w.hub.registerDevice(other, "s_b")).toMatchObject({ enabled: false });
  });

  it("moves the choice of a Desktop one time, and other devices can then change it", async () => {
    const w = world();
    w.state.sessions = [{ id: "s_d", app: "desktop", user_agent: null }];
    const start = (state: string, more = {}) => w.hub.reportDevice({ surface: "desktop", state, ...more }, "s_d");
    expect(await start("off")).toEqual({ state: "off" });
    const [desktop] = await w.hub.notificationDevices();
    expect(desktop).toMatchObject({ app: "desktop", state: "off", sessionId: "s_d" });
    await w.hub.switchDevice(desktop!.id, true);
    expect(await start("off")).toEqual({ state: "on" });
    expect(await start("off", { changed: true })).toEqual({ state: "off" });
    expect(await start("on")).toEqual({ state: "off" });
    expect(w.records()).toBe(1);
  });

  it("lets only a blocked device change itself, and keeps its switch", async () => {
    const w = await onePhone();
    await w.hub.switchDevice(w.id, false);
    const report = (state: string) => w.hub.reportDevice({ surface: "mobile", state }, "s_a");
    expect(await report("blocked")).toEqual({ state: "blocked" });
    await expect(w.hub.switchDevice(w.id, true)).rejects.toThrow("[conflict]");
    expect([await w.notified(), await w.states()]).toEqual([[], ["blocked"]]);
    // The User allows it on the phone.
    expect(await w.register(A, "s_a")).toMatchObject({ enabled: false });
    expect(await w.states()).toEqual(["off"]);
  });

  it("keeps the switch of a device that the server first knows as blocked", async () => {
    const w = world();
    w.state.sessions = [{ id: "s_a", ...PHONE }];
    await w.hub.reportDevice({ surface: "mobile", state: "blocked", enabled: false }, "s_a");
    expect(await w.register(A, "s_a")).toMatchObject({ enabled: false });
  });

  it("shows a blocked browser without an address, and removes it when it does not block any more", async () => {
    const w = world();
    w.state.sessions = [{ id: "s_w", ...BROWSER }];
    const report = (state: string) => w.hub.reportDevice({ surface: "web", state }, "s_w");
    expect(await report("on")).toEqual({ state: "unregistered" });
    expect(w.records()).toBe(0);
    await report("blocked");
    expect(await w.hub.notificationDevices()).toMatchObject([{ app: "web", state: "blocked" }]);
    // Nothing can reach it, so no other device can turn it on.
    expect(await report("on")).toEqual({ state: "unregistered" });
    expect(await w.hub.notificationDevices()).toEqual([]);
  });

  it("removes a device that is gone at the push service, but not its new token", async () => {
    const w = await onePhone();
    sent.gone = true;
    sent.during = () => w.register("phone-a-token-4567", "s_a");
    await w.notified();
    expect(w.records()).toBe(1);
    sent.during = null;
    await w.notified();
    expect(await w.states()).toEqual([]);
    await expect(w.hub.switchDevice(w.id, true)).rejects.toThrow("[not_found]");
  });

  it("removes a device after its log out", async () => {
    const w = await onePhone();
    w.state.sessions = [];
    expect(await w.states()).toEqual([]);
    await expect(w.hub.switchDevice(w.id, true)).rejects.toThrow("[not_found]");
  });
});

/** 22:00 to 07:00 in Jakarta (UTC+7) with a fake clock. */
async function quietHours() {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T14:59:00Z") });
  const put = await devices("everything");
  await put.hub.setTimezone("Asia/Jakarta");
  await put.hub.updateNotificationSettings({ quietHours: { start: "22:00", end: "07:00", enabled: true } });
  return put;
}

describe("quiet hours (#237)", () => {
  it("puts an Approval in Desk without a notification, and sends nothing after the range", async () => {
    const put = await quietHours();
    expect(await put("secret-request", "before")).toMatchObject({ android: [{}], web: [{}] });
    expect((await put.hub.getNotificationSettings()).quietNow).toBe(false);

    vi.setSystemTime(new Date("2026-12-11T17:30:00Z"));
    expect((await put.hub.getNotificationSettings()).quietNow).toBe(true);
    const night = await put("approval", "apr_1");
    expect(night).toMatchObject({ android: [], web: [], toasts: [{ kind: null }] });
    // The Desktop shows no alert for it later, also after its computer slept.
    expect(night.item.meta).toHaveProperty("quiet");
    expect((await put.hub.listDesk()).needsYou.map((i) => i.refId)).toContain("apr_1");

    vi.setSystemTime(new Date("2026-12-12T00:00:00Z"));
    // The Bot writes the same item again.
    expect(await put("approval", "apr_1")).toMatchObject({ android: [], web: [] });
    const day = await put("secret-request", "after");
    expect([day.android.length, day.web.length]).toEqual([1, 1]);
  });

  it("checks again just before the send", async () => {
    const put = await quietHours();
    // 22:00 comes while D1 answers.
    const hub = put.hub as unknown as { devicesOn: () => Promise<unknown[]> };
    const devicesOn = hub.devicesOn.bind(put.hub);
    vi.spyOn(hub, "devicesOn").mockImplementation(async () => {
      vi.setSystemTime(new Date("2026-12-11T15:00:00Z"));
      return devicesOn();
    });
    expect(await put("secret-request", "late")).toMatchObject({ android: [], web: [] });
  });

  it("uses the Time zone of the User after a change", async () => {
    const put = await quietHours();
    vi.setSystemTime(new Date("2026-12-11T17:30:00Z"));
    // 18:30 in Berlin.
    await put.hub.setTimezone("Europe/Berlin");
    expect((await put("secret-request", "berlin")).android).toHaveLength(1);
    vi.setSystemTime(new Date("2026-12-11T21:00:00Z"));
    expect((await put("secret-request", "berlin_night")).android).toHaveLength(0);
    await put.hub.setTimezone("Asia/Jakarta");
    vi.setSystemTime(new Date("2026-12-12T00:30:00Z"));
    expect((await put("secret-request", "jakarta")).android).toHaveLength(1);
  });

  it("is no range when it is off or when the start is the end", async () => {
    const put = await quietHours();
    vi.setSystemTime(new Date("2026-12-11T17:30:00Z"));
    await put.hub.updateNotificationSettings({ quietHours: { enabled: false } });
    expect((await put("secret-request", "off")).android).toHaveLength(1);
    await put.hub.updateNotificationSettings({ quietHours: { enabled: true, end: "22:00" } });
    expect((await put("secret-request", "same")).android).toHaveLength(1);
  });

  it("notifies of the first reply after the range in a Thread from the night", async () => {
    const put = await quietHours();
    vi.setSystemTime(new Date("2026-12-11T17:30:00Z"));
    expect((await put("channel-reply", "thr_1")).android).toHaveLength(0);
    vi.setSystemTime(new Date("2026-12-12T01:00:00Z"));
    expect((await put("channel-reply", "thr_1")).android).toHaveLength(1);
  });
});

describe("`Send a test` (#237)", () => {
  const TEST = { kind: "test", title: "Duck Bot", body: "This is a test. Notifications work here.", url: "/desk" };
  /** Also a Desktop that is on. It is open after `check`. */
  async function withDesktop() {
    const put = await quietHours();
    put.state.sessions.push({ id: "s_d", app: "desktop", user_agent: null });
    await put.hub.reportDevice({ surface: "desktop", state: "on" }, "s_d");
    vi.setSystemTime(new Date("2026-12-11T17:30:00Z"));
    const w = {
      hub: put.hub,
      relay: put.relay,
      restart: () => void (w.hub = put.restart()),
      test: () => {
        Object.assign(sent, { payloads: [], web: [], endpoints: [] });
        return w.hub.sendTestNotification();
      },
      /** The Desktop asks for Desk. */
      check: async () => (await w.hub.listDesk({}, "s_d")).tests,
    };
    return w;
  }

  it("counts a connected Desktop after ten idle minutes and delivers its test through signed-in Desk", async () => {
    const w = await withDesktop();
    expect(await w.hub.listDesk({}, "s_d", "connection")).toMatchObject({ live: true });
    expect(w.relay.watchDesk).toHaveBeenCalledWith("connection", "s_d");
    vi.setSystemTime(Date.now() + 600_000);
    w.relay.deskSessions.mockResolvedValue(["s_d"]);
    expect(await w.test()).toEqual({ sent: 3, closed: 0, failed: 0 });
    const [id] = (await w.hub.listDesk({}, "s_d", "connection")).tests!;
    expect(w.relay.sendDesk).toHaveBeenCalledWith(id, "test");
    expect(await w.hub.listDesk({}, "other")).not.toHaveProperty("tests");
    w.relay.deskSessions.mockResolvedValue([]);
    expect(await w.test()).toMatchObject({ closed: 1 });
  });

  it("arrives on each device that is on, also in the quiet hours", async () => {
    const w = await withDesktop();
    expect(await w.check()).toBeUndefined();
    expect(await w.test()).toEqual({ sent: 3, closed: 0, failed: 0 });
    expect([sent.payloads, sent.web]).toEqual([[TEST], [TEST]]);
    const [id] = (await w.check())!;
    expect(id).toMatch(/^test_/);
    // The Desktop knows the ID, so a lost answer or a second window gives no second alert.
    expect(await w.check()).toEqual([id]);
    // A second test before the next check of the Desktop.
    await w.test();
    expect(await w.check()).toHaveLength(2);
    // Another Surface reads Desk without it.
    expect(await w.hub.listDesk()).not.toHaveProperty("tests");
    vi.setSystemTime(new Date("2026-12-11T17:33:00Z"));
    expect(await w.check()).toBeUndefined();
  });

  it("keeps the tests and the open Desktops when the object leaves the memory, and the Desktop sleeps for a time", async () => {
    const w = await withDesktop();
    await w.check();
    w.restart();
    vi.setSystemTime(new Date("2026-12-11T17:30:25Z"));
    expect(await w.test()).toMatchObject({ sent: 3, closed: 0 });
    w.restart();
    vi.setSystemTime(new Date("2026-12-11T17:31:30Z"));
    expect(await w.check()).toHaveLength(1);
  });

  it("does not count a closed Desktop, an off device, or a failed push as sent", async () => {
    const w = await withDesktop();
    expect(await w.test()).toEqual({ sent: 2, closed: 1, failed: 0 });
    await w.check();
    // It does not get a test from before its start.
    expect(await w.check()).toBeUndefined();
    vi.setSystemTime(new Date("2026-12-11T17:31:00Z"));
    expect(await w.test()).toMatchObject({ closed: 1 });
    sent.fail = true;
    expect(await w.test()).toEqual({ sent: 1, closed: 1, failed: 1 });
    for (const { id } of await w.hub.notificationDevices()) await w.hub.switchDevice(id, false);
    await w.check();
    expect(await w.test()).toEqual({ sent: 0, closed: 0, failed: 0 });
    expect([sent.endpoints, sent.web, await w.check()]).toEqual([[], [], undefined]);
  });

  it("sends nothing with `Nothing`", async () => {
    const w = await withDesktop();
    await w.hub.updateNotificationSettings(NOTIFICATION_CHOICES.nothing);
    await expect(w.test()).rejects.toThrow("[conflict]");
    expect(sent.payloads).toEqual([]);
  });
});

it("measures a Web Push timeout without counting a delivery or recording private details", async () => {
  const now = Date.parse("2026-12-30T12:00Z");
  vi.useFakeTimers({ toFake: ["Date"], now });
  const w = world();
  w.state.sessions = [{ id: "s_b", ...BROWSER }];
  const keys = { p256dh: "p".repeat(40), auth: "a".repeat(16) };
  await w.hub.savePushSubscription({ surface: "web", endpoint: "https://push.example.com/b", keys }, "s_b");
  sent.timeout = true;
  expect(await w.hub.sendTestNotification()).toEqual({ sent: 0, closed: 0, failed: 1 });
  await Promise.all(w.state.work);
  expect(w.state.timings).toEqual([["Notifications", now + 8000, 8000]]);
});

it("uses a stable Bot ID for Web Push and Android (#360)", async () => {
  const put = await devices("everything");
  const result = await put("approval", "apr_123");
  expect(sent.deadline?.()).toBe(Date.parse(result.item.createdAt) + 86400000);
  await put.hub.setDeskItemState("approval", "apr_123", "resolved");
  expect(sent.deadline?.()).toBe(0);
  expect(result.web).toMatchObject([{ approval: { bot: "bot_1", id: "apr_123" } }]);
  expect(result.android).toMatchObject([{ approval: { bot: "bot_1", id: "apr_123" } }]);
});
