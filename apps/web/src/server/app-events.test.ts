import type { AnyRoute } from "@tanstack/react-router";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Proactivity } from "../../../../packages/harness/src/proactivity/engine";
import { DEV_VAULT_MASTER_KEY } from "../../../../packages/harness/src/permissions/vault-crypto";
import { fakeDoStorage, tableNames } from "../../../../packages/harness/src/testing/do-sqlite";
import type { TurnModel } from "../../../../packages/harness/src/turn/run-turn";
import { testD1 } from "./test-d1";

/** An App event from the webhook route to the Bots (#303): the real route, D1 statements, `UserHub` and `BotAgent`. */
const h = vi.hoisted(() => ({
  env: { BETTER_AUTH_SECRET: "test-only-secret-0000000000000000" } as Record<string, unknown>,
  get: (_kind: string, _name: string): unknown => undefined,
}));
vi.mock("./env", () => ({ env: h.env, isDevelopment: () => false }));
vi.mock("cloudflare:workers", () => ({ env: h.env, DurableObject: class {}, waitUntil: () => {} }));
vi.mock("@duckbot/harness/rpc", () => ({
  agentStub: async (kind: string, name: string) => h.get(kind, name),
}));
vi.mock("agents", () => ({
  Agent: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
    broadcast() {}
    getConnection() {}
    getConnections() {
      return [];
    }
    keepAliveWhile<T>(work: () => Promise<T>) {
      return work();
    }
    async schedule() {
      return { id: crypto.randomUUID() };
    }
    async getSchedules() {
      return [];
    }
    async listSchedules() {
      return [];
    }
    async getScheduleById() {}
    async cancelSchedule() {
      return true;
    }
  },
}));
const { d1, binding } = testD1();
h.env["DB"] = binding;

const { BotAgent, echoModel, signWebhook, UserHub } = await import("@duckbot/harness");
const { accountAccess } = await import("./account-deletion");
const { Route } = await import("../routes/api/webhooks.composio.$hookId");

const HOOK = "f".repeat(64);
const SECRET = `whsec_${btoa("0123456789abcdef0123456789abcdef")}`;
const PRIVATE = "private subject of the email";
const FAST = { interval: 5, timeout: 5000 };
const [CHIEF, SECOND, THIRD] = ["bot_1", "bot_2", "bot_3"] as const;

/** What each Bot sends to its Model. */
let seen: Record<string, string[]>;
let logs: string[];

class EchoBot extends BotAgent {
  protected override async createModels(): Promise<TurnModel[]> {
    const adapter = echoModel();
    const stream = adapter.chatStream.bind(adapter);
    const botId = this.name.split(":")[1]!;
    adapter.chatStream = (options) => {
      (seen[botId] ??= []).push(JSON.stringify(options.messages));
      return stream(options);
    };
    return [{ adapter, vendor: "openai", modelId: "echo" }];
  }
}

type Live = { object: InstanceType<typeof BotAgent>; storage: ReturnType<typeof fakeDoStorage> };

