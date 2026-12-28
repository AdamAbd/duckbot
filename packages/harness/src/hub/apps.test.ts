import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { HarnessEnv } from "../env";
import { DEV_VAULT_MASTER_KEY } from "../permissions/vault-crypto";
import { fakeDoStorage, tableNames } from "../testing/do-sqlite";
import { createFakeServices } from "../testing/fake-services";

/** The real `UserHub` on fake Durable Object storage, with the fake Composio. */

vi.mock("agents", () => ({
  getAgentByName: async () => undefined,
  Agent: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
    broadcast() {}
    getConnections() {
      return [];
    }
  },
}));
const { UserHub } = await import("./user-hub");

const KEY = "ck-fake-good-0001";
const REJECTED = "ck-fake-rejected-0002";
const BINDING = { host: "composio.fake", header: "x-api-key", scheme: "" };
const start = new Date("2026-12-28T09:00:00.000Z");
const later = () => vi.setSystemTime(Date.now() + 60_000);

function world() {
  const fake = createFakeServices();
  /** Replaces the answer of the fake Composio for one path. */
  const override: { path?: string; answer?: (url: URL) => Response | Promise<Response> } = {};
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (override.answer && url.pathname.includes(override.path!)) return override.answer(url);
    return fake.fetch(input as string, init);
  });
  const storage = fakeDoStorage();
  const hub = new UserHub(
    { storage, waitUntil: () => undefined } as never,
    {
      ENVIRONMENT: "test",
      VAULT_MASTER_KEY: DEV_VAULT_MASTER_KEY,
      COMPOSIO_API_URL: "https://composio.fake",
    } as unknown as HarnessEnv as never,
  );
  Object.assign(hub, { name: "user_1" });
  hub.onStart();
  const save = (value = KEY) =>
    hub.saveSecret({ name: "COMPOSIO_API_KEY", kind: "composio-key", binding: BINDING, value });
  const app = async (toolkit = "gmail") => (await hub.listApps()).find((a) => a.toolkit === toolkit);
  /** The User connected Gmail one minute ago. */
  const connected = async () => {
    await save();
    fake.state.connected.set("gmail", "ca_gmail");
    await hub.refreshApps();
    later();
    return app();
  };
  return { fake, hub, override, save, app, connected, db: storage.db };
}
const dump = (db: DatabaseSync) =>
  JSON.stringify(tableNames(db).map((t) => [t, db.prepare(`SELECT * FROM "${t}"`).all()]));

let logs: string[];
beforeEach(() => {
  vi.useFakeTimers({ now: start, toFake: ["Date"] });
  logs = [];
  for (const level of ["log", "info", "warn", "error"] as const)
    vi.spyOn(console, level).mockImplementation((...args) => void logs.push(JSON.stringify(args)));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Composio Key", () => {
  it("goes into the Vault after Composio accepts it", async () => {
    const w = world();
    await w.save();
    expect(await w.hub.appsConfigured()).toBe(true);
  });

  it("does not enter the Vault, a log or the error when Composio refuses it", async () => {
    const w = world();
    const error = await w.save(REJECTED).catch((e: Error) => e);
    expect(String(error)).toContain("[bad_request] Composio did not accept this key. Copy it again.");
    expect(await w.hub.appsConfigured()).toBe(false);
    expect([String(error), dump(w.db), ...logs].join()).not.toContain(REJECTED);
  });

  it("keeps the working key when the new one is refused", async () => {
    const w = world();
    await w.save();
    await expect(w.save(REJECTED)).rejects.toThrow("did not accept");
    await w.connected();
    expect(w.fake.state.composioKeys.at(-1)).toBe(KEY);
  });

  it.each([
    ["an error of Composio", () => new Response(`{"error":"${KEY}"}`, { status: 500 })],
    ["no network", () => Promise.reject(new Error(`failed with ${KEY}`))],
    ["a timeout", () => Promise.reject(new DOMException("The operation timed out", "TimeoutError"))],
  ])("is not saved after %s, and the text does not blame the key", async (_name, answer) => {
    const w = world();
    Object.assign(w.override, { path: "/connected_accounts", answer });
    const error = await w.save().catch((e: Error) => e);
    expect(String(error)).toContain("Composio did not answer, so the key is not saved.");
    expect(await w.hub.appsConfigured()).toBe(false);
    expect([String(error), dump(w.db), ...logs].join()).not.toContain(KEY);
  });

  it("refuses a value that cannot be a key, without a request", async () => {
    const w = world();
    await expect(w.save("ck-fake\n-0003-ü")).rejects.toThrow("did not accept this key");
    expect(w.fake.state.composioKeys).toEqual([]);
  });
});

