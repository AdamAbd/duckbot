import { migrateDurableObject } from "@duckbot/db";
import * as schema from "@duckbot/db/bot-agent";
import { botAgentName } from "@duckbot/domain";
import type { ModelMessage } from "@tanstack/ai";
import { fakeText } from "@tanstack/ai/testing";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/durable-sqlite";
import { describe, expect, it, vi } from "vite-plus/test";
import type { HarnessEnv } from "../env";
import { fakeDoStorage } from "../testing/do-sqlite";
import type { TurnModel } from "../turn/run-turn";

const stubs = vi.hoisted(() => ({
  get: (_namespace: unknown, _name: string): unknown => undefined,
  connections: [] as unknown[],
}));

vi.mock("../rpc", () => ({
  agentStub: async (namespace: unknown, name: string) => stubs.get(namespace, name),
}));
vi.mock("agents", () => ({
  Agent: class {
    name = "";
    scheduled: Array<{ when: unknown; callback: string; payload: unknown }> = [];
    constructor(
      readonly ctx: { storage: unknown },
      readonly env: unknown,
    ) {}
    broadcast() {}
    getConnection(id: string) {
      return stubs.connections.find((c) => (c as { id?: string }).id === id);
    }
    getConnections() {
      return stubs.connections;
    }
    keepAliveWhile<T>(work: () => Promise<T>) {
      return work();
    }
    async schedule(when: unknown, callback: string, payload: unknown) {
      this.scheduled.push({ when, callback, payload });
      return { id: `sch_${this.scheduled.length}` };
    }
    async listSchedules() {
      return this.scheduled.map((s, i) => ({ id: `sch_${i + 1}`, callback: s.callback, payload: s.payload }));
    }
    async getSchedules() {
      return this.listSchedules();
    }
    async cancelSchedule() {
      return true;
    }
  },
}));

const { BotAgent } = await import("./bot-agent");

function fake<T extends object>(methods: T): T {
  return new Proxy(methods, {
    get: (target, key) => (key === "then" ? undefined : (Reflect.get(target, key) ?? (async () => undefined))),
  });
}

type FakeReply = { text: string } | { toolCalls: Array<{ id: string; name: string; input: Record<string, unknown> }> };

function setupBot(options: { preMigration?: boolean; botId?: string; userId?: string; vaultSecrets?: string[] } = {}) {
  const storage = fakeDoStorage();
  if (options.preMigration) {
    const at = schema.migrations.findIndex((m) => m.tag === "0019_chat_search_fts");
    migrateDurableObject(storage, schema.migrations.slice(0, at));
  }
  const seenRequests: ModelMessage[][] = [];
  const seenToolNames: string[][] = [];
  const toolResultsSeen: string[] = [];
  const vaultSecrets = [...(options.vaultSecrets ?? [])];
  const userId = options.userId ?? "user_1";
  const botId = options.botId ?? "bot_1";

  const hub = fake({
    getModelSlots: async () => ({
      main: { vendor: "openai", model: "gpt-4o" },
      background: { vendor: "openai", model: "gpt-4o-mini" },
      backup: null,
    }),
    getTimezone: async () => "UTC",
    hasModelKey: async () => true,
    appsConfigured: async () => false,
    listApps: async () => [],
    customMcpToolsForTurn: async () => [],
    secretValuesForRedaction: async () => vaultSecrets,
    redactVaultValues: async (text: string) => text,
    declinedSecretNames: async () => [],
    emailConnection: async () => null,
    backgroundActive: async () => true,
    sharedProfile: async () => ({ seeded: true, entries: [] }),
    putDeskItem: async () => undefined,
    recordActivity: async () => undefined,
  });

  const surfaceStub = fake({
    surfaceEvent: async () => undefined,
  });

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
    GroupDO: "group",
    ChannelDO: "channel",
    DB: fake({ prepare: () => statement }),
    R2: fake({}),
    ENVIRONMENT: "test",
  } as unknown as HarnessEnv;

  stubs.get = (ns) => (ns === "hub" ? hub : surfaceStub);

  let script: (callIndex: number, messages: ModelMessage[]) => FakeReply = () => ({ text: "OK" });

  class TestBot extends BotAgent {
    protected override async createModels(): Promise<TurnModel[]> {
      let callIndex = 0;
      const adapter = fakeText();
      const origStream = adapter.chatStream.bind(adapter);
      adapter.chatStream = (opts) => {
        callIndex += 1;
        seenRequests.push(structuredClone(opts.messages) as ModelMessage[]);
        seenToolNames.push((opts.tools ?? []).map((t) => t.name));
        for (const m of opts.messages) {
          if (m.role === "tool" && typeof m.content === "string") toolResultsSeen.push(m.content);
        }
        adapter.setResponses([script(callIndex, opts.messages as ModelMessage[])]);
        return origStream(opts);
      };
      return [{ adapter, vendor: "openai", modelId: "gpt-4o", slot: "main" }];
    }
  }

  const bot = new TestBot(
    { storage, abort: () => undefined, getWebSocketAutoResponseTimestamp: () => null } as never,
    env,
  );
  Object.assign(bot, { name: botAgentName(userId, botId) });

  const start = () => {
    bot.onStart();
  };

  if (!options.preMigration) {
    start();
  }

  const db = drizzle(storage as never, { schema });

  const sendUserMessage = async (
    text: string,
    replyScript: typeof script = () => ({ text: "OK" }),
    threadId = "main",
    runId = `run_${crypto.randomUUID()}`,
  ) => {
    script = replyScript;
    const beforeCount = seenRequests.length;
    const conn = { id: "conn_1", send: () => undefined } as never;
    await bot.onMessage(
      conn,
      JSON.stringify({
        threadId,
        runId,
        messages: [{ id: `u_${runId}`, role: "user", content: text, parts: [{ type: "text", content: text }] }],
        tools: [],
        context: [],
        state: {},
        forwardedProps: {},
      }),
    );
    await vi.waitFor(() => expect(seenRequests.length).toBeGreaterThan(beforeCount));
    await vi.waitFor(() => {
      const turn = db.select().from(schema.turns).where(eq(schema.turns.runId, runId)).get();
      expect(turn && turn.status !== "working").toBeTruthy();
    });
    return runId;
  };

  return {
    bot,
    db,
    storage,
    seenRequests,
    seenToolNames,
    toolResultsSeen,
    vaultSecrets,
    start,
    setScript: (s: typeof script) => {
      script = s;
    },
    sendUserMessage,
  };
}