function world() {
  const live = new Map<string, Live>();
  /** Names of Bots whose Durable Object does not answer. */
  const down = new Set<string>();
  const hubLink = { down: false };
  const make = (kind: string, name: string, storage = fakeDoStorage()) => {
    const Class = (kind === "UserHub" ? UserHub : EchoBot) as unknown as new (
      ctx: unknown,
      env: unknown,
    ) => Live["object"];
    const object = new Class({ storage, waitUntil: () => undefined, abort: () => undefined }, h.env);
    Object.assign(object, { name });
    object.onStart();
    live.set(name, { object, storage });
    return object;
  };
  const find = (kind: string, name: string) => live.get(name)?.object ?? make(kind, name);
  h.get = (kind, name) => {
    if (down.has(name)) throw new Error(`The Bot is not reachable: ${PRIVATE}`);
    if (kind === "UserHub" && hubLink.down) throw new Error("The hub is not reachable");
    return find(kind, name);
  };
  const nameOf = (botId: string) => `user_1:${botId}`;
  const bot = (botId: string) => find("BotAgent", nameOf(botId));
  const db = (name: string): DatabaseSync => live.get(name)!.storage.db;
  const hub = find("UserHub", "user_1") as unknown as InstanceType<typeof UserHub>;
  for (const [id, onForBots] of [
    ["work", 1],
    ["home", 0],
  ] as const)
    db("user_1")
      .prepare(
        `INSERT INTO app_accounts (id, app, path, status, composio_account_id, on_for_bots, connected_at, created_at, updated_at)
         VALUES (?, 'gmail', 'composio', 'connected', ?, ?, 1, 1, 1)`,
      )
      .run(`acc_${id}`, `ca_${id}`, onForBots);
  const engine = (botId: string) => (bot(botId) as unknown as { proactivity(): Proactivity }).proactivity();
  const trigger = (botId: string, values: object = {}) =>
    engine(botId).createTrigger({
      app: "gmail",
      event: "GMAIL_NEW_MAIL",
      title: "New mail",
      prompt: "Read it",
      account: "acc_work",
      ...values,
    });
  /** One delivery of Composio. */
  const send = async (
    id: string,
    change: { account?: string; signature?: string; body?: string; user?: string } = {},
  ) => {
    const body =
      change.body ??
      JSON.stringify({
        id,
        type: "composio.trigger.message",
        timestamp: "x",
        metadata: {
          trigger_slug: "GMAIL_NEW_MAIL",
          user_id: change.user ?? "user_1",
          connected_account_id: change.account ?? "ca_work",
        },
        data: { subject: PRIVATE },
      });
    const time = String(Math.floor(Date.now() / 1000));
    const signature = change.signature ?? (await signWebhook(SECRET, id, time, body));
    const { handlers } = (Route as unknown as AnyRoute).options.server as unknown as {
      handlers: Record<string, (ctx: { request: Request; params: { hookId: string } }) => Promise<Response>>;
    };
    return handlers["POST"]!({
      params: { hookId: HOOK },
      request: new Request("https://duckbot.example/hook", {
        method: "POST",
        headers: { "webhook-id": id, "webhook-timestamp": time, "webhook-signature": signature },
        body,
      }),
    });
  };
  const runs = (botId: string) =>
    bot(botId) && (db(nameOf(botId)).prepare("SELECT * FROM runs ORDER BY started_at").all() as Array<{ id: string }>);
  const quiet = () =>
    vi.waitFor(() => {
      for (const id of [CHIEF, SECOND, THIRD])
        if (live.has(nameOf(id)))
          expect(db(nameOf(id)).prepare("SELECT * FROM turns WHERE status = 'working'").all()).toEqual([]);
    }, FAST);
  const dump = (botId: string) => {
    const store = db(nameOf(botId));
    return JSON.stringify(tableNames(store).map((t) => store.prepare(`SELECT * FROM "${t}"`).all()));
  };
  /** A new Durable Object with the same data, as after a crash. */
  const restart = (botId: string) => make("BotAgent", nameOf(botId), live.get(nameOf(botId))!.storage);
  return {
    hub,
    hubLink,
    bot,
    db: (id: string) => db(nameOf(id)),
    down,
    nameOf,
    trigger,
    send,
    runs,
    quiet,
    dump,
    restart,
  };
}

/** A User with three Bots, and the signing Secret of Composio in the Vault. */
async function ready() {
  const w = world();
  await w.hub.saveSecret({
    name: "COMPOSIO_WEBHOOK_SECRET",
    kind: "app",
    binding: { host: "composio.fake", header: "x-api-key", scheme: "" },
    value: SECRET,
  });
  return w;
}

