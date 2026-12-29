import { NOTIFICATION_CHOICES } from "@duckbot/domain";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { fakeDoStorage } from "../testing/do-sqlite";

/** Who gets a notification after a log out (#226), in the real `UserHub`. */

const sent = vi.hoisted(() => ({
  endpoints: [] as string[],
  payloads: [] as unknown[],
  web: [] as unknown[],
  toasts: [] as unknown[],
}));
vi.mock("agents", () => ({
  getAgentByName: async () => ({ broadcastDeskEvent: async (value: unknown) => void sent.toasts.push(value) }),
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
    return devices.map(({ id }) => ({ id, outcome: "sent" }));
  },
}));
vi.mock("../notifications/web-push", async (original) => ({
  ...(await original<object>()),
  sendWebPush: async (_device: unknown, payload: unknown) => {
    sent.web.push(payload);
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
  const state = { failures: 0, sessions: [] as Session[], work: [] as Promise<unknown>[] };
  const hub = new UserHub(
    { storage, waitUntil: (work: Promise<unknown>) => void state.work.push(work) } as never,
    {
      ENVIRONMENT: "test",
      DB: {
        prepare: (query: string) => ({
          bind: (userId: string) => ({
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
  return { hub, state, notified, oldRecord, records, register };
}

beforeEach(() => {
  for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => void vi.restoreAllMocks());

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

it("sends no buttons for a command or a Skill script, and a click opens the Approval (#267)", async () => {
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
  expect(await push("terminal")).not.toHaveProperty("approval");
  expect(await push("run_skill_script")).not.toHaveProperty("approval");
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
      state: type === "usage-warning" ? "open" : "resolved",
      meta: { source: "Private source" },
      notify,
    });
    for (let i = 0; i < w.state.work.length; i++) await w.state.work[i];
    return { item, android: sent.payloads, web: sent.web, toasts: sent.toasts };
  };
  return put;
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
