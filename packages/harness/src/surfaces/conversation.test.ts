import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import * as schema from "@duckbot/db/bot-agent";
import { botAgentName, type ChannelView, type GroupView, type MemberBot } from "@duckbot/domain";
import { drizzle } from "drizzle-orm/durable-sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { HarnessEnv } from "../env";
import { fakeDoStorage } from "../testing/do-sqlite";
import { echoModel } from "../turn/echo-model";
import type { TurnModel } from "../turn/run-turn";

/** The real `BotAgent`, `GroupDO`, and `ChannelDO` with the real D1 migrations on `node:sqlite`. */

const objects = vi.hoisted(() => ({ get: (_namespace: unknown, _name: string): unknown => undefined }));

vi.mock("../rpc", () => ({
  agentStub: async (namespace: unknown, name: string) => objects.get(namespace, name),
}));
vi.mock("agents", () => ({
  Agent: class {
    name = "";
    readonly sent: string[] = [];
    readonly alarms: unknown[] = [];
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
    broadcast(frame: string) {
      this.sent.push(frame);
    }
    getConnection() {}
    getConnections() {
      return [];
    }
    keepAliveWhile<T>(work: () => Promise<T>) {
      return work();
    }
    async schedule(_when: unknown, callback: unknown) {
      this.alarms.push(callback);
      return { id: "sch_1" };
    }
    async getSchedules() {
      return [];
    }
    async getScheduleById() {}
    async cancelSchedule() {
      return true;
    }
  },
}));

const { BotAgent } = await import("../bot/bot-agent");
const { GroupDO } = await import("../groups/group-do");
const { ChannelDO } = await import("../channels/channel-do");

class EchoBot extends BotAgent {
  protected override async createModels(): Promise<TurnModel[]> {
    return [{ adapter: echoModel(), vendor: "openai", modelId: "echo" }];
  }
}
const CLASSES = { BotAgent: EchoBot, GroupDO, ChannelDO };
type Kind = keyof typeof CLASSES;
type Instance<K extends Kind> = InstanceType<(typeof CLASSES)[K]> & { sent: string[]; alarms: string[] };

const D1_MIGRATIONS = join(import.meta.dirname, "../../../db/migrations/d1");
const SECRET = "hunter2-very-private";

interface Summary {
  last_message_text: string | null;
  last_message_at: number | null;
  unread_count: number;
  read_at: number | null;
}

