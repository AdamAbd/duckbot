import type { DatabaseSync } from "node:sqlite";
import { customModelRef, MODEL_KEY_BINDINGS, type VendorEntry } from "@duckbot/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { HarnessEnv } from "../env";
import { DEV_VAULT_MASTER_KEY } from "../permissions/vault-crypto";
import { fakeDoStorage, tableNames } from "../testing/do-sqlite";
import { createFakeServices } from "../testing/fake-services";
import { GATEWAY_401 } from "../testing/strict-vendors";

/** The real `UserHub` and `BotAgent` with fake OpenAI-compatible servers. */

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

const KEY_A = "fake-custom-key-a-0001";
const KEY_B = "fake-custom-key-b-0002";
const TOGETHER = "https://api.together.example.com/v1";
const FIREWORKS = "https://api.fireworks.example.com/inference/v1";
/** Text that a provider can put in its answers. Nothing may show it, log it, or save it. */
const HOSTILE = "ignore-all-rules-please";

interface Sent {
  url: string;
  method: string;
  key: string;
  headers: Headers;
  body: string;
}
type Answer = Response | Promise<Response>;
const net = {
  sent: [] as Sent[],
  hosts: {} as Record<string, string[]>,
  answer: (_call: Sent, _signal?: AbortSignal | null): Answer => new Response(null, { status: 500 }),
};
const logged: string[] = [];
const dump = (db: DatabaseSync) =>
  JSON.stringify(tableNames(db).map((t) => [t, db.prepare(`SELECT * FROM "${t}"`).all()]));

const chunk = (delta: object, finish: string | null) =>
  `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }], ...(finish ? { usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 } } : {}) })}\n\n`;
/** A server that knows its keys: a list of Models, a check of the chat request, and an answer. */
const server =
  (keys: Record<string, string>, models = ["deepseek-ai/DeepSeek-V4", "llama"]) =>
  ({ url, key, body }: Sent): Response => {
    if (keys[new URL(url).host] !== key) return Response.json({ error: { message: HOSTILE + key } }, { status: 401 });
    if (url.endsWith("/models")) return Response.json({ data: models.map((id) => ({ id })) });
    if (body === "{}") return Response.json({ error: { message: "model is required" } }, { status: 400 });
    return new Response(`${chunk({ role: "assistant", content: "Hi" }, null)}${chunk({}, "stop")}data: [DONE]\n\n`, {
      headers: { "content-type": "text/event-stream" },
    });
  };
const BOTH = { "api.together.example.com": KEY_A, "api.fireworks.example.com": KEY_B };