beforeEach(() => {
  seen = {};
  logs = [];
  for (const level of ["info", "warn", "error"] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => void logs.push(line.map(String).join(" ")));
  vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
  for (const table of ["user", "bots"]) d1.exec(`DELETE FROM ${table}`);
  d1.exec(`INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
    VALUES ('user_1', 'A', 'u1@example.com', 1, 1, 1)`);
  for (const [i, id] of [CHIEF, SECOND, THIRD].entries())
    d1.prepare("INSERT INTO bots (id, user_id, slug, name, role, created_at) VALUES (?, 'user_1', ?, ?, ?, ?)").run(
      id,
      id,
      id,
      i === 0 ? "chief-of-staff" : "specialist",
      i,
    );
  Object.assign(h.env, {
    ENVIRONMENT: "test",
    ECHO_MODEL: "on",
    VAULT_MASTER_KEY: DEV_VAULT_MASTER_KEY,
    UserHub: "UserHub",
    BotAgent: "BotAgent",
    KV: { get: async (key: string) => (key === `composio-hook:${HOOK}` ? "user_1" : null), put: async () => {} },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/webhooks/composio/:hookId", () => {
  it("starts the Trigger of a Bot that is not the Chief of Staff, and gives the others nothing", async () => {
    const w = await ready();
    w.trigger(SECOND);
    w.trigger(THIRD, { event: "GMAIL_OTHER" });
    expect((await w.send("e1")).status).toBe(200);
    await w.quiet();
    expect(w.runs(SECOND)).toMatchObject([{ origin: "trigger" }]);
    expect(seen[SECOND]!.join()).toContain(PRIVATE);
    for (const other of [CHIEF, THIRD]) {
      expect(w.runs(other)).toEqual([]);
      expect(seen[other]).toBeUndefined();
      expect(w.dump(other)).not.toContain(PRIVATE);
    }
    expect(logs.join()).not.toContain(PRIVATE);
  });

  it("sends no payload to a Bot without a matching Trigger", async () => {
    const w = await ready();
    w.trigger(SECOND);
    const receive = vi.spyOn(w.bot(THIRD), "receiveTriggerEvent");
    expect((await w.send("filtered")).status).toBe(200);
    await w.quiet();
    expect(receive).not.toHaveBeenCalled();
  });

  it("pauses an old Trigger when two App Accounts fit", async () => {
    const w = await ready();
    w.trigger(SECOND);
    w.db(SECOND).exec("UPDATE triggers SET account_id = NULL");
    expect((await w.send("old")).status).toBe(200);
    expect(w.db(SECOND).prepare("SELECT status FROM triggers").get()).toMatchObject({ status: "paused" });
    expect(w.runs(SECOND)).toEqual([]);
  });

  it("checks App Account access again after the Usage warning", async () => {
    const w = await ready();
    const bot = w.bot(SECOND);
    await bot.updateSettings({ runLimit: { ...(await bot.getSettings()).runLimit, runsPerDay: 1 } });
    w.trigger(SECOND);
    const put = w.hub.putDeskItem.bind(w.hub);
    vi.spyOn(w.hub, "putDeskItem").mockImplementationOnce(async (input) => {
      await bot.updateSettings({ appAccountChoices: { acc_work: false } });
      return put(input);
    });
    expect((await w.send("switch")).status).toBe(200);
    await w.quiet();
    expect(w.runs(SECOND)).toMatchObject([{ status: "stopped" }]);
    expect(seen[SECOND]).toBeUndefined();
  });

  it("keeps one Run during the Usage warning", async () => {
    const w = await ready();
    const bot = w.bot(SECOND);
    await bot.updateSettings({ runLimit: { ...(await bot.getSettings()).runLimit, runsPerDay: 1 } });
    w.trigger(SECOND, { debounceMs: 0 });
    const put = w.hub.putDeskItem.bind(w.hub);
    const warning = vi.spyOn(w.hub, "putDeskItem").mockImplementationOnce(async (input) => {
      expect((await w.send("warning")).status).toBe(200);
      return put(input);
    });
    expect((await w.send("warning")).status).toBe(200);
    await w.quiet();
    expect(warning).toHaveBeenCalledWith(expect.objectContaining({ type: "usage-warning" }));
    expect(seen[SECOND]).toHaveLength(1);
  });

  it("starts one Run in each of two Bots", async () => {
    const w = await ready();
    w.trigger(CHIEF);
    w.trigger(SECOND);
    expect((await w.send("e1")).status).toBe(200);
    await w.quiet();
    expect([CHIEF, SECOND, THIRD].map((id) => w.runs(id).length)).toEqual([1, 1, 0]);
  });

  it("starts nothing in a paused Bot, a deleted Bot, or for an account that is off or not known", async () => {
    const w = await ready();
    for (const id of [CHIEF, SECOND]) w.trigger(id, { debounceMs: 0 });
    w.trigger(THIRD, { account: "acc_home", debounceMs: 0 });
    await w.bot(CHIEF).setPaused(true);
    d1.exec(`UPDATE bots SET deleting_at = 1 WHERE id = '${SECOND}'`);
    for (const account of ["ca_work", "ca_home", "ca_unknown"])
      expect((await w.send(`e_${account}`, { account })).status).toBe(200);
    expect([CHIEF, SECOND, THIRD].map((id) => w.runs(id).length)).toEqual([0, 0, 0]);
    // The same Triggers start when nothing stops them.
    await w.bot(CHIEF).setPaused(false);
    d1.exec("UPDATE bots SET deleting_at = NULL");
    await w.bot(THIRD).updateSettings({ appAccountChoices: { acc_home: true } });
    await w.send("e2");
    await w.send("e3", { account: "ca_home" });
    await w.quiet();
    expect([CHIEF, SECOND, THIRD].map((id) => w.runs(id).length)).toEqual([1, 1, 1]);
  });

  it("starts nothing in a stopped account", async () => {
    const w = await ready();
    w.trigger(SECOND);
    await accountAccess.end("user_1", { startedAt: 1, deleteAt: 2 });
    expect((await w.send("e1")).status).toBe(200);
    expect(w.runs(SECOND)).toEqual([]);
  });

  it("starts one Run for each Trigger when the same event comes again, also at the same time or after a restart", async () => {
    const w = await ready();
    // Without a shortest time between two starts, only the ID of the event stops the second one.
    w.trigger(SECOND, { debounceMs: 0 });
    w.trigger(SECOND, { debounceMs: 0, title: "Other" });
    await Promise.all([w.send("e1"), w.send("e1")]);
    await w.quiet();
    expect((await w.send("e1")).status).toBe(200);
    w.restart(SECOND);
    expect((await w.send("e1")).status).toBe(200);
    expect(w.runs(SECOND)).toHaveLength(2);
    await w.send("e2");
    await w.quiet();
    expect(w.runs(SECOND)).toHaveLength(4);
  });

  it("asks Composio to send again when one Bot fails, and only that Bot starts then", async () => {
    const w = await ready();
    for (const id of [CHIEF, SECOND, THIRD]) w.trigger(id, { debounceMs: 0 });
    w.down.add(w.nameOf(SECOND));
    const failed = await w.send("e1");
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain(PRIVATE);
    w.down.clear();
    expect([CHIEF, SECOND, THIRD].map((id) => w.runs(id).length)).toEqual([1, 0, 1]);
    expect((await w.send("e1")).status).toBe(200);
    await w.quiet();
    expect([CHIEF, SECOND, THIRD].map((id) => w.runs(id).length)).toEqual([1, 1, 1]);
    expect(logs.find((line) => line.includes("webhook.composio_bot_failed"))).toContain(SECOND);
    expect(logs.join()).not.toContain(PRIVATE);
  });

  it("starts the Run on the next try when the Bot stopped before its turn began", async () => {
    const w = await ready();
    w.trigger(SECOND);
    await w.send("e1");
    await w.quiet();
    const [run] = w.runs(SECOND);
    // The crash: a Run row without a turn.
    w.db(SECOND).exec("DELETE FROM turns; UPDATE runs SET status = 'running', ended_at = NULL");
    w.restart(SECOND);
    seen = {};
    expect((await w.send("e1")).status).toBe(200);
    await w.quiet();
    expect(w.runs(SECOND)).toMatchObject([{ id: run!.id }]);
    expect(seen[SECOND]).toHaveLength(1);
  });

  it("rejects invalid JSON and limits the signed body in bytes", async () => {
    const w = await ready();
    expect((await w.send("invalid", { body: "{" })).status).toBe(400);
    expect((await w.send("large", { body: "é".repeat(131073) })).status).toBe(413);
  });

  it("reports a failed hook lookup without exposing its error", async () => {
    const w = await ready();
    h.env["KV"] = {
      get: async () => {
        throw new Error(PRIVATE);
      },
    };
    expect((await w.send("lookup")).status).toBe(500);
    expect(logs.join()).toContain("hook_lookup");
    expect(logs.join()).not.toContain(PRIVATE);
  });

  it("answers 401 only for a wrong signature, and logs each reason without private data", async () => {
    const w = await ready();
    w.trigger(SECOND);
    const reason = () => JSON.parse(logs.filter((l) => l.includes("webhook.composio_rejected")).at(-1)!) as object;
    const refused = await w.send("e1", { signature: "v1,d3Jvbmc=" });
    expect(refused.status).toBe(401);
    expect(await refused.json()).toMatchObject({ error: { message: "Invalid signature" } });
    expect(reason()).toMatchObject({ reason: "unauthorized" });

    expect((await w.send("e2", { body: JSON.stringify({ note: PRIVATE }) })).status).toBe(400);
    expect(reason()).toMatchObject({ reason: "bad_request" });
    expect((await w.send("e3", { user: "user_2" })).status).toBe(409);
    expect(reason()).toMatchObject({ reason: "conflict" });
    w.hubLink.down = true;
    expect((await w.send("e4")).status).toBe(500);
    expect(reason()).toMatchObject({ reason: "internal" });
    expect(w.runs(SECOND)).toEqual([]);
    expect(logs.join()).not.toContain(PRIVATE);
  });
});