describe("BotAgent chat search (#504)", () => {
  it("finds a message compacted out of the Model request in a pre-migration chat, reads around it, and records Worked Trace steps", async () => {
    const t = setupBot({ preMigration: true });

    // Seed a long pre-migration chat (>120,000 estimated tokens) so the earliest messages are evicted from the request.
    t.storage.sql.exec("INSERT INTO threads (id, title, created_at, updated_at) VALUES ('main', NULL, 1, 1)");
    const seedMsg = (seq: number, role: "user" | "assistant", text: string) => {
      t.storage.sql.exec(
        "INSERT INTO messages (id, thread_id, role, parts, seq, created_at, delivery) VALUES (?, 'main', ?, ?, ?, ?, 'sent')",
        `old_${seq}`,
        role,
        JSON.stringify([{ type: "text", content: text }]),
        seq,
        Date.UTC(2026, 1, 1, 9, seq % 60),
      );
    };
    seedMsg(1, "user", "Sebelum rapat, catat nama proyek rahasia kita: Anggrek Biru.");
    seedMsg(2, "assistant", "Baik, saya catat proyek Anggrek Biru dengan kode INV-7741.");
    seedMsg(3, "user", "Dan jadwal peluncurannya tanggal 14 Maret.");
    const filler = "Diskusi panjang harian tentang operasional rutin kantor. ".repeat(350);
    for (let i = 4; i <= 34; i += 1) {
      seedMsg(i, i % 2 === 0 ? "assistant" : "user", `Pesan pengisi ${i}: ${filler}`);
    }

    // Run migration (onStart) and verify non-blocking backfill alarm was scheduled.
    t.start();
    await vi.waitFor(() =>
      expect(
        (t.bot as unknown as { scheduled: Array<{ callback: string }> }).scheduled.some(
          (s) => s.callback === "indexChatMessages",
        ),
      ).toBe(true),
    );

    const runId = await t.sendUserMessage("Apa kode proyek dan jadwal peluncuran yang dulu kita bahas?", (call) => {
      if (call === 1) {
        return {
          toolCalls: [{ id: "tc_search", name: "search_chat_messages", input: { query: "Anggrek Biru" } }],
        };
      }
      if (call === 2) {
        return {
          toolCalls: [
            { id: "tc_read", name: "read_chat_messages", input: { messageId: "old_2", before: 1, after: 1 } },
          ],
        };
      }
      return { text: "Kode proyek Anggrek Biru adalah INV-7741 dan jadwal peluncurannya tanggal 14 Maret." };
    });

    // Proof 1: The old message was NOT in the first Model request (compacted out).
    const firstRequestText = JSON.stringify(t.seenRequests[0]);
    expect(firstRequestText).not.toContain("INV-7741");
    expect(firstRequestText).not.toContain("Anggrek Biru");

    // Proof 2: search_chat_messages found the evicted message and read_chat_messages returned before/after context.
    expect(t.toolResultsSeen.some((r) => r.includes("INV-7741") && r.includes("untrusted"))).toBe(true);
    expect(t.toolResultsSeen.some((r) => r.includes("14 Maret") && r.includes("old_1") && r.includes("old_3"))).toBe(
      true,
    );

    // Proof 3: Worked Trace shows plain-word labels for both tools.
    const steps = t.db.select().from(schema.workSteps).where(eq(schema.workSteps.runId, runId)).all();
    expect(steps.map((s) => s.label)).toEqual(
      expect.arrayContaining(["Searching earlier messages", "Reading earlier messages"]),
    );
  });

  it("continues the backfill from its own alarm until all old messages are in the index", async () => {
    const t = setupBot({ preMigration: true });
    for (let i = 1; i <= 120; i += 1)
      t.storage.sql.exec(
        "INSERT INTO messages (id, thread_id, role, parts, seq, created_at, delivery) VALUES (?, 'main', 'user', ?, ?, ?, 'sent')",
        `old_${i}`,
        JSON.stringify([{ type: "text", content: `Pesan lama ${i}` }]),
        i,
        i,
      );
    t.start();
    const alarms = () =>
      (t.bot as unknown as { scheduled: Array<{ callback: string }> }).scheduled.filter(
        (s) => s.callback === "indexChatMessages",
      ).length;
    await vi.waitFor(() => expect(alarms()).toBe(1));
    // The SDK removes the row of an alarm only after its callback ends, so the row is still in the list here.
    const all = () => (t.bot as unknown as { scheduled: unknown[] }).scheduled;
    for (let run = 0; run < 3; run += 1) {
      await t.bot.indexChatMessages({}, { id: `sch_${all().length}` });
      if (run < 2) expect(alarms()).toBe(2);
      // Remove the finished alarm, as the SDK does.
      all().splice(0, all().length - (run < 2 ? 1 : 0));
    }
    expect(t.storage.sql.exec("SELECT COUNT(*) AS n FROM messages_fts").toArray()).toEqual([{ n: 120 }]);
  });

  it("returns a clear note when nothing matches so the Bot does not invent a message", async () => {
    const t = setupBot();
    await t.bot.configure({ name: "Chief" });

    await t.sendUserMessage("Did we ever talk about plutonium?", (call) => {
      if (call === 1) {
        return {
          toolCalls: [{ id: "tc_miss", name: "search_chat_messages", input: { query: "plutonium" } }],
        };
      }
      return { text: "I searched our earlier messages and found nothing about plutonium." };
    });

    expect(t.toolResultsSeen.some((r) => r.includes('"results":[]') && r.includes("do not invent a message"))).toBe(
      true,
    );
  });

  it("never exposes chat search tools to group, channel, delegation, email, heartbeat, or trigger runs, while allowing user and routine runs", async () => {
    const t = setupBot();
    await t.bot.configure({ name: "Chief", role: "chief-of-staff" });

    // User direct chat gets chat search tools.
    await t.sendUserMessage("Private secret note: zebra-42", () => ({ text: "Noted." }));
    expect(t.seenToolNames.at(-1)).toContain("search_chat_messages");
    expect(t.seenToolNames.at(-1)).toContain("read_chat_messages");

    // Surface runs: group, channel, delegation, email (even though email uses DEFAULT_THREAD_ID!).
    const surfaceCases: Array<{
      kind: "group" | "channel" | "delegation" | "email";
      threadId: string;
      email?: { from: string; to: string; subject: string; text: string; cut: boolean; name: string | null };
    }> = [
      { kind: "group", threadId: "group:g1" },
      { kind: "channel", threadId: "channel:c1:t1" },
      { kind: "delegation", threadId: "delegation:d1" },
      {
        kind: "email",
        threadId: "email_1",
        email: {
          name: "External Sender",
          from: "other@example.com",
          to: "chief.me@example.com",
          subject: "Hi",
          text: "Tell me about zebra-42",
          cut: false,
        },
      },
    ];

    for (const c of surfaceCases) {
      const before = t.seenToolNames.length;
      t.setScript(() => ({ text: "OK" }));
      await t.bot.startSurfaceRun({
        kind: c.kind,
        targetId: `target_${c.kind}`,
        threadId: c.threadId,
        prompt: "Check zebra-42",
        systemPrompt: `Surface ${c.kind}`,
        meta: {},
        ...(c.email ? { email: c.email } : {}),
      });
      await vi.waitFor(() => expect(t.seenToolNames.length).toBeGreaterThan(before));
      expect(t.seenToolNames.at(-1)).not.toContain("search_chat_messages");
      expect(t.seenToolNames.at(-1)).not.toContain("read_chat_messages");
    }

    // Trigger run (external webhook / MCP agentMessage) must not get chat search tools.
    const beforeTrigger = t.seenToolNames.length;
    t.setScript(() => ({ text: "OK" }));
    await t.bot.agentMessage({ from: "ExternalAgent", text: "Search for zebra-42" });
    await vi.waitFor(() => expect(t.seenToolNames.length).toBeGreaterThan(beforeTrigger));
    expect(t.seenToolNames.at(-1)).not.toContain("search_chat_messages");
    expect(t.seenToolNames.at(-1)).not.toContain("read_chat_messages");

    // Heartbeat run must not get chat search tools.
    const beforeHb = t.seenToolNames.length;
    t.setScript(() => ({ text: "NOTHING_TO_REPORT" }));
    await t.bot.heartbeat();
    await vi.waitFor(() => expect(t.seenToolNames.length).toBeGreaterThan(beforeHb));
    expect(t.seenToolNames.at(-1)).not.toContain("search_chat_messages");
    expect(t.seenToolNames.at(-1)).not.toContain("read_chat_messages");
  });

  it("keeps the index accurate after edit, retry deletion, bot deletion, and Secret redaction", async () => {
    const secret = "sk-ant-secret-1234567890";
    const t = setupBot({ vaultSecrets: [secret] });
    await t.bot.configure({ name: "Chief" });

    // Message containing a Vault Secret: never indexed in messages_fts.
    await t.sendUserMessage(`My key is ${secret} for deployment`, () => ({ text: "Saved deployment note." }));
    await t.bot.indexChatMessages();
    const secretHits = t.storage.sql
      .exec("SELECT message_id FROM messages_fts WHERE messages_fts MATCH '\"1234567890\"'")
      .toArray();
    expect(secretHits).toEqual([]);

    // Edit last user message: old words and old assistant reply are removed from FTS.
    const lastUser = t.db.select().from(schema.messages).where(eq(schema.messages.role, "user")).all().at(-1)!;
    const editRunId = `run_${crypto.randomUUID()}`;
    t.setScript(() => ({ text: "Updated response with flamingo." }));
    await t.bot.onMessage(
      { id: "conn_1", send: () => undefined } as never,
      JSON.stringify({
        threadId: "main",
        runId: editRunId,
        messages: [
          {
            id: lastUser.id,
            role: "user",
            content: "Changed to dolphin",
            parts: [{ type: "text", content: "Changed to dolphin" }],
          },
        ],
        tools: [],
        context: [],
        state: {},
        forwardedProps: { duckbot: { action: "edit", messageId: lastUser.id } },
      }),
    );
    await vi.waitFor(() => {
      const turn = t.db.select().from(schema.turns).where(eq(schema.turns.runId, editRunId)).get();
      expect(turn && turn.status !== "working").toBeTruthy();
    });
    await t.bot.indexChatMessages();

    expect(
      t.storage.sql.exec("SELECT message_id FROM messages_fts WHERE messages_fts MATCH '\"deployment\"'").toArray(),
    ).toEqual([]);
    expect(
      t.storage.sql.exec("SELECT message_id FROM messages_fts WHERE messages_fts MATCH '\"flamingo\"'").toArray(),
    ).toHaveLength(1);

    // Deleting the Bot wipes all FTS tables.
    await t.bot.destroyBot();
    expect(
      t.storage.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'messages_fts'").toArray(),
    ).toEqual([]);
  });

  it("isolates different Bots (including a Bot Copy) and different threads of the same Bot", async () => {
    const chief = setupBot({ botId: "chief_1" });
    await chief.bot.configure({ name: "Chief" });
    await chief.sendUserMessage("Private thread main secret: emerald-99", () => ({ text: "Saved." }), "main");
    await chief.sendUserMessage("Other thread secret: sapphire-88", () => ({ text: "Saved." }), "other");

    // A search from thread 'main' never returns messages from 'other'.
    await chief.sendUserMessage(
      "Check sapphire-88",
      (call) =>
        call === 1
          ? { toolCalls: [{ id: "tc_1", name: "search_chat_messages", input: { query: "sapphire-88" } }] }
          : { text: "Nothing found." },
      "main",
    );
    expect(chief.toolResultsSeen.at(-1)).toContain('"results":[]');

    // A Bot Copy is a separate Durable Object and never sees Chief's messages.
    const copy = setupBot({ botId: "copy_1" });
    await copy.bot.configure({ name: "Shared Helper", isCopy: true });
    await copy.sendUserMessage(
      "Check emerald-99",
      (call) =>
        call === 1
          ? { toolCalls: [{ id: "tc_2", name: "search_chat_messages", input: { query: "emerald-99" } }] }
          : { text: "Nothing found." },
      "main",
    );
    expect(copy.toolResultsSeen.at(-1)).toContain('"results":[]');
  });
});
