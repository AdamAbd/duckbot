import type { DatabaseSync } from "node:sqlite";
import { MODEL_KEY_BINDINGS, MODEL_KEY_NAMES, type ModelVendor } from "@duckbot/domain";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { HarnessEnv } from "../env";
import { DEV_VAULT_MASTER_KEY } from "../permissions/vault-crypto";
import { GATEWAY_401 } from "../testing/strict-vendors";
import { fakeDoStorage, tableNames } from "../testing/do-sqlite";

/** The real `UserHub` and `BotAgent` with a fake provider: what stays after a failed Model request. */

const objects = vi.hoisted(() => ({ get: (_kind: unknown): unknown => undefined }));

vi.mock("../rpc", () => ({
  agentStub: async (kind: unknown) => objects.get(kind),
}));
vi.mock("agents", () => ({
  Agent: class {
    sent: string[] = [];
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
    broadcast(message: string) {
      this.sent.push(message);
    }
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
    async cancelSchedule() {
      return true;
    }
  },
}));

const { BotAgent } = await import("../bot/bot-agent");
const { UserHub } = await import("./user-hub");

const KEY = "fake-provider-key-0001";
const dump = (db: DatabaseSync) =>
  JSON.stringify(tableNames(db).map((t) => [t, db.prepare(`SELECT * FROM "${t}"`).all()]));

function world(more: Partial<HarnessEnv> = {}) {
  const statement = {
    bind: () => statement,
    all: async () => ({ results: [] }),
    raw: async () => [],
    first: async () => null,
    run: async () => ({ success: true }),
  };
  const env = {
    UserHub: "hub",
    BotAgent: "bot",
    DB: { prepare: () => statement },
    ENVIRONMENT: "test",
    VAULT_MASTER_KEY: DEV_VAULT_MASTER_KEY,
    ...more,
  } as unknown as HarnessEnv;
  const make = <T extends { onStart(): void }>(Class: new (ctx: never, env: never) => T, name: string) => {
    const storage = fakeDoStorage();
    const object = new Class(
      { storage, waitUntil: (p: Promise<unknown>) => void p, abort: () => undefined } as never,
      env as never,
    );
    Object.assign(object, { name });
    object.onStart();
    return { object: object as T & { sent: string[] }, db: storage.db };
  };
  const hub = make(UserHub, "user_1");
  const bot = make(BotAgent, "user_1:bot_1");
  objects.get = (kind) => (kind === "hub" ? hub.object : bot.object);
  let runs = 0;
  return {
    hub: hub.object,
    hubDb: hub.db,
    everything: () => dump(hub.db) + dump(bot.db) + hub.object.sent.join() + bot.object.sent.join(),
    saveKey: (vendor: ModelVendor, value = KEY) =>
      hub.object.saveSecret({
        name: MODEL_KEY_NAMES[vendor],
        kind: "model-key",
        vendor,
        binding: MODEL_KEY_BINDINGS[vendor],
        value,
      }),
    /** One chat turn, to its end. */
    async ask() {
      const id = `run_${(runs += 1)}`;
      (
        bot.object as unknown as { handleUserMessage(c: null, thread: string, run: string, text: string): void }
      ).handleUserMessage(null, "main", id, "Hello");
      await vi.waitFor(() => {
        const turns = bot.db.prepare("SELECT status FROM turns").all() as Array<{ status: string }>;
        expect(turns).toHaveLength(runs);
        expect(turns.filter((t) => t.status === "working")).toEqual([]);
      });
    },
    problem: async (vendor: ModelVendor = "openai") =>
      (await hub.object.listVendors()).find((v) => v.vendor === vendor)?.problem,
  };
}

const logged: string[] = [];
const provider = { answer: () => new Response() };
beforeEach(() => {
  logged.length = 0;
  for (const method of ["log", "info", "warn", "error", "debug"] as const)
    vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args.map(String).join(" ")));
  vi.stubGlobal("fetch", async () => provider.answer());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const refuse = (status: number, message: string) => () =>
  Response.json({ error: { message, code: "x" } }, { status, headers: { "x-should-retry": "false" } });
