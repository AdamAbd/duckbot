import { receiveMessage, messagingTool } from "../messaging";
import { registerToolProvider, unregisterToolProvider, type ToolRuntime } from "../../tools";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import * as schema from "@duckbot/db/bot-agent";
import { botAgentName, messageText, type PutDeskItemInput } from "@duckbot/domain";
import { drizzle } from "drizzle-orm/durable-sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { HarnessEnv } from "../../env";
import { fakeDoStorage } from "../../testing/do-sqlite";
import { echoModel } from "../../turn/echo-model";
import type { TurnModel } from "../../turn/run-turn";
import { processInboundEmail, type InboundEmailPort } from "./inbound";
import { EmailStore } from "./store";

/** Deliveries of one email on the real `EmailStore`, `BotAgent`, and D1 migrations (#191). */

/** A Durable Object namespace of one `World`: a turn that outlives its test never reaches the next `World`. */
interface Namespace {
  get(name: string): unknown;
}

vi.mock("../../rpc", () => ({
  agentStub: async (namespace: Namespace, name: string) => namespace.get(name),
}));
vi.mock("agents", () => ({
  Agent: class {
    constructor(
      readonly ctx: { storage: ReturnType<typeof fakeDoStorage> },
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
      return { id: "sch_1" };
    }
    async getSchedules() {
      return [];
    }
    async cancelSchedule() {
      return true;
    }
  },
}));

const { BotAgent } = await import("../../bot/bot-agent");

class EchoBot extends BotAgent {
  protected override async createModels(): Promise<TurnModel[]> {
    return [{ adapter: echoModel(), vendor: "openai", modelId: "echo" }];
  }
}