describe("an App with an expired sign-in", () => {
  it("needs a sign-in after a complete answer without it, and keeps the date of its connection", async () => {
    const w = world();
    const before = await w.connected();
    expect(before).toMatchObject({ status: "connected", connectedAt: start.toISOString() });
    w.fake.state.connected.clear();
    await w.hub.refreshApps();
    expect(await w.app()).toEqual({ ...before, status: "needs-sign-in" });
    // The new sign-in repairs it.
    w.fake.state.connected.set("gmail", "ca_gmail_2");
    expect((await w.hub.refreshApps()).newlyConnected).toEqual(["gmail"]);
    expect(await w.app()).toMatchObject({ status: "connected" });
  });

  it("tells the Bot after a failed tool if the sign-in is the reason", async () => {
    const w = world();
    await w.connected();
    expect(await w.hub.appSignInExpired("gmail")).toBe(false);
    w.fake.state.connected.clear();
    expect(await w.hub.appSignInExpired("gmail")).toBe(true);
    expect(await w.app()).toMatchObject({ status: "needs-sign-in" });
    // The User never connected this App.
    expect(await w.hub.appSignInExpired("slack")).toBe(false);
  });

  it("needs a sign-in when Composio lists it with another status", async () => {
    const w = world();
    await w.connected();
    const items = [{ slug: "gmail", connected_account: { id: "ca_gmail", status: "EXPIRED" } }];
    Object.assign(w.override, { path: "/toolkits", answer: () => Response.json({ items, next_cursor: null }) });
    await w.hub.refreshApps();
    expect(await w.app()).toMatchObject({ status: "needs-sign-in" });
  });

  it("reads every page before it decides", async () => {
    const w = world();
    const before = await w.connected();
    const answer = (url: URL) =>
      url.searchParams.get("cursor") === "2"
        ? Response.json({ items: [{ slug: "gmail", connected_account: { id: "ca_gmail", status: "ACTIVE" } }] })
        : Response.json({
            items: [{ slug: "slack", connected_account: { id: "ca_s", status: "ACTIVE" } }],
            next_cursor: "2",
          });
    Object.assign(w.override, { path: "/toolkits", answer });
    await w.hub.refreshApps();
    expect(await w.app()).toEqual(before);
    expect(await w.app("slack")).toMatchObject({ status: "connected" });
  });

  const page = (body: object) => () => Response.json(body);
  it.each<[string, (url: URL) => Response | Promise<Response>, boolean]>([
    ["an error", () => new Response("{}", { status: 500 }), true],
    ["a refused key", () => new Response("{}", { status: 401 }), true],
    ["a timeout", () => Promise.reject(new DOMException("The operation timed out", "TimeoutError")), true],
    ["text that is not JSON", () => new Response("<html>"), true],
    [
      "an error on the second page",
      (url) =>
        url.searchParams.has("cursor")
          ? new Response("{}", { status: 502 })
          : Response.json({ items: [], next_cursor: "2" }),
      true,
    ],
    ["no list", page({}), false],
    ["fewer Apps than Composio counts", page({ items: [], next_cursor: null, total_items: 1 }), false],
    ["a cursor that never ends", page({ items: [], next_cursor: "again" }), false],
  ])("stays connected after %s", async (_name, answer, throws) => {
    const w = world();
    const before = await w.connected();
    Object.assign(w.override, { path: "/toolkits", answer });
    const refresh = w.hub.refreshApps();
    if (throws) await expect(refresh).rejects.toThrow();
    else await refresh;
    expect(await w.app()).toEqual(before);
  });

  it("stays disconnected when the answer is older than the `Disconnect`", async () => {
    const w = world();
    await w.connected();
    let send!: (response: Response) => void;
    const asked = new Promise<void>((resolve) => {
      Object.assign(w.override, {
        path: "/toolkits",
        answer: () => (resolve(), new Promise<Response>((r) => (send = r))),
      });
    });
    const old = w.hub.refreshApps();
    await asked;
    w.override.answer = undefined;
    later();
    await w.hub.disconnectApp("gmail");
    send(Response.json({ items: [{ slug: "gmail", connected_account: { id: "ca_gmail", status: "ACTIVE" } }] }));
    await old;
    expect(await w.app()).toBeUndefined();
  });

  it("stays connected when it connected after the question", async () => {
    const w = world();
    await w.save();
    let send!: (response: Response) => void;
    const asked = new Promise<void>((resolve) => {
      Object.assign(w.override, {
        path: "/toolkits",
        answer: () => (resolve(), new Promise<Response>((r) => (send = r))),
      });
    });
    const old = w.hub.refreshApps();
    await asked;
    w.override.answer = undefined;
    later();
    w.fake.state.connected.set("gmail", "ca_gmail");
    await w.hub.refreshApps();
    send(Response.json({ items: [], next_cursor: null }));
    await old;
    expect(await w.app()).toMatchObject({ status: "connected" });
  });
});

it("says what an App can do without a Composio Key", async () => {
  const { hub } = world();
  const gmail = await hub.appDetails("gmail");
  expect(gmail).toMatchObject({ name: "Gmail" });
  expect(gmail!.tools!.map((g) => g.actionClass)).toEqual(["read", "write", "send", "destructive", null]);
  expect(await hub.appDetails("no_such_app")).toBeNull();
});