function world() {
  const d1 = new DatabaseSync(":memory:");
  for (const file of readdirSync(D1_MIGRATIONS).sort()) {
    if (file.endsWith(".sql")) d1.exec(readFileSync(join(D1_MIGRATIONS, file), "utf8"));
  }
  d1.exec("PRAGMA foreign_keys = ON");
  const state = { d1Down: false, hubDown: false, writes: 0 };
  const statement = (query: string, values: unknown[] = []) => {
    const all = () => d1.prepare(query).all(...(values as string[]));
    return {
      bind: (...next: unknown[]) => statement(query, next),
      all: async () => ({ results: all() }),
      first: async () => all()[0] ?? null,
      run: async () => ({ results: all() }),
      now: all,
    };
  };
  const hub = new Proxy(
    {
      getTimezone: async () => "UTC",
      secretValuesForRedaction: async () => [SECRET],
      redactVaultValues: async (text: string) => {
        if (state.hubDown) throw new Error(`The hub refused: ${text}`);
        return text.replaceAll(SECRET, "[secret]");
      },
      customMcpToolsForTurn: async () => [],
    },
    { get: (t, k) => (k === "then" ? undefined : (Reflect.get(t, k) ?? (async () => undefined))) },
  );
  const env = {
    BotAgent: "BotAgent",
    GroupDO: "GroupDO",
    ChannelDO: "ChannelDO",
    UserHub: "UserHub",
    DB: {
      prepare: (query: string) => statement(query),
      batch: async (list: Array<{ now(): unknown }>) => {
        if (state.d1Down) throw new Error(`D1 refused: ${SECRET}`);
        state.writes += 1;
        return list.map((s) => s.now());
      },
    },
    ENVIRONMENT: "test",
    ECHO_MODEL: "on",
  } as unknown as HarnessEnv;
  const storages = new Map<string, ReturnType<typeof fakeDoStorage>>();
  const instances = new Map<string, unknown>();
  const object = <K extends Kind>(kind: K, name: string): Instance<K> => {
    const key = `${kind} ${name}`;
    let instance = instances.get(key) as Instance<K> | undefined;
    if (!instance) {
      const storage = storages.get(key) ?? fakeDoStorage();
      storages.set(key, storage);
      const Class = CLASSES[kind] as unknown as new (ctx: unknown, env: unknown) => Instance<K>;
      instance = new Class({ storage, abort: () => instances.delete(key) }, env);
      Object.assign(instance, { name });
      instances.set(key, instance);
      instance.onStart();
    }
    return instance;
  };
  objects.get = (namespace, name) => (namespace === "UserHub" ? hub : object(namespace as Kind, name));

  const exec = (query: string, ...values: Array<string | number>) => d1.prepare(query).run(...values);
  for (const [user, bot] of [
    ["user_1", "bot_1"],
    ["user_1", "bot_2"],
    ["user_2", "bot_3"],
  ] as const) {
    exec(
      "INSERT OR IGNORE INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (?, 'A', ?, 1, 1, 1)",
      user,
      `${user}@example.com`,
    );
    exec(
      "INSERT INTO bots (id, user_id, slug, name, role, description, status, character, created_at) VALUES (?, ?, ?, ?, 'specialist', '', 'active', 'research-bot', 1)",
      bot,
      user,
      bot.replace("_", "-"),
      bot,
    );
  }
  const row = (table: "bots" | "groups" | "channels", id: string) =>
    d1
      .prepare(`SELECT last_message_text, last_message_at, unread_count, read_at FROM ${table} WHERE id = ?`)
      .get(id) as unknown as Summary;
  const storage = (kind: Kind, name: string) => storages.get(`${kind} ${name}`)!;
  return {
    d1,
    state,
    exec,
    row,
    storage,
    object,
    bot: (id: string, user = "user_1") => object("BotAgent", botAgentName(user, id)),
    crash: (kind: Kind, name: string) => instances.delete(`${kind} ${name}`),
    approvals: () =>
      d1
        .prepare("SELECT user_id, bot_id, shown_in FROM open_approvals")
        .all()
        .map((r) => ({ ...r })),
    /** One Bot reply in the chat of the Bot, from a background Run. */
    reply: async (id: string, prompt: string, user = "user_1") => {
      const bot = object("BotAgent", botAgentName(user, id));
      const runId = `run_${crypto.randomUUID()}`;
      await bot.startBackgroundRun({ origin: "heartbeat", runId, prompt });
      const db = drizzle(storage("BotAgent", botAgentName(user, id)) as never, { schema });
      await until(() => {
        const turn = db
          .select()
          .from(schema.turns)
          .all()
          .find((t) => t.runId === runId);
        expect(turn?.status).toMatch(/done|waiting/);
      });
      await bot.syncConversation();
    },
  };
}

const member = (id: string): MemberBot => ({
  id,
  slug: id.replace("_", "-"),
  name: id,
  character: "research-bot",
  description: "",
});