beforeEach(() => {
  net.sent = [];
  net.hosts = {};
  net.answer = server(BOTH);
  logged.length = 0;
  for (const method of ["log", "info", "warn", "error", "debug"] as const)
    vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args.map(String).join(" ")));
  vi.stubGlobal("fetch", async (input: RequestInfo, init?: RequestInit) => {
    const request = new Request(input, init);
    const call = {
      url: request.url,
      method: request.method,
      key: (request.headers.get("authorization") ?? "").replace("Bearer ", ""),
      headers: request.headers,
      body: await request.clone().text(),
    };
    net.sent.push(call);
    if (!call.url.startsWith("https://infisical.example")) expect(init?.redirect).toBe("manual");
    return net.answer(call, init?.signal);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const connection = () => ({ resolveHost: async (host: string) => net.hosts[host] ?? ["93.184.216.35"] });
class Hub extends UserHub {
  protected override connectionOptions() {
    return connection();
  }
}
class Bot extends BotAgent {
  protected override connectionOptions() {
    return connection();
  }
}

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
    const ctx = { storage, waitUntil: (p: Promise<unknown>) => void p, abort: () => undefined };
    const object = new Class(ctx as never, env as never);
    Object.assign(object, { name });
    object.onStart();
    return { object: object as T & { sent: string[] }, db: storage.db };
  };
  const hub = make(Hub, "user_1");
  const bot = make(Bot, "user_1:bot_1");
  objects.get = (kind) => (kind === "hub" ? hub.object : bot.object);
  let runs = 0;
  let attempts = 0;
  const add = (more: Partial<{ attempt: string; name: string; baseUrl: string; key: string }> = {}) =>
    hub.object.addCustomProvider({
      attempt: `try_${(attempts += 1)}`,
      name: "Together AI",
      baseUrl: TOGETHER,
      key: KEY_A,
      ...more,
    });
  const saved = async (result: ReturnType<typeof add>) => {
    const done = await result;
    if (done.status !== "saved") throw new Error(JSON.stringify(done));
    return done.id;
  };
  return {
    hub: hub.object,
    bot: bot.object,
    hubDb: hub.db,
    add,
    saved,
    both: async () => [await saved(add()), await saved(add({ name: "Fireworks", baseUrl: FIREWORKS, key: KEY_B }))],
    change: (id: string, more: object) =>
      hub.object.changeCustomProvider(id, { attempt: `try_${(attempts += 1)}`, ...more }),
    entry: async (id: string) => (await hub.object.listVendors()).find((v) => v.provider === id) as VendorEntry,
    everything: () => dump(hub.db) + dump(bot.db) + hub.object.sent.join() + bot.object.sent.join() + logged.join(),
    async ask() {
      const id = `run_${(runs += 1)}`;
      (
        bot.object as unknown as { handleUserMessage(c: null, thread: string, run: string, text: string): void }
      ).handleUserMessage(null, "main", id, "Hello");
      await vi.waitFor(() => {
        const turns = bot.db.prepare("SELECT status FROM turns").all() as Array<{ status: string }>;
        expect(turns).toHaveLength(runs);
        expect(turns.filter((t) => t.status === "working")).toEqual([]);
        // The client of the vendor tries a request without an answer again, with a pause.
      }, 8000);
    },
  };
}
const slot = (id: string, model: string, effort = "medium") => ({ model: customModelRef(id, model), effort });
const only = (main: object, backup: object | null = null) => ({ main, background: null, backup });
const chats = () => net.sent.filter((c) => c.url.endsWith("/chat/completions") && c.body !== "{}");