const D1_MIGRATIONS = join(import.meta.dirname, "../../../../db/migrations/d1");
const migrations = readdirSync(D1_MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort();
type BotId = "bot_a" | "bot_b";

class World {
  connection?: { domain: string; status: string; records: never[]; inUse: boolean };
  readonly sendResend = vi.fn(async (_mail: unknown, _id: string) => ({ messageId: "test" }));
  readonly d1 = new DatabaseSync(":memory:");
  readonly desk: PutDeskItemInput[] = [];
  /** `before`: the call does not reach the Bot. `after`: the Bot works, and its answer does not arrive. */
  fault: "before" | "after" | null = null;
  /** While set, Desk does not answer. */
  deskHangs: Promise<void> | null = null;
  readonly port: InboundEmailPort;
  private readonly storages = new Map<string, ReturnType<typeof fakeDoStorage>>();
  private readonly instances = new Map<string, InstanceType<typeof EchoBot>>();
  private readonly env: HarnessEnv;

  /** `seed` runs before the migrations from `before` on. */
  constructor(old?: { before: string; seed: string }) {
    const run = (files: string[]) =>
      files.forEach((file) => this.d1.exec(readFileSync(join(D1_MIGRATIONS, file), "utf8")));
    const split = old ? migrations.findIndex((file) => file.startsWith(old.before)) : migrations.length;
    run(migrations.slice(0, split));
    this.d1.exec(`
      INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
        VALUES ('user_1', 'A', 'alex@example.com', 1, 1, 1);
      INSERT INTO email_settings (user_id, handle, allowed_senders) VALUES ('user_1', 'alex', '[]');
      INSERT INTO bots (id, user_id, slug, name, role, description, status, character, created_at) VALUES
        ('bot_a', 'user_1', 'bot-a', 'Bot A', 'specialist', '', 'active', 'research-bot', 1),
        ('bot_b', 'user_1', 'bot-b', 'Bot B', 'specialist', '', 'active', 'research-bot', 1);
    `);
    if (old) this.d1.exec(old.seed);
    run(migrations.slice(split));
    this.d1.exec("PRAGMA foreign_keys = ON");
    const statement = (query: string, values: unknown[] = []) => {
      const all = () => this.d1.prepare(query).all(...(values as string[]));
      return {
        bind: (...next: unknown[]) => statement(query, next),
        all: async () => ({ results: all() }),
        first: async () => all()[0] ?? null,
        run: async () => {
          const results = all();
          return { results, meta: { changes: Number(this.d1.prepare("SELECT changes() AS n").get()!.n) } };
        },
      };
    };
    const botAgents: Namespace = { get: (name) => this.instances.get(name) };
    const userHubs: Namespace = { get: () => hub };
    this.env = {
      BotAgent: botAgents,
      UserHub: userHubs,
      DB: {
        prepare: (query: string) => statement(query),
        batch: async (list: Array<{ run(): Promise<unknown> }>) => {
          const out = [];
          for (const s of list) out.push(await s.run());
          return out;
        },
      },
      ENVIRONMENT: "test",
      ECHO_MODEL: "on",
    } as unknown as HarnessEnv;
    const hub = new Proxy(
      {
        emailConnection: async () => this.connection,
        sendResend: this.sendResend,
        getTimezone: async () => "UTC",
        appsConfigured: async () => false,
        secretValuesForRedaction: async () => [],
        redactVaultValues: async (text: string) => text,
        customMcpToolsForTurn: async () => [],
        putDeskItem: async (item: PutDeskItemInput) => {
          await this.deskHangs;
          this.desk.push(item);
        },
      },
      { get: (target, key) => (key === "then" ? undefined : (Reflect.get(target, key) ?? (async () => undefined))) },
    );
    this.port = new EmailStore(this.env.DB).inboundPort({
      domain: "duckbot.test",
      requireAuth: false,
      startRun: async (_userId, botId, input) => {
        if (this.fault === "before") throw new Error("The Bot is not reachable");
        const result = await this.bot(botId as BotId).startSurfaceRun(input);
        if (this.fault === "after") throw new Error("The answer is lost");
        return result;
      },
    });
  }

  connectEmail(send: () => Promise<{ messageId: string }>) {
    Object.assign(this.env, { EMAIL_DOMAIN: "duckbot.test", EMAIL_PROVIDER: "cloudflare", EMAIL: { send } });
  }
  private storage(id: BotId) {
    if (!this.storages.has(id)) this.storages.set(id, fakeDoStorage());
    return this.storages.get(id)!;
  }
  bot(id: BotId) {
    const name = botAgentName("user_1", id);
    let bot = this.instances.get(name);
    if (!bot) {
      bot = new EchoBot({ storage: this.storage(id) } as never, this.env);
      Object.assign(bot, { name });
      this.instances.set(name, bot);
      bot.onStart();
    }
    return bot;
  }
  /** The Durable Object loses its memory. The next call starts it again. */
  restart(id: BotId) {
    this.instances.delete(botAgentName("user_1", id));
  }
  db(id: BotId) {
    return drizzle(this.storage(id) as unknown as DurableObjectStorage, { schema });
  }
  /** The status of each turn of this Bot. */
  turns(id: BotId) {
    this.bot(id);
    return this.db(id)
      .select()
      .from(schema.turns)
      .all()
      .map((t) => t.status);
  }
  async cards(id: BotId) {
    return (await this.bot(id).listMessages()).filter((m) => m.parts.some((p) => p.type === "text" && p.email));
  }
  /** One call of the Worker: Email Routing calls it one time for each envelope recipient. */
  deliver(id: BotId, { messageId = "m1@x", body = "Hello", from = "alex@example.com", replyTo = "" } = {}) {
    return processInboundEmail(
      {
        to: `${id.replace("_", "-")}.alex@duckbot.test`,
        raw: [
          `From: ${from}`,
          "To: bot-a.alex@duckbot.test",
          "Cc: bot-b.alex@duckbot.test",
          "Subject: Report",
          `Message-ID: <${messageId}>`,
          ...(replyTo ? [`In-Reply-To: <${replyTo}>`] : []),
          "",
          body,
        ].join("\r\n"),
      },
      this.port,
    );
  }
  ended(id: BotId, count = 1) {
    return vi.waitFor(() => expect(this.turns(id)).toEqual(Array.from({ length: count }, () => "done")));
  }
}

beforeEach(() => {
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => void vi.restoreAllMocks());

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("one email to two Bots", () => {
  it("starts one Run in each Bot, and shows one card in each chat", async () => {
    const w = new World();
    for (const id of ["bot_a", "bot_b"] as const) expect(await w.deliver(id)).toMatchObject({ status: "started" });
    for (const id of ["bot_a", "bot_b"] as const) {
      await w.ended(id);
      expect(await w.cards(id)).toHaveLength(1);
    }
    // The sender delivers the email to both recipients again.
    for (const id of ["bot_a", "bot_b"] as const) expect(await w.deliver(id)).toMatchObject({ status: "duplicate" });
    // Each Bot keeps its own email thread.
    for (const id of ["bot_a", "bot_b"] as const) {
      const first = w.d1.prepare("SELECT id FROM email_threads WHERE bot_id = ?").all(id);
      expect(first).toHaveLength(1);
      expect(await w.deliver(id, { messageId: "m2@x", replyTo: "m1@x" })).toMatchObject({
        status: "started",
        newThread: false,
        emailThreadId: first[0]!.id,
      });
      await w.ended(id, 2);
      expect(await w.cards(id)).toHaveLength(2);
    }
  });

  it("starts the second Bot after its failure, and the first Bot only one time", async () => {
    const w = new World();
    await w.deliver("bot_a");
    w.fault = "before";
    await expect(w.deliver("bot_b")).rejects.toThrow();
    w.fault = null;
    expect(await w.deliver("bot_a")).toMatchObject({ status: "duplicate" });
    expect(await w.deliver("bot_b")).toMatchObject({ status: "started" });
    for (const id of ["bot_a", "bot_b"] as const) {
      await w.ended(id);
      expect(await w.cards(id)).toHaveLength(1);
    }
  });
});

describe("the next delivery of an email", () => {
  it("starts the Run when the first delivery did not reach the Bot", async () => {
    const w = new World();
    w.fault = "before";
    await expect(w.deliver("bot_a")).rejects.toThrow();
    await expect(w.deliver("bot_a")).rejects.toThrow();
    expect(w.turns("bot_a")).toEqual([]);
    w.fault = null;
    expect(await w.deliver("bot_a")).toMatchObject({ status: "started" });
    expect(await w.deliver("bot_a")).toMatchObject({ status: "duplicate" });
    await w.ended("bot_a");
    expect(await w.cards("bot_a")).toHaveLength(1);
    expect(w.d1.prepare("SELECT count(*) AS n FROM email_threads").get()!.n).toBe(1);
  });

  it("starts nothing when only the answer of the Bot was lost, also after a restart", async () => {
    const w = new World();
    w.fault = "after";
    await expect(w.deliver("bot_a")).rejects.toThrow();
    w.fault = null;
    expect(await w.deliver("bot_a")).toMatchObject({ status: "duplicate" });
    await w.ended("bot_a");
    w.restart("bot_a");
    expect(await w.deliver("bot_a")).toMatchObject({ status: "duplicate" });
    await settle();
    expect(w.turns("bot_a")).toEqual(["done"]);
    expect(await w.cards("bot_a")).toHaveLength(1);
  });

  it("starts nothing after a restart stopped the working Run", async () => {
    const w = new World();
    await w.deliver("bot_a", { body: "/slowstep 1" });
    expect(w.turns("bot_a")).toEqual(["working"]);
    w.restart("bot_a");
    expect(await w.deliver("bot_a", { body: "/slowstep 1" })).toMatchObject({ status: "duplicate" });
    expect(w.turns("bot_a")).toEqual(["failed"]);
    expect(await w.cards("bot_a")).toHaveLength(1);
  });

  it("starts the Run when the Bot stopped between the Run row and the turn", async () => {
    const w = new World();
    const bot = w.bot("bot_a");
    // The usage warning waits for Desk after the Run row is saved.
    await bot.updateSettings({ runLimit: { ...(await bot.getSettings()).runLimit, runsPerDay: 1 } });
    w.deskHangs = new Promise(() => {});
    void w.deliver("bot_a").catch(() => undefined);
    await vi.waitFor(() => expect(w.db("bot_a").select().from(schema.runs).all()).toHaveLength(1));
    expect(w.turns("bot_a")).toEqual([]);
    w.restart("bot_a");
    w.deskHangs = null;
    expect(await w.deliver("bot_a")).toMatchObject({ status: "started" });
    await w.ended("bot_a");
    expect(w.db("bot_a").select().from(schema.runs).all()).toHaveLength(1);
    expect(await w.cards("bot_a")).toHaveLength(1);
  });

  it("starts one Run when three deliveries come at the same time", async () => {
    const w = new World();
    const bot = w.bot("bot_a");
    await bot.updateSettings({ runLimit: { ...(await bot.getSettings()).runLimit, runsPerDay: 1 } });
    let answer = () => {};
    w.deskHangs = new Promise((resolve) => (answer = resolve));
    const deliveries = [w.deliver("bot_a"), w.deliver("bot_a"), w.deliver("bot_a")];
    await settle();
    answer();
    expect((await Promise.all(deliveries)).map((r) => r.status).sort()).toEqual(["duplicate", "duplicate", "started"]);
    await w.ended("bot_a");
    w.restart("bot_a");
    expect((await w.deliver("bot_a")).status).toBe("duplicate");
    expect(await w.cards("bot_a")).toHaveLength(1);
  });

  it("starts the Run on the same card when the Bot was paused before", async () => {
    const w = new World();
    await w.bot("bot_a").setPaused(true);
    expect(await w.deliver("bot_a")).toMatchObject({ status: "paused" });
    expect(await w.deliver("bot_a")).toMatchObject({ status: "paused" });
    expect(await w.cards("bot_a")).toHaveLength(1);
    await w.bot("bot_a").setPaused(false);
    await settle();
    expect(w.turns("bot_a")).toEqual([]);
    expect(await w.deliver("bot_a")).toMatchObject({ status: "started" });
    await w.ended("bot_a");
    const cards = await w.cards("bot_a");
    expect(cards).toHaveLength(1);
    // The Run answers this card, and it stays in the context of the email thread.
    expect(cards[0]!.runId).toBe(w.db("bot_a").select().from(schema.turns).get()!.runId);
    expect((await w.bot("bot_a").listMessages()).map(messageText).at(-1)).toContain("Hello");
  });

  it("starts nothing for an unknown sender", async () => {
    const w = new World();
    for (let i = 0; i < 2; i += 1)
      expect(await w.deliver("bot_a", { from: "eve@evil.example" })).toEqual({
        status: "rejected",
        reason: "not-allowed",
      });
    expect(w.turns("bot_a")).toEqual([]);
    expect(await w.cards("bot_a")).toEqual([]);
    expect(w.d1.prepare("SELECT count(*) AS n FROM email_messages").get()!.n).toBe(0);
  });
});

describe("an email from before the deploy", () => {
  /** The earlier version saved no Run id. The email of `m1` can have a Run, a card, or a failure. */
  const old = {
    before: "0010",
    seed: `
      INSERT INTO email_threads (id, user_id, bot_id, thread_id, subject, counterpart, created_at, updated_at)
        VALUES ('eml_old', 'user_1', 'bot_a', 'email_old', 'Report', 'alex@example.com', 1, 1);
      INSERT INTO email_messages (user_id, message_id, email_thread_id, direction, "references", created_at) VALUES
        ('user_1', 'm1@x', 'eml_old', 'in', '["m0@x"]', 1), ('user_1', 'sent@x', 'eml_old', 'out', '["m1@x"]', 2);
    `,
  };

  it("never starts work, and its email thread continues", async () => {
    const w = new World(old);
    for (const id of ["bot_a", "bot_b"] as const) {
      expect(await w.deliver(id)).toEqual({ status: "duplicate", emailThreadId: "eml_old" });
      expect(w.turns(id)).toEqual([]);
      expect(await w.cards(id)).toEqual([]);
    }
    expect(
      w.d1.prepare('SELECT message_id, direction, "references", run_id, created_at FROM email_messages').all(),
    ).toEqual([
      { message_id: "m1@x", direction: "in", references: '["m0@x"]', run_id: null, created_at: 1 },
      { message_id: "sent@x", direction: "out", references: '["m1@x"]', run_id: null, created_at: 2 },
    ]);
    expect(await w.deliver("bot_a", { messageId: "m2@x", replyTo: "sent@x" })).toMatchObject({
      status: "started",
      emailThreadId: "eml_old",
    });
    await w.ended("bot_a");
  });

  it("the earlier version keeps its duplicate check between the migration and the deploy", () => {
    const w = new World(old);
    w.d1.exec(`
      INSERT INTO email_threads (id, user_id, bot_id, thread_id, subject, counterpart, created_at, updated_at)
        VALUES ('eml_2', 'user_1', 'bot_a', 'email_2', 'Report', 'alex@example.com', 1, 1);
      INSERT OR IGNORE INTO email_messages (user_id, message_id, email_thread_id, direction, "references", created_at)
        VALUES ('user_1', 'm1@x', 'eml_2', 'in', '[]', 3);
    `);
    expect(w.d1.prepare("SELECT count(*) AS n FROM email_messages WHERE message_id = 'm1@x'").get()!.n).toBe(1);
  });

  it("an email that Bot A sent starts work in Bot B, and not in Bot A", async () => {
    const w = new World(old);
    expect(await w.deliver("bot_a", { messageId: "sent@x" })).toMatchObject({ status: "duplicate" });
    expect(await w.deliver("bot_b", { messageId: "sent@x" })).toMatchObject({ status: "started" });
    await w.ended("bot_b");
  });
});

describe("Desk and the Approval of an email Run", () => {
  it("gets the done item only when the Run ends", async () => {
    const w = new World();
    await w.bot("bot_a").updatePolicy({ preset: "ask-for-changes" });
    await w.deliver("bot_a", { body: "/send bob@example.com hi" });
    await vi.waitFor(() => expect(w.turns("bot_a")).toEqual(["waiting"]));
    const [approval] = await w.bot("bot_a").listApprovals("pending");
    const onDesk = () => w.desk.map((d) => [d.type, d.refId]);
    await settle();
    expect(onDesk()).toEqual([["approval", approval!.id]]);
    // A second delivery and a restart change nothing.
    await w.deliver("bot_a", { body: "/send bob@example.com hi" });
    w.restart("bot_a");
    w.bot("bot_a");
    await settle();
    expect(onDesk()).toEqual([["approval", approval!.id]]);
    const { runId } = w.db("bot_a").select().from(schema.turns).get()!;
    await w.bot("bot_a").resolveApproval(approval!.id, true);
    await vi.waitFor(() => expect(onDesk().slice(1)).toEqual([["routine", runId]]));
    expect(w.turns("bot_a")).toEqual(["done", "done"]);
  });
});

it("starts one Run for a fifth Surface across concurrent delivery and a restart", async () => {
  const w = new World();
  const send = vi.fn(async (_input: { text: string }, ctx: ToolRuntime) => {
    ctx.ledger.add("synthetic-private-value");
    return "Receipt synthetic-private-value";
  });
  const adapter = {
    name: "fake",
    identity: async (sender: string) => (sender === "linked" ? { userId: "user_1", botId: "bot_a" } : null),
    receive: async () => ({
      eventId: "event-1",
      threadId: "fake-thread",
      targetId: "fake-chat",
      prompt: '/tool send_fake {"text":"Hello"}',
      systemPrompt: "",
      meta: {},
    }),
    approval: (input: { text: string }) => `Send ${input.text}`,
    send,
  };
  const tool = messagingTool(adapter, {
    name: "send_fake",
    label: () => "Send a message",
    description: "Reply to the fake Surface.",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  });
  registerToolProvider("fake", () => [tool]);
  try {
    await w.bot("bot_a").updatePolicy({ preset: "act-freely" });
    const deliver = (sender: string) => receiveMessage(adapter, sender, w.port);
    expect(await deliver("other")).toBeNull();
    const results = await Promise.all([deliver("linked"), deliver("linked"), deliver("linked")]);
    expect(results.filter((r) => r && "repeated" in r && r.repeated)).toHaveLength(2);
    await vi.waitFor(() => expect(w.turns("bot_a")).toEqual(["waiting"]));
    expect(send).not.toHaveBeenCalled();
    w.restart("bot_a");
    expect(await deliver("linked")).toMatchObject({ repeated: true });
    const bot = w.bot("bot_a");
    const [card] = await bot.listApprovals("pending");
    expect(card).toMatchObject({ summary: "Send Hello", toolName: "send_fake" });
    await bot.resolveApproval(card!.id, true);
    await vi.waitFor(() => expect(w.turns("bot_a")).toEqual(["done", "done"]));
    expect(send).toHaveBeenCalledTimes(1);
    const messages = JSON.stringify(await bot.listMessages("fake-thread"));
    expect(messages).toContain("Receipt [secret]");
    expect(messages).not.toContain("synthetic-private-value");
  } finally {
    unregisterToolProvider("fake");
  }
});

it("shows an uncertain send on Desk without sending again or exposing the message", async () => {
  const w = new World();
  const send = vi.fn(async () => {
    throw new Error("lost response for someone@example.com");
  });
  w.connectEmail(send);
  const bot = w.bot("bot_a");
  await bot.updatePolicy({ preset: "ask-for-changes" });
  const input = { to: "someone@example.com", subject: "Report", body: "Private reply" };
  await w.deliver("bot_a", { body: `/tool send_email ${JSON.stringify(input)}` });
  await vi.waitFor(() => expect(w.turns("bot_a")).toEqual(["waiting"]));
  expect(send).not.toHaveBeenCalled();
  const [card] = await bot.listApprovals("pending");
  await bot.resolveApproval(card!.id, true);
  await vi.waitFor(() => expect(w.turns("bot_a")).toEqual(["done", "done"]));
  expect(send).toHaveBeenCalledTimes(1);
  const notice = w.desk.find((item) => item.title === "Email delivery is uncertain");
  expect(notice?.body).toContain("Check");
  expect(JSON.stringify(notice)).not.toMatch(/someone@|Private reply/);
});

it.each([true, false])("uses the approved Bot address and never falls back when connected=%s", async (connected) => {
  const w = new World();
  const operator = vi.fn(async () => ({ messageId: "operator" }));
  w.connectEmail(operator);
  w.connection = { domain: "mail.example.com", status: "verified", records: [], inUse: true };
  w.d1.exec("UPDATE bots SET name='Same name' WHERE user_id='user_1'");
  const bot = w.bot("bot_a");
  await bot.updatePolicy({ preset: "ask-for-changes" });
  const input = { to: "friend@example.org", subject: "Report", body: "Draft" };
  await w.deliver("bot_a", { body: `/tool send_email ${JSON.stringify(input)}` });
  await vi.waitFor(() => expect(w.turns("bot_a")).toEqual(["waiting"]));
  const [card] = await bot.listApprovals("pending");
  expect(card?.input).toMatchObject({ ...input, from: "bot-a@mail.example.com" });
  expect(w.sendResend).not.toHaveBeenCalled();
  if (!connected) {
    w.connection = { domain: "", status: "disconnected", records: [], inUse: true };
    await expect(bot.resolveApproval(card!.id, true)).rejects.toThrow("Check Email in Settings");
    expect(operator).not.toHaveBeenCalled();
    expect(w.sendResend).not.toHaveBeenCalled();
    return;
  }
  await bot.resolveApproval(card!.id, true);
  await vi.waitFor(() => expect(w.turns("bot_a").length).toBe(2));
  await vi.waitFor(() =>
    expect(w.sendResend).toHaveBeenCalledWith(
      expect.objectContaining({ from: { email: "bot-a@mail.example.com", name: "Same name" } }),
      expect.any(String),
    ),
  );

  expect(operator).not.toHaveBeenCalled();
});

it("keeps the operator address while the new domain waits for its records", async () => {
  const w = new World();
  const operator = vi.fn(async () => ({ messageId: "operator" }));
  w.connectEmail(operator);
  w.connection = { domain: "mail.example.com", status: "waiting", records: [], inUse: false };
  const bot = w.bot("bot_a");
  await bot.updatePolicy({ preset: "ask-for-changes" });
  const input = { to: "friend@example.org", subject: "Report", body: "Draft" };
  await w.deliver("bot_a", { body: `/tool send_email ${JSON.stringify(input)}` });
  await vi.waitFor(() => expect(w.turns("bot_a")).toEqual(["waiting"]));
  const [card] = await bot.listApprovals("pending");
  expect(card?.input).toMatchObject({ from: "bot-a.alex@duckbot.test" });
  await bot.resolveApproval(card!.id, true);
  await vi.waitFor(() => expect(operator).toHaveBeenCalledOnce());
  expect(w.sendResend).not.toHaveBeenCalled();
});