/** Not `vi.waitFor`: it moves the fake clock. */
async function until(check: () => void): Promise<void> {
  for (let i = 0; ; i += 1) {
    try {
      return check();
    } catch (error) {
      if (i > 200) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

const logs: string[] = [];
beforeEach(() => {
  logs.length = 0;
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-27T09:00:00Z") });
  for (const method of ["log", "info", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logs.push(args.map(String).join(" ")));
  }
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const later = (ms = 1000) => vi.setSystemTime(Date.now() + ms);

describe("Conversation summary of a Bot", () => {
  it("counts each reply until the User reads it", async () => {
    const w = world();
    await w.reply("bot_1", "one");
    later();
    await w.reply("bot_1", "two");
    expect(w.row("bots", "bot_1")).toEqual({
      last_message_text: expect.stringContaining("Echo: "),
      last_message_at: Date.now(),
      unread_count: 2,
      read_at: 0,
    });

    await w.bot("bot_1").readConversation(Date.now() - 1000);
    expect(w.row("bots", "bot_1").unread_count).toBe(1);
    await w.bot("bot_1").readConversation(Date.now());
    expect(w.row("bots", "bot_1")).toMatchObject({ unread_count: 0, read_at: Date.now() });
    // An old request from another Surface does not make them unread again.
    await w.bot("bot_1").readConversation(1);
    expect(w.row("bots", "bot_1").unread_count).toBe(0);
  });

  it("tells the Surfaces the read position, when nothing else changed", async () => {
    const w = world();
    const events = () =>
      w
        .bot("bot_1")
        .sent.map((f) => JSON.parse(f) as { name?: string; value: unknown })
        .filter((f) => f.name === "duckbot.conversation-updated")
        .map((f) => f.value);
    await w.reply("bot_1", "one");
    expect(events().every((e) => !Object.hasOwn(e as object, "read"))).toBe(true);
    const before = events().length;
    await w.bot("bot_1").readConversation(Date.now());
    const read = { readAt: new Date().toISOString(), unread: 0 };
    expect(events().slice(before)).toEqual([{ kind: "bot", id: "bot_1", read }]);
    later();
    await w.reply("bot_1", "two");
    expect(events().slice(before + 1)).not.toEqual([]);
    expect(
      events()
        .slice(before + 1)
        .every((e) => !Object.hasOwn(e as object, "read")),
    ).toBe(true);
  });

  it("does not read messages from after the newest message", async () => {
    const w = world();
    await w.reply("bot_1", "one");
    await w.bot("bot_1").readConversation(Date.now() + 86_400_000);
    later();
    await w.reply("bot_1", "two");
    expect(w.row("bots", "bot_1").unread_count).toBe(1);
  });

  it("counts messages from before this version as read", async () => {
    const w = world();
    const name = botAgentName("user_1", "bot_1");
    await w.reply("bot_1", "old");
    // As an earlier version left it: messages, but no read position and no summary.
    w.crash("BotAgent", name);
    w.storage("BotAgent", name).kv.delete("conversation-read-at");
    w.storage("BotAgent", name).kv.delete("conversation-synced");
    w.exec("UPDATE bots SET last_message_text = NULL, last_message_at = NULL, unread_count = 0, read_at = NULL");
    const old = Date.now();
    later();
    await w.bot("bot_1").syncConversation();
    expect(w.row("bots", "bot_1")).toMatchObject({ last_message_at: old, unread_count: 0, read_at: old });
    await w.reply("bot_1", "new");
    expect(w.row("bots", "bot_1").unread_count).toBe(1);
  });

  it("keeps a Vault value out of D1, also after a restart, and out of logs and events", async () => {
    const w = world();
    await w.reply("bot_1", `the key is ${SECRET}`);
    expect(w.row("bots", "bot_1").last_message_text).toContain("[secret]");
    w.crash("BotAgent", botAgentName("user_1", "bot_1"));
    w.exec("UPDATE bots SET last_message_text = NULL");
    w.storage("BotAgent", botAgentName("user_1", "bot_1")).kv.delete("conversation-synced");
    await w.bot("bot_1").syncConversation();
    expect(w.row("bots", "bot_1").last_message_text).toContain("[secret]");
    const events = w.bot("bot_1").sent.filter((f) => f.includes("conversation-updated"));
    expect(events.join("")).not.toContain(SECRET);
    expect(events.map((f) => (JSON.parse(f) as { value: unknown }).value)).toMatchObject([
      { kind: "bot", id: "bot_1", summary: { lastMessage: { text: expect.stringContaining("[secret]") } } },
    ]);
  });

  it("writes nothing when the Vault values are not available, and tries again", async () => {
    const w = world();
    w.state.hubDown = true;
    await w.reply("bot_1", `the key is ${SECRET}`);
    expect(w.row("bots", "bot_1").last_message_text).toBeNull();
    expect(w.bot("bot_1").alarms).toContain("syncConversation");
    w.state.hubDown = false;
    await w.bot("bot_1").syncConversation();
    expect(w.row("bots", "bot_1").last_message_text).toContain("[secret]");
    expect(logs.join("\n")).not.toContain(SECRET);
  });

  it("reads a reply that is newer than a message that the Bot read late", async () => {
    const w = world();
    const name = botAgentName("user_1", "bot_1");
    await w.reply("bot_1", "one");
    const at = Date.now();
    // `takeSteer` moves a waiting message to the end and keeps its time.
    drizzle(w.storage("BotAgent", name) as never, { schema })
      .insert(schema.messages)
      .values({
        id: "msg_steer",
        threadId: "main",
        role: "user",
        parts: [{ type: "text", content: "Sent before the reply" }],
        kind: "normal",
        runId: null,
        seq: 99,
        createdAt: at - 1,
        delivery: "sent",
      })
      .run();
    await w.bot("bot_1").readConversation(at);
    expect(w.row("bots", "bot_1")).toMatchObject({
      unread_count: 0,
      last_message_at: at,
      last_message_text: expect.stringContaining("Echo:"),
    });
  });

  it("tries a failed write again and never logs the text", async () => {
    const w = world();
    w.bot("bot_1");
    await until(() => expect(w.row("bots", "bot_1").read_at).toBe(0));
    w.state.d1Down = true;
    await w.reply("bot_1", "private words");
    expect(w.bot("bot_1").alarms).toContain("syncConversation");
    expect(w.row("bots", "bot_1").unread_count).toBe(0);
    w.state.d1Down = false;
    await w.bot("bot_1").syncConversation();
    expect(w.row("bots", "bot_1").unread_count).toBe(1);
    expect(logs.join("\n")).toContain("conversation.sync_failed");
    expect(logs.join("\n")).not.toMatch(/private words|D1 refused|hunter2/);
  });

  it("writes nothing when nothing changed", async () => {
    const w = world();
    await w.reply("bot_1", "one");
    const { writes } = w.state;
    await w.bot("bot_1").syncConversation();
    await w.bot("bot_1").readConversation(0);
    expect(w.state.writes).toBe(writes);
  });

  it("changes only the conversation of its own User", async () => {
    const w = world();
    await w.reply("bot_1", "for user one");
    await w.reply("bot_3", "for user two", "user_2");
    // Not possible over HTTP. Also then, the statement names the User.
    await w.bot("bot_3").updatePolicy({ preset: "ask-for-changes" });
    await w.reply("bot_3", "/send a@example.com intruder", "user_1");
    expect(w.row("bots", "bot_3").last_message_text).toContain("for user two");
    expect(w.approvals()).toEqual([]);
    expect(w.row("bots", "bot_1").last_message_text).toContain("for user one");
  });
});

describe("Open Approvals", () => {
  it("copies an open Approval and removes it after the answer", async () => {
    const w = world();
    await w.bot("bot_1").updatePolicy({ preset: "ask-for-changes" });
    await w.reply("bot_1", "/send a@example.com hello");
    expect(w.approvals()).toEqual([{ user_id: "user_1", bot_id: "bot_1", shown_in: null }]);
    const [approval] = await w.bot("bot_1").listApprovals("pending");
    await w.bot("bot_1").resolveApproval(approval!.id, false);
    expect(w.approvals()).toEqual([]);
  });

  it("removes an expired Approval", async () => {
    const w = world();
    await w.bot("bot_1").updatePolicy({ preset: "ask-for-changes" });
    await w.reply("bot_1", "/send a@example.com hello");
    const [approval] = await w.bot("bot_1").listApprovals("pending");
    vi.setSystemTime(new Date(approval!.expiresAt));
    await w.bot("bot_1").expireApproval({ approvalId: approval!.id });
    await w.bot("bot_1").syncConversation();
    expect(w.approvals()).toEqual([]);
  });

  it("names the Group, the Channel, or the asking Bot that shows the card", async () => {
    const w = world();
    await w.bot("bot_1").updatePolicy({ preset: "ask-for-changes" });
    const run = (kind: "group" | "channel" | "delegation", targetId: string, threadId: string) =>
      w.bot("bot_1").startSurfaceRun({
        kind,
        targetId,
        threadId,
        prompt: "/send a@example.com hello",
        systemPrompt: "",
        meta: kind === "delegation" ? { delegationId: targetId, fromBotId: "bot_2", chain: [] } : {},
      });
    await run("group", "grp_1", "group:grp_1");
    await run("channel", "chn_1", "channel:chn_1:cthr_1");
    await run("delegation", "dlg_1", "delegation:dlg_1");
    await until(() =>
      expect(
        w
          .approvals()
          .map((a) => (a as { shown_in: string }).shown_in)
          .sort(),
      ).toEqual(["bot_2", "chn_1", "grp_1"]),
    );
    // The chat of this Bot has no message from these Runs.
    expect(w.row("bots", "bot_1").last_message_text).toBeNull();
  });
});

describe("Conversation summary of a Group and a Channel", () => {
  const createdAt = "2026-12-27T09:00:00.000Z";
  const members = [member("bot_1"), member("bot_2")];
  const group: GroupView = {
    id: "grp_1",
    name: "Launch",
    members,
    leadBotId: "bot_1",
    responderMode: "mention",
    roundLimit: 6,
    archived: false,
    createdAt,
  };
  const channel: ChannelView = {
    id: "chn_1",
    slug: "launch",
    name: "Launch",
    description: "",
    members: members.map((m) => ({ ...m, subscriptions: [] })),
    archived: false,
    createdAt,
  };

  it("counts the messages of a Group", async () => {
    const w = world();
    w.exec(
      "INSERT INTO groups (id, user_id, name, lead_bot_id, responder_mode, round_limit, created_at) VALUES ('grp_1', 'user_1', 'Launch', 'bot_1', 'mention', 6, 1)",
    );
    const g = w.object("GroupDO", "user_1:grp_1");
    await g.configure(group, "Alex", true);
    await g.syncConversation();
    expect(w.row("groups", "grp_1")).toMatchObject({
      unread_count: 2,
      last_message_text: expect.stringMatching(/bot_2/),
    });
    later();
    const before = (await g.getState()).position;
    await g.postMessage(`Hello ${SECRET}`);
    expect(g.sent.filter((f) => f.includes("group-updated")).map((f) => JSON.parse(f) as unknown)).toContainEqual(
      expect.objectContaining({
        value: expect.objectContaining({
          change: expect.objectContaining({
            previous: before,
            messages: [expect.objectContaining({ text: `Hello ${SECRET}` })],
          }),
        }),
      }),
    );
    await g.readConversation(Date.now());
    expect(w.row("groups", "grp_1")).toEqual({
      last_message_text: "You: Hello [secret]",
      last_message_at: Date.now(),
      unread_count: 0,
      read_at: Date.now(),
    });
  });

  it("takes the newest post of all Threads of a Channel", async () => {
    const w = world();
    w.exec("INSERT INTO channels (id, user_id, slug, name, created_at) VALUES ('chn_1', 'user_1', 'launch', 'L', 1)");
    const c = w.object("ChannelDO", "user_1:chn_1");
    await c.configure(channel, true);
    later();
    const first = await c.postThread({ markdown: "First" });
    later();
    await c.postThread({ markdown: "Second" });
    later();
    await c.postBotReply(first.threadId, "bot_1", "An **answer**");
    await c.syncConversation();
    const events = c.sent.map((f) => JSON.parse(f) as { name: string; value: unknown });
    expect(events.filter((e) => e.name === "duckbot.channel-updated").map((e) => e.value)).toContainEqual(
      expect.objectContaining({
        threadId: first.threadId,
        change: expect.objectContaining({
          threads: [
            expect.objectContaining({ id: first.threadId, replies: expect.objectContaining({ replyCount: 1 }) }),
          ],
          details: [expect.objectContaining({ replies: [expect.objectContaining({ markdown: "An **answer**" })] })],
        }),
      }),
    );
    expect(events.filter((e) => e.name === "duckbot.conversation-updated").at(-1)?.value).toMatchObject({
      summary: { kind: "channel", lastMessage: { text: "An answer" }, unread: 3 },
    });
    expect(w.row("channels", "chn_1")).toMatchObject({
      last_message_text: "An answer",
      last_message_at: Date.now(),
      unread_count: 3,
    });
    await c.readConversation(Date.now());
    expect(w.row("channels", "chn_1").unread_count).toBe(0);
  });
});