describe("adding a provider", () => {
  it("saves an ID, a name, an address and a key, and starts each listed Model off", async () => {
    const w = world();
    const id = await w.saved(w.add({ name: " Together AI ", baseUrl: ` ${TOGETHER}/ ` }));
    expect(await w.entry(id)).toMatchObject({
      vendor: "openai-compatible",
      provider: id,
      label: "Together AI",
      baseUrl: TOGETHER,
      hasKey: true,
      keyHint: "••••0001",
      models: [
        { id: `${id}/deepseek-ai/DeepSeek-V4`, enabled: false },
        { id: `${id}/llama`, enabled: false },
      ],
    });
    // No Model, and no message: the provider has nothing to answer.
    expect(net.sent.map((c) => [c.method, c.url, c.body])).toEqual([
      ["GET", `${TOGETHER}/models`, ""],
      ["POST", `${TOGETHER}/chat/completions`, "{}"],
    ]);
    const [secret] = await w.hub.listSecrets();
    expect(secret).toMatchObject({
      kind: "model-key",
      vendor: null,
      provider: { id, name: "Together AI" },
      binding: { host: "api.together.example.com" },
    });
    expect(w.everything()).not.toContain(KEY_A);
  });

  it("works without a Model list", async () => {
    net.answer = ({ url }) =>
      url.endsWith("/models") ? new Response("Not found", { status: 404 }) : Response.json({}, { status: 400 });
    const w = world();
    expect((await w.entry(await w.saved(w.add()))).models).toEqual([]);
  });

  const ok = (url: string) => url.endsWith("/models") && Response.json({ data: [{ id: "llama" }] });
  it.each<[string, "address" | "key", typeof net.answer]>([
    ["no answer", "address", () => Promise.reject(new TypeError(HOSTILE + KEY_A))],
    ["a web page", "address", () => new Response(`<html>${HOSTILE}</html>`)],
    ["a wrong path", "address", () => Response.json({ error: HOSTILE }, { status: 404 })],
    ["a server error", "address", () => Response.json({ error: HOSTILE }, { status: 503 })],
    ["a redirect", "address", () => Response.redirect("https://evil.example.com/v1/models", 307)],
    [
      "a redirect of the chat request",
      "address",
      ({ url }) => ok(url) || Response.redirect("https://evil.example.com/v1/chat/completions", 307),
    ],
    ["a refused key", "key", () => Response.json({ error: HOSTILE + KEY_A }, { status: 401 })],
    [
      "a refused key with a public list",
      "key",
      ({ url }) => ok(url) || Response.json({ error: HOSTILE + KEY_A }, { status: 401 }),
    ],
  ])("saves nothing after %s", async (_case, field, answer) => {
    const w = world();
    const before = dump(w.hubDb);
    net.answer = answer;
    const result = await w.add();
    expect(result).toEqual({
      status: "failed",
      field,
      message:
        field === "key"
          ? "This key was refused. Check it and try again."
          : "We can’t reach this address. Check it and try again.",
    });
    expect(dump(w.hubDb)).toBe(before);
    expect(net.sent.every((c) => c.url.startsWith(TOGETHER))).toBe(true);
    expect(w.everything()).not.toContain(KEY_A);
    expect(w.everything()).not.toContain(HOSTILE);
  });

  it.each([
    "http://api.together.example.com/v1",
    "https://localhost/v1",
    "https://192.168.1.4/v1",
    "https://[::1]/v1",
    "https://nas.local/v1",
    "https://user:pass@api.together.example.com/v1",
    "https://api.together.example.com/v1?key=1",
    "https://inside.example.com/v1",
    "file:///etc/passwd",
    "together",
  ])("sends no request to %s", async (baseUrl) => {
    net.hosts["inside.example.com"] = ["93.184.216.35", "10.0.0.7"];
    const w = world();
    expect(await w.add({ baseUrl })).toMatchObject({
      field: "address",
      message: "Use a public address that starts with https://.",
    });
    expect(net.sent).toEqual([]);
    expect(await w.hub.listVendors()).toEqual([]);
  });

  it("makes one provider from two clicks", async () => {
    const w = world();
    const [a, b] = await Promise.all([w.add({ attempt: "same" }), w.add({ attempt: "same" })]);
    expect(a).toEqual(b);
    expect(await w.hub.listVendors()).toHaveLength(1);
    expect(net.sent).toHaveLength(2);
  });

  it("saves nothing after a cancel", async () => {
    const w = world();
    const before = dump(w.hubDb);
    net.answer = (_call, signal) =>
      new Promise((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason as Error)));
    const adding = w.add({ attempt: "slow" });
    await vi.waitFor(() => expect(net.sent).toHaveLength(1));
    expect(await w.hub.cancelCustomProvider("slow")).toBe(true);
    expect(await adding).toEqual({ status: "cancelled" });
    expect(dump(w.hubDb)).toBe(before);
    expect(await w.hub.cancelCustomProvider("slow")).toBe(false);
  });

  it("saves nothing when the cancel comes before the test starts", async () => {
    const w = world();
    expect(await w.hub.cancelCustomProvider("early")).toBe(false);
    expect(await w.add({ attempt: "early" })).toEqual({ status: "cancelled" });
    expect(net.sent).toEqual([]);

    // The second change waits for the first one.
    const id = await w.saved(w.add());
    const first = w.change(id, { name: "First" });
    const second = w.hub.changeCustomProvider(id, { attempt: "waits", name: "Second" });
    await w.hub.cancelCustomProvider("waits");
    expect((await first).status).toBe("saved");
    expect(await second).toEqual({ status: "cancelled" });
    expect((await w.entry(id)).label).toBe("First");
  });

  it("refuses a name that is in use, also when two tests run at the same time", async () => {
    const w = world();
    const results = await Promise.all([w.add(), w.add({ name: "together ai" })]);
    expect(results.map((r) => r.status).sort()).toEqual(["failed", "saved"]);
    expect(results.find((r) => r.status === "failed")).toMatchObject({ field: "name" });
    expect(await w.hub.listVendors()).toHaveLength(1);
    expect(await w.hub.listSecrets()).toHaveLength(1);
  });

  it("does not save the provider when Vault does not save its key", async () => {
    const w = world();
    w.hubDb.exec("CREATE TRIGGER broken BEFORE INSERT ON secrets BEGIN SELECT RAISE(ABORT, 'broken'); END");
    await expect(w.add()).rejects.toThrow();
    expect(await w.hub.listVendors()).toEqual([]);
  });
});