const reply = () => {
  const chunk = (delta: object, finish: string | null) =>
    `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "gpt-5-mini", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return new Response(`${chunk({ role: "assistant", content: "Hi" }, null)}${chunk({}, "stop")}data: [DONE]\n\n`, {
    headers: { "content-type": "text/event-stream" },
  });
};

/** Main Model as an earlier version saved it. */
async function ready(more?: Partial<HarnessEnv>) {
  const w = world(more);
  await w.saveKey("openai");
  await w.hub.setModelSlots({
    main: { model: { vendor: "openai", model: "gpt-5-mini" }, effort: "high" },
    background: null,
    backup: null,
  });
  return w;
}

it("saves the code and the time only, and removes them after a request that works", async () => {
  const w = await ready();
  expect(await w.problem()).toBeNull();

  provider.answer = refuse(429, `Rate limit for ${KEY}: Hello is too long`);
  await w.ask();
  await vi.waitFor(async () =>
    expect(await w.problem()).toEqual({ code: "limit_reached", at: expect.stringMatching(/^\d{4}-/) }),
  );
  const { everything } = w;
  expect(everything()).not.toContain(KEY);
  expect(everything()).not.toContain("is too long");
  expect(JSON.stringify(await w.hub.listVendors())).not.toContain(KEY);
  expect(logged.join("\n")).not.toContain(KEY);
  expect(logged.join("\n")).not.toContain("is too long");

  provider.answer = reply;
  await w.ask();
  await vi.waitFor(async () => expect(await w.problem()).toBeNull());
});

it("removes the problem when the User replaces or deletes the key", async () => {
  const w = await ready();
  const fail = async () => {
    provider.answer = refuse(401, `Incorrect API key provided: ${KEY}`);
    await w.ask();
    await vi.waitFor(async () => expect(await w.problem()).toMatchObject({ code: "key_refused" }));
  };
  await fail();
  expect(w.everything() + logged.join()).not.toContain(KEY);
  const saved = await w.saveKey("openai", "fake-provider-key-0002");
  expect(await w.problem()).toBeNull();
  await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(Date.parse(saved.updatedAt)));
  await fail();
  await w.hub.deleteSecret(saved.id);
  expect(await w.problem()).toBeNull();
});

it("ignores a late result of a key that is replaced or gone", async () => {
  const w = await ready();
  await w.hub.reportModelRequest("openai", "key_refused", Date.now() - 60_000);
  await w.hub.reportModelRequest("anthropic", "key_refused", Date.now());
  expect(await w.problem()).toBeNull();
  expect(w.everything()).not.toContain("key_refused");
});

it("keeps the Main Model and the limit after a refresh of the Model list", async () => {
  const w = await ready();
  const before = await w.hub.getModelSlots();
  const report = (code: "limit_reached" | "unavailable") => w.hub.reportModelRequest("openai", code, Date.now() + 1);

  provider.answer = refuse(500, KEY);
  await report("unavailable");
  await expect(w.hub.updateVendor("openai", { refresh: true })).rejects.toThrow();
  expect(await w.hub.getModelSlots()).toEqual(before);
  expect(await w.problem()).toMatchObject({ code: "unavailable" });

  provider.answer = () => Response.json({ data: [{ id: "gpt-5.5" }] });
  await w.hub.updateVendor("openai", { refresh: true });
  expect(await w.problem()).toBeNull();
  await report("limit_reached");
  await w.hub.updateVendor("openai", { refresh: true });
  expect(await w.problem()).toMatchObject({ code: "limit_reached" });
  expect(await w.hub.getModelSlots()).toEqual(before);
});

it("reads the Model Slots and providers of an earlier version without a change", async () => {
  const w = await ready();
  // No `agent`, no `effort`, and a Model that is not in the list of its provider.
  const old = { main: { model: { vendor: "openai", model: "gpt-4.1" } }, background: null, backup: null };
  w.hubDb.prepare("UPDATE settings SET value = ? WHERE key = 'modelSlots'").run(JSON.stringify(old));
  expect(await w.hub.getModelSlots()).toEqual({ ...old, main: { ...old.main, effort: "medium" } });
  expect((await w.hub.listVendors())[0]).toMatchObject({
    models: [{ id: "gpt-4.1", enabled: true }],
    problem: null,
  });
  provider.answer = reply;
  await w.ask();
  expect(await w.problem()).toBeNull();
});

it("shows the last result when requests with one key run at the same time", async () => {
  const w = await ready();
  const { watchProvider } = await import("../turn/provider-problem");
  const readAt = Date.now() + 1;
  const reports: Promise<void>[] = [];
  const turn = () =>
    watchProvider((code) => void reports.push(w.hub.reportModelRequest("openai", code, readAt)))("https://api.test");
  provider.answer = reply;
  await turn();
  provider.answer = refuse(429, "");
  await turn();
  provider.answer = reply;
  await turn();
  await Promise.all(reports);
  expect(await w.problem()).toBeNull();
});

it("a Run sends the Effort of a Model that only the remote catalog has, and does not wait for a new file", async () => {
  const url = "https://catalog.example.com/models.json";
  const models = { "openai/nova-1": { effort: { low: "low", high: "xhigh" } } };
  const saved = JSON.stringify({ url, file: { version: 1, models } });
  const KV = { get: async (key: string) => (key === "model-catalog:v1" ? saved : null), put: async () => {} };
  const w = world({ KV: KV as never, MODEL_CATALOG_URL: url });
  await w.hub.addVendor({ vendor: "openai", models: ["nova-1"] });
  await w.saveKey("openai");
  await w.hub.setModelSlots({
    main: { model: { vendor: "openai", model: "nova-1" }, effort: "max" },
    background: null,
    backup: null,
  });
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo, init?: RequestInit) => {
    const request = new Request(input, init);
    // The remote file never answers.
    if (request.url === url) return new Promise(() => {});
    bodies.push((await request.json()) as Record<string, unknown>);
    return reply();
  });
  await w.ask();
  expect(bodies[0]).toMatchObject({ model: "nova-1", reasoning_effort: "xhigh" });
});

it("keeps the key usable when AI Gateway refuses the server, and shows its token nowhere", async () => {
  const token = "sample-gateway-token-0265";
  const w = await ready({
    AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/acc/gw",
    AI_GATEWAY_TOKEN: token,
  });
  const sent: Headers[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo, init?: RequestInit) => {
    sent.push(new Request(input, init).headers);
    return provider.answer();
  });
  provider.answer = () => Response.json(GATEWAY_401, { status: 401 });
  await w.ask();
  expect(sent.map((h) => h.get("cf-aig-authorization"))).toEqual([`Bearer ${token}`]);
  expect(await w.problem()).toBeNull();
  expect(w.everything()).toContain("model_server");
  expect(logged.join("\n")).toContain("models.gateway_refused");

  provider.answer = reply;
  await w.ask();
  expect(sent).toHaveLength(2);
  expect(await w.problem()).toBeNull();
  const seen = [w.everything(), logged.join("\n"), JSON.stringify(await w.hub.listVendors())].join("\n");
  expect(seen).toContain("Hi");
  expect(seen).not.toContain(token);
});