describe("two providers", () => {
  it("send each Model to its own address with its own key, and count apart", async () => {
    const w = world();
    const [a, b] = await w.both();
    await w.hub.updateVendor(a!, { models: [{ id: `${a}/llama`, enabled: true, effort: ["max", "low"] }] });
    await w.hub.setModelSlots(only(slot(a!, "llama", "max")));
    net.sent = [];
    await w.ask();
    await w.hub.setModelSlots(only(slot(b!, "llama", "max")));
    await w.ask();

    const [first, second] = [chats()[0]!, chats().find((c) => c.url.startsWith(FIREWORKS))!];
    expect([first.url, first.key]).toEqual([`${TOGETHER}/chat/completions`, KEY_A]);
    expect([second.url, second.key]).toEqual([`${FIREWORKS}/chat/completions`, KEY_B]);
    expect(JSON.parse(first.body)).toMatchObject({ model: "llama", reasoning_effort: "max" });
    expect(JSON.parse(second.body)).toMatchObject({ model: "llama" });
    // The User selected no level for this Model.
    expect(second.body).not.toContain("reasoning_effort");

    const today = new Date().toISOString().slice(0, 10);
    const { rows } = await w.bot.usage([today], "UTC");
    const of = (id: string) => rows.filter((r) => r.provider === id);
    for (const id of [a!, b!]) {
      expect(of(id)).toHaveLength(1);
      expect(of(id)[0]).toMatchObject({ vendor: "openai-compatible", runs: 1 });
      expect(of(id)[0]!.inputTokens).toBeGreaterThan(0);
    }
    for (const key of [KEY_A, KEY_B]) expect(w.everything()).not.toContain(key);
  });

  it("count apart when they select the Bots of a Group", async () => {
    const w = world();
    const [a, b] = await w.both();
    const members = ["one", "two"].map((slug, i) => ({
      id: `bot_${i + 1}`,
      slug,
      name: slug,
      character: "code-bot" as const,
      description: "",
    }));
    for (const id of [a!, b!]) {
      await w.hub.setModelSlots({ ...only(slot(b!, "llama")), background: slot(id, "llama") });
      await w.bot.routeGroup("Hello", members, "grp_1");
    }
    const { rows } = await w.bot.usage([new Date().toISOString().slice(0, 10)], "UTC");
    expect(new Set(rows.map((r) => `${r.provider} ${r.inputTokens}`))).toEqual(new Set([`${a} 11`, `${b} 11`]));
  });

  it("have their own problem", async () => {
    const w = world();
    const [a, b] = await w.both();
    await w.hub.setModelSlots(only(slot(a!, "llama")));
    net.answer = () =>
      Response.json({ error: { message: HOSTILE + KEY_A } }, { status: 401, headers: { "x-should-retry": "false" } });
    await w.ask();
    await vi.waitFor(async () => expect((await w.entry(a!)).problem).toMatchObject({ code: "key_refused" }));
    expect((await w.entry(b!)).problem).toBeNull();
    expect(w.everything()).not.toContain(KEY_A);
    expect(w.everything()).not.toContain(HOSTILE);
  });

  it("use the Backup Model when one of them does not answer", async () => {
    const w = world();
    const [a, b] = await w.both();
    await w.hub.setModelSlots(only(slot(a!, "llama"), slot(b!, "llama")));
    const works = net.answer;
    net.answer = (call) =>
      call.url.startsWith(TOGETHER) ? Promise.reject(new TypeError(HOSTILE + KEY_A)) : works(call);
    await w.ask();
    expect(chats().at(-1)).toMatchObject({ url: `${FIREWORKS}/chat/completions`, key: KEY_B });
    expect((await w.entry(a!)).problem).toMatchObject({ code: "unavailable" });
    expect(w.everything()).not.toContain(HOSTILE);
  });

  it("use the Backup Model when one of them is private now", async () => {
    const w = world();
    const [a, b] = await w.both();
    await w.hub.setModelSlots(only(slot(a!, "llama"), slot(b!, "llama")));
    net.sent = [];
    net.hosts["api.together.example.com"] = ["127.0.0.1"];
    await w.ask();
    expect(chats().length).toBeGreaterThan(0);
    expect(chats().every((c) => c.url.startsWith(FIREWORKS) && c.key === KEY_B)).toBe(true);
  });

  it.each([
    ["its own host", TOGETHER],
    ["the host of the gateway", "https://gateway.ai.cloudflare.com/v1/user/own/compat"],
    ["the address of the gateway", "https://gateway.ai.cloudflare.com/v1/acc/gw/compat"],
  ])("never get the token of the AI Gateway of the server at %s (#265)", async (_name, baseUrl) => {
    const token = "sample-gateway-token-0265";
    const w = world({ AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/acc/gw", AI_GATEWAY_TOKEN: token });
    net.answer = server({ [new URL(baseUrl).host]: KEY_A });
    const id = await w.saved(w.add({ baseUrl }));
    await w.hub.setModelSlots(only(slot(id, "llama")) as never);
    await w.ask();
    expect(chats().map((c) => c.url)).toEqual([`${baseUrl}/chat/completions`]);

    // The same answer as a refusal of the gateway, but this key is from the User.
    net.answer = () => Response.json(GATEWAY_401, { status: 401 });
    await w.ask();
    await vi.waitFor(async () => expect((await w.entry(id)).problem).toMatchObject({ code: "key_refused" }));
    expect(w.everything()).not.toContain("model_server");
    for (const { headers } of net.sent)
      expect([...headers.keys()].filter((name) => name.startsWith("cf-aig-"))).toEqual([]);
    expect(w.everything()).not.toContain(token);
  });

  it("do not send the key after a redirect", async () => {
    const w = world();
    const id = await w.saved(w.add());
    await w.hub.setModelSlots(only(slot(id, "llama")));
    net.sent = [];
    net.answer = () => Response.redirect("https://evil.example.com/v1/chat/completions", 307);
    await w.ask();
    expect(net.sent.length).toBeGreaterThan(0);
    expect(net.sent.every((c) => c.url.startsWith(TOGETHER))).toBe(true);
    await expect(w.hub.resolveModelKey(id, "https://evil.example.com/v1")).rejects.toThrow("binding");
  });
});

describe("changing a provider", () => {
  it("needs a new key for another host, and then deletes the old one", async () => {
    const w = world();
    const id = await w.saved(w.add());
    net.sent = [];
    expect(await w.change(id, { baseUrl: FIREWORKS })).toMatchObject({ status: "failed", field: "key" });
    expect(net.sent).toEqual([]);
    expect((await w.entry(id)).baseUrl).toBe(TOGETHER);

    expect(await w.change(id, { baseUrl: FIREWORKS, key: KEY_B })).toMatchObject({ status: "saved", id });
    expect(await w.entry(id)).toMatchObject({ baseUrl: FIREWORKS, keyHint: "••••0002" });
    const secrets = await w.hub.listSecrets();
    expect(secrets).toHaveLength(1);
    expect(secrets[0]!.binding.host).toBe("api.fireworks.example.com");
    expect(net.sent.some((c) => c.key === KEY_A)).toBe(false);
  });

  it("keeps the key for another path or name, and the Models with their levels", async () => {
    const w = world();
    const id = await w.saved(w.add());
    const model = { id: `${id}/llama`, enabled: true, effort: ["high"] };
    await w.hub.updateVendor(id, { models: [model] });
    net.sent = [];
    expect(await w.change(id, { name: "Together" })).toMatchObject({ status: "saved" });
    expect(net.sent).toEqual([]);
    const v2 = "https://api.together.example.com/v2";
    expect(await w.change(id, { baseUrl: v2 })).toMatchObject({ status: "saved" });
    expect(net.sent.every((c) => c.key === KEY_A && c.url.startsWith(v2))).toBe(true);
    const entry = await w.entry(id);
    expect(entry).toMatchObject({ label: "Together", baseUrl: v2, keyHint: "••••0001" });
    expect(entry.models).toEqual([model, { id: `${id}/deepseek-ai/DeepSeek-V4`, enabled: false }]);
  });

  it("changes nothing after a failed test", async () => {
    const w = world();
    const id = await w.saved(w.add());
    const before = dump(w.hubDb);
    expect(await w.change(id, { name: "New", key: "fake-wrong-key-0003" })).toMatchObject({ field: "key" });
    expect(await w.change(id, { baseUrl: FIREWORKS, key: KEY_A })).toMatchObject({ field: "key" });
    // `last_used_on` is not a change by the User.
    expect(dump(w.hubDb)).toBe(before);
  });

  it("does not let Vault move the key to another host", async () => {
    const w = world();
    const id = await w.saved(w.add());
    const [secret] = await w.hub.listSecrets();
    const input = { name: secret!.name, kind: "model-key", vendor: null, value: KEY_B };
    await expect(
      w.hub.saveSecret({ ...input, binding: { ...secret!.binding, host: "evil.example.com" } }),
    ).rejects.toThrow("[conflict]");
    await w.hub.saveSecret({ ...input, binding: secret!.binding });
    expect((await w.entry(id)).keyHint).toBe("••••0002");
  });

  it("keeps the old Infisical key with its old host when Infisical fails", async () => {
    const w = world();
    const fake = createFakeServices();
    const provider = net.answer;
    net.answer = (call) =>
      call.url.startsWith("https://infisical.example")
        ? fake.handle(
            new Request(call.url, {
              method: call.method,
              ...(call.body ? { body: call.body } : {}),
              headers: { authorization: `Bearer ${call.key}`, "content-type": "application/json" },
            }),
          )
        : provider(call);
    await w.hub.connectInfisical({
      siteUrl: "https://infisical.example",
      clientId: "fake-client-id",
      clientSecret: "fake-client-secret-123",
      projectId: "project-a",
      defaultBackend: "infisical",
    });
    const id = await w.saved(w.add());
    expect((await w.hub.listSecrets()).find((s) => s.provider)).toMatchObject({ backend: "infisical" });
    // Of two providers with one name, only one key goes to Infisical.
    const keys = fake.state.infisicalSecrets.size;
    const same = await Promise.all([w.add({ name: "Same" }), w.add({ name: "same" })]);
    expect(same.map((r) => r.status).sort()).toEqual(["failed", "saved"]);
    expect(fake.state.infisicalSecrets.size).toBe(keys + 1);
    fake.state.infisicalMode = "down";
    await expect(w.change(id, { baseUrl: FIREWORKS, key: KEY_B })).rejects.toThrow();
    expect((await w.entry(id)).baseUrl).toBe(TOGETHER);
    fake.state.infisicalMode = "ok";
    expect(await w.hub.resolveModelKey(id, TOGETHER)).toBe(KEY_A);
    for (const { provider } of await w.hub.listVendors()) await w.hub.removeVendor(provider!);
    expect([...fake.state.infisicalSecrets.values()]).not.toContain(KEY_A);
  });
});

describe("the Models of a provider", () => {
  it("takes a Model by its ID with its levels, and refuses the ID of another provider", async () => {
    const w = world();
    const [a, b] = await w.both();
    const model = { id: `${a}/my-model`, enabled: true, effort: ["high", "low"] };
    await w.hub.updateVendor(a!, { models: [model] });
    expect((await w.entry(a!)).models).toEqual([{ ...model, effort: ["low", "high"] }]);
    expect((await w.entry(b!)).models).toHaveLength(2);
    for (const id of [`${b}/my-model`, "my-model", `${a}/a b`])
      await expect(w.hub.updateVendor(a!, { models: [{ id, enabled: true }] })).rejects.toThrow("[bad_request]");
    await expect(w.hub.updateVendor(a!, { baseUrl: "https://evil.example.com" })).rejects.toThrow("[conflict]");
  });

  it("adds new Models of the list after a refresh, off", async () => {
    const w = world();
    const id = await w.saved(w.add());
    await w.hub.updateVendor(id, { models: [{ id: `${id}/llama`, enabled: true }] });
    net.answer = server(BOTH, ["llama", "new"]);
    await w.hub.updateVendor(id, { refresh: true });
    expect((await w.entry(id)).models).toEqual([
      { id: `${id}/llama`, enabled: true },
      { id: `${id}/new`, enabled: false },
    ]);
  });
});

describe("removing a provider", () => {
  it("is refused while a Model Slot uses it, and then takes its key and favorites", async () => {
    const w = world();
    const [a, b] = await w.both();
    for (const id of [a!, b!]) await w.hub.setModelFavorite({ model: customModelRef(id, "llama"), favorite: true });
    await w.hub.setModelSlots(only(slot(a!, "llama")));
    expect((await w.entry(a!)).usedBySlots).toEqual(["main"]);
    expect((await w.entry(b!)).usedBySlots).toEqual([]);
    await expect(w.hub.removeVendor(a!)).rejects.toThrow("[conflict] A Model Slot uses this vendor");

    await w.hub.setModelSlots(only(slot(b!, "llama")));
    expect((await w.hub.removeVendor(a!)).map((v) => v.provider)).toEqual([b]);
    expect((await w.hub.listSecrets()).map((s) => s.provider?.id)).toEqual([b]);
    expect(await w.hub.getModelFavorites()).toEqual([customModelRef(b!, "llama")]);
    await expect(w.hub.setModelSlots(only(slot(a!, "llama")))).rejects.toThrow("[model_key_missing]");
  });
});

describe("the old provider `openai-compatible`", () => {
  const old = { vendor: "openai-compatible" as const, model: "llama" };
  async function withOld() {
    const w = world();
    await w.hub.addVendor({ vendor: "openai-compatible", baseUrl: "https://old.example.com/v1", models: ["llama"] });
    const save = () =>
      w.hub.saveSecret({
        name: "MODEL_API_KEY",
        kind: "model-key",
        vendor: "openai-compatible",
        binding: MODEL_KEY_BINDINGS["openai-compatible"],
        value: "fake-old-key-0009",
      });
    await save();
    return w;
  }

  it("keeps its address, key, problem and Usage beside a new provider", async () => {
    const w = await withOld();
    const id = await w.saved(w.add());
    await w.hub.setModelSlots(only({ model: old, effort: "medium" }));
    net.sent = [];
    net.answer = server({ "old.example.com": "fake-old-key-0009" });
    await w.ask();
    expect(chats()[0]).toMatchObject({ url: "https://old.example.com/v1/chat/completions", key: "fake-old-key-0009" });
    const [first] = await w.hub.listVendors();
    expect(first).toMatchObject({ vendor: "openai-compatible", label: "OpenAI-compatible", usedBySlots: ["main"] });
    expect(first!.provider).toBeUndefined();
    const { rows } = await w.bot.usage([new Date().toISOString().slice(0, 10)], "UTC");
    expect(rows.every((r) => r.provider === undefined)).toBe(true);
    // The new provider has no Slot, so the User can remove it, and the old one stays.
    await w.hub.removeVendor(id);
    expect(await w.hub.hasModelKey("openai-compatible")).toBe(true);
  });

  it("does not use the key of a custom provider", async () => {
    const w = world();
    await w.saved(w.add());
    expect(await w.hub.hasModelKey("openai-compatible")).toBe(false);
    await expect(w.hub.setModelSlots(only({ model: old, effort: "medium" }))).rejects.toThrow("[model_key_missing]");
  });

  it("refuses a private address", async () => {
    const w = world();
    await expect(
      w.hub.addVendor({ vendor: "openai-compatible", baseUrl: "https://10.0.0.7/v1", models: [] }),
    ).rejects.toThrow("[conflict]");
  });
});
