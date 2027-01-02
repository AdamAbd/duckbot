import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { botAgentName, type BotDeletion, type ChannelView, type GroupView, type MemberBot } from "@duckbot/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { HarnessEnv } from "../env";
import { RelayCore } from "../relay/relay-core";
import { DEV_VAULT_MASTER_KEY } from "../permissions/vault-crypto";
import { EmailStore } from "../surfaces/email/store";
import { processInboundEmail } from "../surfaces/email/inbound";
import { fakeDoStorage, tableNames } from "../testing/do-sqlite";
import { echoModel } from "../turn/echo-model";
import type { TurnModel } from "../turn/run-turn";
import { BOT_DELETION_STEPS, type BotDeletionStep } from "./bot-deletion";

/**
 * Delete Bot on the real `UserHub`, `BotAgent`, `GroupDO`, `ChannelDO`, and `RelayCore`, with the
 * real D1 and Durable Object migrations on `node:sqlite`. R2 and Vectorize are local fakes.
 */

const objects = vi.hoisted(() => ({ get: (_namespace: unknown, _name: string): unknown => undefined }));

interface AlarmRow {
  id: string;
  callback: string;
  payload: string;
  at: number;
}

vi.mock("../rpc", () => ({
  agentStub: async (namespace: unknown, name: string) => objects.get(namespace, name),
}));
vi.mock("agents", () => ({
  Agent: class {
    constructor(
      readonly ctx: { storage: ReturnType<typeof fakeDoStorage> },
      readonly env: unknown,
    ) {
      this.sql("CREATE TABLE IF NOT EXISTS cf_agents_schedules (id TEXT, callback TEXT, payload TEXT, at INTEGER)");
    }
    private sql(query: string, ...values: unknown[]) {
      return this.ctx.storage.sql.exec(query, ...values).toArray();
    }
    broadcast() {}
    getConnection() {}
    getConnections() {
      return [];
    }
    keepAliveWhile<T>(work: () => Promise<T>) {
      return work();
    }
    async schedule(when: Date | string | number, callback: string, payload: unknown) {
      const id = crypto.randomUUID();
      const at = when instanceof Date ? when.getTime() : Date.now() + 60_000;
      this.sql(
        "INSERT INTO cf_agents_schedules VALUES (?, ?, ?, ?)",
        id,
        callback,
        JSON.stringify(payload ?? null),
        at,
      );
      return { id, callback, payload };
    }
    async listSchedules() {
      return this.sql("SELECT * FROM cf_agents_schedules");
    }
    async getSchedules() {
      return this.sql("SELECT * FROM cf_agents_schedules");
    }
    async getScheduleById(id: string) {
      return this.sql("SELECT * FROM cf_agents_schedules WHERE id = ?", id)[0];
    }
    async cancelSchedule(id: string) {
      this.sql("DELETE FROM cf_agents_schedules WHERE id = ?", id);
      return true;
    }
  },
}));

const { BotAgent } = await import("./bot-agent");
const { UserHub } = await import("../hub/user-hub");
const { GroupDO } = await import("../groups/group-do");
const { ChannelDO } = await import("../channels/channel-do");

class EchoBot extends BotAgent {
  /** The Computer of the Bot. Null: it cannot be reached. */
  static computer: { cancel(runId: string): Promise<void> } | null = null;
  protected override coding() {
    const manager = super.coding();
    Object.assign(manager, {
      computer: async () => {
        if (!EchoBot.computer) throw new Error("The Computer is not reachable");
        return { executor: EchoBot.computer, computerId: "cmp_1" };
      },
    });
    return manager;
  }
  protected override async createModels(): Promise<TurnModel[]> {
    return [{ adapter: echoModel(), vendor: "openai", modelId: "echo" }];
  }
}
const CLASSES = { BotAgent: EchoBot, UserHub, GroupDO, ChannelDO };
type Kind = keyof typeof CLASSES;
type Instance<K extends Kind> = InstanceType<(typeof CLASSES)[K]>;

const D1_MIGRATIONS = join(import.meta.dirname, "../../../db/migrations/d1");

const VICTIM = "bot_1"; // `bot_10` has the same start: a prefix match would delete it too.
const NEIGHBOR = "bot_10";
const CHIEF = "bot_cos";
const STRANGER = "bot_2";
const OWNERS: Record<string, string> = {
  [VICTIM]: "user_1",
  [NEIGHBOR]: "user_1",
  [CHIEF]: "user_1",
  [STRANGER]: "user_2",
};
/** Any mention of the deleted Bot, but not of `bot_10`. */
const MENTION = /bot_1\b/;
const REMOVED_OBJECTS = "account:removed-objects";

type Row = Record<string, unknown>;
const rows = (db: DatabaseSync, table: string) => db.prepare(`SELECT * FROM "${table}"`).all() as Row[];
const dump = (db: DatabaseSync) => Object.fromEntries(tableNames(db).map((t) => [t, rows(db, t)]));

/** Insert one row. Every required column that is not given gets a private text of this owner. */
function seed(db: DatabaseSync, table: string, owner: string, values: Row = {}) {
  const columns = db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{
    name: string;
    type: string;
    notnull: number;
    pk: number;
  }>;
  const row = Object.fromEntries(
    columns
      .filter((c) => c.name in values || c.notnull || c.pk)
      .map((c) => [c.name, values[c.name] ?? (/int/i.test(c.type) ? 1 : JSON.stringify(`private ${table} ${owner}`))]),
  );
  const names = Object.keys(row);
  db.prepare(
    `INSERT INTO "${table}" (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`,
  ).run(...(Object.values(row) as string[]));
}

class World {
  /** Throws, or never answers, when an operation on a store matches. */
  fault: { match: RegExp; hang?: boolean } | null = null;
  readonly d1 = new DatabaseSync(":memory:");
  readonly r2 = new Map<string, string>();
  readonly vectors = new Map<string, unknown>();
  private readonly storages = new Map<string, ReturnType<typeof fakeDoStorage>>();
  private readonly instances = new Map<string, unknown>();
  readonly relayDb = fakeDoStorage();
  readonly relay = new RelayCore({
    sql: this.relayDb.sql,
    sockets: () => [],
    lastPing: () => null,
    now: () => Date.now(),
    deliverToBot: async () => undefined,
    recordUsage: async () => undefined,
    onDesktopOnline: async () => undefined,
    saveDevice: async () => undefined,
    verify: async () => true,
    randomNonce: () => "nonce",
  });
  readonly env: HarnessEnv;

  constructor() {
    for (const file of readdirSync(D1_MIGRATIONS).sort()) {
      if (file.endsWith(".sql")) this.d1.exec(readFileSync(join(D1_MIGRATIONS, file), "utf8"));
    }
    this.d1.exec("PRAGMA foreign_keys = ON");
    this.env = {
      BotAgent: "BotAgent",
      UserHub: "UserHub",
      GroupDO: "GroupDO",
      ChannelDO: "ChannelDO",
      DesktopRelay: {
        idFromName: (name: string) => name,
        get: () => ({
          forgetBot: async (name: string) => {
            await this.op(`relay forget ${name}`);
            await this.relay.forgetBot(name);
          },
          rememberBot: async (name: string) => this.relay.rememberBot(name),
          cancelRun: async (runId: string) => {
            this.cancelledRuns.push(runId);
            return { ok: true, payload: {} };
          },
        }),
      },
      DB: this.fakeD1(),
      R2: this.fakeR2(),
      VECTORIZE: {
        upsert: async (list: Array<{ id: string }>) => {
          for (const v of list) this.vectors.set(v.id, v);
        },
        deleteByIds: async (ids: string[]) => {
          await this.op(`vectorize delete ${ids.join(" ")}`);
          for (const id of ids) this.vectors.delete(id);
        },
        query: async () => ({ matches: [] }),
      },
      ENVIRONMENT: "test",
      ECHO_MODEL: "on",
    } as unknown as HarnessEnv;
    objects.get = (kind, name) => this.object(kind as Kind, name);
  }

  private check(label: string): void {
    if (this.fault && !this.fault.hang && this.fault.match.test(label)) throw new Error("injected failure");
  }

  private async op(label: string): Promise<void> {
    this.check(label);
    if (this.fault?.hang && this.fault.match.test(label)) await new Promise(() => undefined);
  }

  private fakeD1() {
    const statement = (query: string, values: unknown[] = []) => {
      const all = () => {
        this.check(`d1 ${query}`);
        return this.d1.prepare(query).all(...(values as string[]));
      };
      return {
        bind: (...next: unknown[]) => statement(query, next),
        all: async () => ({ results: all() }),
        first: async () => all()[0] ?? null,
        run: async () => {
          await this.op(`d1 ${query}`);
          return { results: all() };
        },
        now: all,
      };
    };
    return {
      prepare: (query: string) => statement(query),
      batch: async (list: Array<{ now(): unknown }>) => {
        this.d1.exec("BEGIN");
        try {
          const out = list.map((s) => s.now());
          this.d1.exec("COMMIT");
          return out;
        } catch (error) {
          this.d1.exec("ROLLBACK");
          throw error;
        }
      },
    };
  }

  private fakeR2() {
    return {
      // Two objects per page, so the deletion must read more than one page.
      list: async ({ prefix }: { prefix: string }) => {
        const keys = [...this.r2.keys()].filter((k) => k.startsWith(prefix));
        return { objects: keys.slice(0, 2).map((key) => ({ key })), truncated: keys.length > 2 };
      },
      delete: async (keys: string | string[]) => {
        await this.op(`r2 delete ${String(keys)}`);
        for (const key of [keys].flat()) this.r2.delete(key);
      },
      put: async (key: string, value: string) => void this.r2.set(key, value),
    };
  }

  storage(kind: Kind, name: string) {
    const key = `${kind} ${name}`;
    let storage = this.storages.get(key);
    if (!storage) {
      const real = fakeDoStorage();
      storage = {
        ...real,
        sql: {
          exec: (query: string, ...values: unknown[]) => {
            this.check(`${key} ${query}`);
            return real.sql.exec(query, ...values);
          },
        },
        deleteAll: async () => {
          await this.op(`${key} deleteAll`);
          await real.deleteAll();
        },
      };
      this.storages.set(key, storage);
    }
    return storage;
  }

  object<K extends Kind>(kind: K, name: string): Instance<K> {
    const key = `${kind} ${name}`;
    let instance = this.instances.get(key) as Instance<K> | undefined;
    if (!instance) {
      const ctx = { storage: this.storage(kind, name), abort: () => this.instances.delete(key) };
      instance = new (CLASSES[kind] as unknown as new (ctx: unknown, env: unknown) => Instance<K>)(ctx, this.env);
      Object.assign(instance, { name });
      this.instances.set(key, instance);
      instance.onStart();
    }
    return instance;
  }

  bot(id: string) {
    return this.object("BotAgent", botAgentName(OWNERS[id]!, id));
  }
  botDb(id: string) {
    return this.storage("BotAgent", botAgentName(OWNERS[id]!, id)).db;
  }
  hub() {
    return this.object("UserHub", "user_1");
  }
  hubDb() {
    return this.storage("UserHub", "user_1").db;
  }
  group() {
    return this.object("GroupDO", "user_1:grp_1");
  }
  channel() {
    return this.object("ChannelDO", "user_1:chn_1");
  }

  /** The Durable Object loses its memory. The next call starts it again. */
  crash(kind: Kind, name: string) {
    this.instances.delete(`${kind} ${name}`);
  }

  alarms(kind: Kind, name: string): AlarmRow[] {
    return rows(this.storage(kind, name).db, "cf_agents_schedules") as unknown as AlarmRow[];
  }

  /** Run the alarms of the hub that continue a deletion, as if their time came. */
  async fireDeletionAlarms(): Promise<void> {
    for (const alarm of this.alarms("UserHub", "user_1")) {
      this.hubDb().prepare("DELETE FROM cf_agents_schedules WHERE id = ?").run(alarm.id);
      expect(alarm.callback).toBe("continueBotDeletion");
      await this.hub().continueBotDeletion(JSON.parse(alarm.payload) as { botId: string });
    }
  }

  step(): string | undefined {
    const [row] = rows(this.hubDb(), "bot_deletions");
    return row?.step as string | undefined;
  }

  /** Everything that does not mention the deleted Bot. */
  others() {
    const keep = (tables: Record<string, Row[]>) =>
      Object.fromEntries(
        Object.entries(tables).map(([t, list]) => [t, list.filter((r) => !MENTION.test(JSON.stringify(r)))]),
      );
    const agents = [NEIGHBOR, CHIEF, STRANGER].map((id) => dump(this.botDb(id)));
    const { cf_agents_schedules: _, ...hub } = keep(dump(this.hubDb()));
    // This entry stays, but not the id of the deleted Bot that wrote it (tested on its own).
    hub.shared_profile = hub.shared_profile!.filter((r) => r.key !== "Key Research Bot");
    return structuredClone({
      d1: keep(dump(this.d1)),
      hub,
      agents,
      relay: keep(dump(this.relayDb.db)),
      r2: [...this.r2].filter(([k]) => !MENTION.test(k)),
      vectors: [...this.vectors.keys()].filter((id) => !this.victimVectors.includes(id)),
    });
  }

  victimVectors: string[] = [];
  readonly cancelledRuns: string[] = [];

  expectNothingLeft() {
    expect(JSON.stringify(dump(this.d1))).not.toMatch(MENTION);
    // Only the ID, so that the removal of the account can delete the mark in the `BotAgent`.
    const { settings, ...hub } = dump(this.hubDb());
    const removed = settings!.filter((s) => s.key === REMOVED_OBJECTS);
    expect(removed.map((s) => JSON.parse(String(s.value)))).toEqual([[{ kind: "bot", id: VICTIM }]]);
    expect(JSON.stringify([hub, settings!.filter((s) => s.key !== REMOVED_OBJECTS)])).not.toMatch(MENTION);
    expect(JSON.stringify(dump(this.relayDb.db))).not.toMatch(MENTION);
    expect([...this.r2.keys()].filter((k) => MENTION.test(k))).toEqual([]);
    expect(this.victimVectors.filter((id) => this.vectors.has(id))).toEqual([]);
    const storage = this.storage("BotAgent", botAgentName("user_1", VICTIM));
    expect(JSON.stringify(dump(storage.db))).not.toContain("private");
    expect([...storage.kv.list()]).toEqual([["deletion", "deleted"]]);
    expect(rows(this.storage("GroupDO", "user_1:grp_1").db, "group_queue")).toEqual([]);
    expect(rows(this.storage("GroupDO", "user_1:grp_1").db, "group_work")).toEqual([]);
    expect(rows(this.storage("ChannelDO", "user_1:chn_1").db, "channel_work")).toEqual([]);
  }
}

const member = (id: string, name: string): MemberBot => ({
  id,
  slug: id.replace("_", "-"),
  name,
  character: "research-bot",
  description: "",
});
const NAMES: Record<string, string> = {
  [CHIEF]: "Chief of Staff",
  [VICTIM]: "Research Bot",
  [NEIGHBOR]: "Code Bot",
  [STRANGER]: "Other Bot",
};

/** Two Users, four Bots, and private data of each Bot in every place. */
async function seeded(): Promise<World> {
  const w = new World();
  for (const id of ["user_1", "user_2"]) seed(w.d1, "user", id, { id, email: `${id}@example.com` });
  for (const [i, id] of [CHIEF, VICTIM, NEIGHBOR, STRANGER].entries()) {
    const user = OWNERS[id]!;
    seed(w.d1, "bots", id, {
      id,
      user_id: user,
      slug: id.replace("_", "-"),
      name: NAMES[id],
      role: id === CHIEF ? "chief-of-staff" : "specialist",
      created_at: i + 1,
    });
    seed(w.d1, "reports", id, { user_id: user, bot_id: id, r2_key: `reports/rep_${id}.html` });
    seed(w.d1, "email_threads", id, { id: `et_${id}`, user_id: user, bot_id: id });
    seed(w.d1, "email_messages", id, { user_id: user, email_thread_id: `et_${id}` });
    w.r2.set(`reports/rep_${id}.html`, "private");
    for (const n of [1, 2, 3]) w.r2.set(`attachments/${user}/${id}/file-${n}`, "private");
    w.r2.set(`archive/${user}/${id}/2026-01.jsonl`, "private");
    w.r2.set(`skills/${user}/shared/SKILL.md`, "the Skill of the User");

    // The Bot's own Durable Object: one row in every table, plus Memory over the real path.
    const bot = w.bot(id);
    const db = w.botDb(id);
    for (const table of tableNames(db)) {
      if (
        table.startsWith("cf_agents") ||
        table.startsWith("__") ||
        table.includes("migrations") ||
        table === "messages_fts" ||
        table.startsWith("messages_fts_")
      )
        continue;
      seed(db, table, id);
    }
    db.prepare("INSERT INTO messages_fts (content, thread_id, message_id) VALUES (?, 'main', ?)").run(
      `private messages_fts ${id}`,
      `fts_${id}`,
    );
    db.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('name', ?, 1)").run(JSON.stringify(NAMES[id]));
    await bot.addLongTerm(`The User likes ${id}`);
    await bot.schedule(60, "fireRoutine", { routineId: "rtn_1" });

    if (user === "user_1") {
      w.hub();
      const hub = w.hubDb();
      seed(hub, "desk_items", id, { id: `dsk_${id}`, bot_id: id, ref_id: `ref_${id}` });
      seed(hub, "secret_requests", id, { id: `sreq_${id}`, bot_id: id });
      seed(hub, "shared_profile", id, { key: `Key ${NAMES[id]}`, value: "of the User", updated_by_bot_id: id });
      seed(hub, "shared_memories", id, { id: `${id}:mem_1`, bot_id: id });
    }
    w.relay.rememberBot(botAgentName(user, id));
    seed(w.relayDb.db, "runs", id, { run_id: `run_${id}`, bot_name: botAgentName(user, id), ended_at: 2 });
  }
  w.victimVectors = rows(w.botDb(VICTIM), "long_term_memory").map((r) => String(r.id));

  const members = [CHIEF, VICTIM, NEIGHBOR].map((id) => member(id, NAMES[id]!));
  const createdAt = new Date().toISOString();
  seed(w.d1, "groups", "grp_1", { id: "grp_1", user_id: "user_1", lead_bot_id: VICTIM });
  seed(w.d1, "channels", "chn_1", { id: "chn_1", user_id: "user_1", slug: "launch" });
  for (const m of members) {
    seed(w.d1, "group_members", "", { group_id: "grp_1", bot_id: m.id });
    seed(w.d1, "channel_members", "", { channel_id: "chn_1", bot_id: m.id });
  }
  const group: GroupView = {
    id: "grp_1",
    name: "Launch",
    members,
    leadBotId: VICTIM,
    responderMode: "mention",
    roundLimit: 6,
    archived: false,
    createdAt,
  };
  await w.group().configure(group, "Alex", true);
  const channel: ChannelView = {
    id: "chn_1",
    slug: "launch",
    name: "Launch",
    description: "",
    members: members.map((m) => ({ ...m, subscriptions: [] })),
    archived: false,
    createdAt,
  };
  await w.channel().configure(channel, true);
  seed(w.storage("GroupDO", "user_1:grp_1").db, "group_work", VICTIM, { bot_id: VICTIM, status: "waiting" });
  seed(w.storage("ChannelDO", "user_1:chn_1").db, "channel_work", VICTIM, { bot_id: VICTIM, status: "waiting" });
  // The conversation summaries are in D1 before a test takes its copy.
  for (const owner of [...Object.keys(OWNERS).map((id) => w.bot(id)), w.group(), w.channel()])
    await owner.syncConversation();
  return w;
}

beforeEach(() => {
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const DELETED: BotDeletion = { status: "deleted" };
const DELETING: BotDeletion = { status: "deleting" };

/** One operation of each step, by the store that does it. */
const FAILURES: Record<BotDeletionStep, RegExp> = {
  block: /^d1 UPDATE bots SET deleting_at/,
  stop: /^BotAgent user_1:bot_1 select .*"coding_runs"/i,
  surfaces: /^GroupDO user_1:grp_1 delete from "group_queue"/,
  "memory-index": /^vectorize delete/,
  object: /^BotAgent user_1:bot_1 deleteAll/,
  files: /^r2 delete .*archive/,
  directory: /^d1 DELETE FROM email_threads/,
  hub: /^UserHub user_1 delete from "secret_requests"/,
  relay: /^relay forget/,
  record: /^d1 DELETE FROM bots/,
};

describe("Delete Bot", () => {
  it("removes the Trigger index entry and refuses a late write", async () => {
    const w = await seeded();
    const hub = w.hub();
    const version = await hub.invalidateTriggerRoutes(VICTIM);
    expect(await hub.deleteBot(VICTIM)).toEqual(DELETED);
    await hub.saveTriggerRoutes(VICTIM, version, []);
    await expect(hub.invalidateTriggerRoutes(VICTIM)).rejects.toThrow("[not_found]");
    w.expectNothingLeft();
  });

  it("removes the data of the Bot from every place and keeps all other data", async () => {
    const w = await seeded();
    const before = w.others();
    expect(await w.hub().deleteBot(VICTIM)).toEqual(DELETED);
    w.expectNothingLeft();
    const after = w.others();
    // The Group row named the Bot as its lead: now it names the Chief of Staff.
    expect(after.d1.groups).toEqual([expect.objectContaining({ id: "grp_1", lead_bot_id: CHIEF })]);
    expect({ ...after, d1: { ...after.d1, groups: [] } }).toEqual({ ...before, d1: { ...before.d1, groups: [] } });
    expect(w.alarms("UserHub", "user_1")).toEqual([]);
    expect((await w.hub().sharedProfile()).entries).toContainEqual(
      expect.objectContaining({ key: "Key Research Bot" }),
    );
  });

  it("keeps the Secrets, the Apps, the settings and the Tasks that are not of this Bot", async () => {
    const w = await seeded();
    const hub = w.hubDb();
    for (const table of tableNames(hub)) {
      if (/^cf_agents|^__|migrations|^bot_deletions$/.test(table) || rows(hub, table).length > 0) continue;
      seed(hub, table, "the User");
    }
    const { shared_profile: _, cf_agents_schedules: _alarms, bot_deletions: _state, ...before } = dump(hub);
    expect(Object.keys(before)).toEqual(expect.arrayContaining(["secrets", "settings"]));
    const ofOthers = (list: Row[]) => list.filter((r) => !MENTION.test(JSON.stringify(r)));
    const tasks = rows(w.botDb(NEIGHBOR), "tasks");
    expect(tasks.length).toBeGreaterThan(0);
    expect(await w.hub().deleteBot(VICTIM)).toEqual(DELETED);
    const after = dump(hub);
    after.settings = after.settings!.filter((s) => s.key !== REMOVED_OBJECTS);
    for (const [table, list] of Object.entries(before)) expect(after[table], table).toEqual(ofOthers(list));
    expect(rows(w.botDb(NEIGHBOR), "tasks")).toEqual(tasks);
  });

  it("posts Task ready in the Thread of a Task that waited only on a Task of the Bot", async () => {
    const w = await seeded();
    for (const id of [CHIEF, VICTIM, NEIGHBOR]) w.botDb(id).exec("DELETE FROM tasks");
    const user = { kind: "user" } as const;
    const own = await w.bot(VICTIM).createTask({ title: "Research" }, user);
    const other = await w.bot(CHIEF).createTask({ title: "Plan" }, user);
    const { threadId } = await w.channel().linkTask({ title: "Write", taskId: "task_x", bot: "bot-10" });
    for (const [title, dependsOn] of [
      ["Write", [own.id]],
      ["Publish", [own.id, other.id]],
    ] as const) {
      const task = await w.bot(NEIGHBOR).createTask({ title, dependsOn }, user);
      await w.bot(NEIGHBOR).linkTaskThread(task.id, { channelId: "chn_1", channelSlug: "launch", threadId });
    }
    // The stop fails one time. The second attempt must not post again.
    w.fault = { match: FAILURES.stop };
    expect(await w.hub().deleteBot(VICTIM)).toEqual(DELETING);
    w.fault = null;
    expect(await w.hub().deleteBot(VICTIM)).toEqual(DELETED);
    const posts = rows(w.storage("ChannelDO", "user_1:chn_1").db, "channel_posts").map((r) => r.markdown);
    expect(posts.filter((p) => String(p).startsWith("Task ready"))).toEqual(["Task ready: Write"]);
  });

  it("keeps the messages in Groups and Channels with the name of the Bot", async () => {
    const w = await seeded();
    await w.hub().deleteBot(VICTIM);
    const group = await w.group().getState();
    const own = group.messages.filter((m) => m.author.kind === "bot" && m.author.botId === VICTIM);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((m) => m.author.kind === "bot" && m.author.name === "Research Bot")).toBe(true);
    const posts = JSON.stringify(rows(w.storage("ChannelDO", "user_1:chn_1").db, "channel_posts"));
    expect(posts).toMatch(MENTION);
    for (const table of ["group_members", "channel_members"]) {
      expect(rows(w.d1, table).map((r) => r.bot_id)).toEqual(expect.arrayContaining([CHIEF, NEIGHBOR]));
      expect(rows(w.d1, table)).toHaveLength(2);
    }
  });

  it("knows every table that has a column for a Bot", () => {
    // A new table here needs a step in `BotDeletions` and a line in cloudflare.md "Bot Deletion".
    const w = new World();
    w.hub();
    const withBot = (db: DatabaseSync) =>
      tableNames(db).filter((t) =>
        (db.prepare(`PRAGMA table_info("${t}")`).all() as Array<{ name: string }>).some((c) => /bot_id/.test(c.name)),
      );
    expect(withBot(w.d1)).toEqual([
      "bot_shares",
      "channel_members",
      "email_threads",
      "group_members",
      "groups",
      "open_approvals",
      "reports",
      // `telegram_bot_id` is the external BotFather bot ID; UserHub reassigns `answeringBotId` to Chief of Staff.
      "telegram_connections",
    ]);
    expect(withBot(w.hubDb())).toEqual([
      "bot_deletions",
      "desk_items",
      "secret_requests",
      "shared_memories",
      "shared_profile",
    ]);
  });

  it.each(BOT_DELETION_STEPS)("continues from `%s` after this step fails", async (step) => {
    const w = await seeded();
    const before = w.others();
    w.fault = { match: FAILURES[step] };
    expect(await w.hub().deleteBot(VICTIM)).toEqual(DELETING);
    expect(w.step()).toBe(step);

    // Still broken: the same step stays, with exactly one alarm, and no success.
    await w.fireDeletionAlarms();
    expect(w.step()).toBe(step);
    expect(w.alarms("UserHub", "user_1")).toHaveLength(1);
    expect(rows(w.hubDb(), "bot_deletions")[0]).toMatchObject({ attempts: 2 });

    w.fault = null;
    await w.fireDeletionAlarms();
    expect(w.step()).toBeUndefined();
    w.expectNothingLeft();
    const after = w.others();
    expect({ ...after, d1: { ...after.d1, groups: [] } }).toEqual({ ...before, d1: { ...before.d1, groups: [] } });
    expect(w.alarms("UserHub", "user_1")).toEqual([]);
  });

  it("continues after the UserHub stops in the middle of a step", async () => {
    const w = await seeded();
    w.fault = { match: FAILURES.files, hang: true };
    void w.hub().deleteBot(VICTIM);
    await vi.waitFor(() => expect(w.step()).toBe("files"));
    w.crash("UserHub", "user_1");
    w.fault = null;
    expect(w.alarms("UserHub", "user_1")).toHaveLength(1);
    await w.fireDeletionAlarms();
    w.expectNothingLeft();
  });

  it("sets an alarm on start when the crash came before the first alarm", async () => {
    const w = await seeded();
    seed(w.hubDb(), "bot_deletions", "", { bot_id: VICTIM, step: "block" });
    w.crash("UserHub", "user_1");
    w.hub();
    await vi.waitFor(() => expect(w.alarms("UserHub", "user_1")).toHaveLength(1));
    await w.fireDeletionAlarms();
    w.expectNothingLeft();
  });

  it("gives the same answer to a second request", async () => {
    const w = await seeded();
    expect(await Promise.all([w.hub().deleteBot(VICTIM), w.hub().deleteBot(VICTIM)])).toEqual([DELETED, DELETED]);

    const failing = await seeded();
    failing.fault = { match: FAILURES.files };
    expect(await failing.hub().deleteBot(VICTIM)).toEqual(DELETING);
    expect(await failing.hub().deleteBot(VICTIM)).toEqual(DELETING);
    expect(failing.step()).toBe("files");
    expect(failing.alarms("UserHub", "user_1")).toHaveLength(1);
  });

  it("refuses a Bot of a different User", async () => {
    const w = await seeded();
    const before = w.others();
    await expect(w.hub().deleteBot(STRANGER)).rejects.toThrow("[not_found]");
    expect(w.others()).toEqual(before);
    expect(rows(w.hubDb(), "bot_deletions")).toEqual([]);
  });
});

describe("A Bot in deletion", () => {
  it("stops the active Run before its data goes", async () => {
    const w = await seeded();
    const bot = w.bot(VICTIM);
    (
      bot as unknown as { handleUserMessage(c: null, threadId: string, runId: string, text: string): void }
    ).handleUserMessage(null, "main", "run_live", "/slowstep 30");
    const status = () => rows(w.botDb(VICTIM), "turns").find((t) => t.run_id === "run_live")?.status;
    await vi.waitFor(() => expect(status()).toBe("working"));
    w.fault = { match: FAILURES["memory-index"] };
    expect(await w.hub().deleteBot(VICTIM)).toEqual(DELETING);
    expect(status()).toBe("stopped");
    expect(w.alarms("BotAgent", "user_1:bot_1")).toEqual([]);
  });

  it("stops the active Coding Agent Run before its data goes", async () => {
    const w = await seeded();
    seed(w.botDb(VICTIM), "coding_runs", VICTIM, {
      id: "run_code",
      kind: "coding-agent",
      agent: "codex",
      executor: "desktop",
      desktop_id: "dsk_1",
      mode: "interactive",
      status: "running",
    });
    w.fault = { match: FAILURES["memory-index"] };
    expect(await w.hub().deleteBot(VICTIM)).toEqual(DELETING);
    expect(new Set(w.cancelledRuns)).toEqual(new Set(["run_code"]));
    expect(rows(w.botDb(VICTIM), "coding_runs").find((r) => r.id === "run_code")?.status).toBe("cancelled");
  });

  it("fails the step while a Computer does not confirm the stop, until the time budget ends", async () => {
    const run = { kind: "coding-agent", agent: "codex", executor: "computer", mode: "interactive", status: "running" };
    const w = await seeded();
    seed(w.botDb(VICTIM), "coding_runs", VICTIM, {
      ...run,
      id: "run_code",
      started_at: Date.now(),
      budget_seconds: 3600,
    });
    const status = () => rows(w.botDb(VICTIM), "coding_runs").find((r) => r.id === "run_code")?.status;
    EchoBot.computer = null;
    expect(await w.hub().deleteBot(VICTIM)).toEqual(DELETING);
    expect(w.step()).toBe("stop");
    expect(status()).toBe("running");

    const stopped: string[] = [];
    EchoBot.computer = { cancel: async (id) => void stopped.push(id) };
    expect(await w.hub().deleteBot(VICTIM)).toEqual(DELETED);
    expect(stopped).toContain("run_code");

    // The Computer ended this Run itself: a Computer that is gone does not block the deletion.
    const late = await seeded();
    seed(late.botDb(VICTIM), "coding_runs", VICTIM, { ...run, id: "run_old", started_at: 1, budget_seconds: 60 });
    EchoBot.computer = null;
    expect(await late.hub().deleteBot(VICTIM)).toEqual(DELETED);
  });

  it.each(["memory-index", "files"] as const)("starts no Run and gets no Trigger while `%s` waits", async (step) => {
    const w = await seeded();
    w.fault = { match: FAILURES[step] };
    await w.hub().deleteBot(VICTIM);
    await new Promise((resolve) => setTimeout(resolve, 5));
    // Also after a restart of the Bot.
    w.crash("BotAgent", "user_1:bot_1");
    const bot = w.bot(VICTIM);
    const before = dump(w.botDb(VICTIM));
    await bot.fireRoutine({ routineId: "rtn_1" });
    await bot.heartbeat();
    await bot.dream();
    await bot.receiveTriggerEvent({ eventId: "evt_1" } as never);
    await bot
      .startSurfaceRun({
        kind: "group",
        runId: "run_late",
        targetId: "grp_1",
        threadId: "group:grp_1",
        prompt: "Hello",
        systemPrompt: "",
        meta: {},
      })
      .catch(() => undefined);
    await expect(bot.startCodingRun({})).rejects.toThrow("[not_found]");
    expect(dump(w.botDb(VICTIM))).toEqual(before);
  });

  it("stores nothing new for it in the UserHub", async () => {
    const w = await seeded();
    w.fault = { match: FAILURES.relay };
    await w.hub().deleteBot(VICTIM);
    await expect(w.hub().putSharedMemory(VICTIM, "mem_9", "late")).rejects.toThrow("[not_found]");
    await expect(
      w.hub().putDeskItem({ type: "routine", botId: VICTIM, refId: "ref_9", title: "Late" }),
    ).rejects.toThrow("[not_found]");
    expect(JSON.stringify(rows(w.hubDb(), "desk_items"))).not.toMatch(MENTION);
  });
});

describe("Late work after the deletion", () => {
  const surfaceRun = {
    kind: "group" as const,
    runId: "run_late",
    targetId: "grp_1",
    threadId: "group:grp_1",
    prompt: "private late prompt",
    systemPrompt: "",
    meta: {},
  };

  it("a Heartbeat, a Routine, a Trigger, a Desktop or a Coding Agent makes no data", async () => {
    const w = await seeded();
    expect(await w.hub().deleteBot(VICTIM)).toEqual(DELETED);
    const late: Array<[string, (bot: Instance<"BotAgent">) => Promise<unknown>]> = [
      ["heartbeat", (bot) => bot.heartbeat()],
      ["dream", (bot) => bot.dream()],
      ["fireRoutine", (bot) => bot.fireRoutine({ routineId: "rtn_1" })],
      ["receiveTriggerEvent", (bot) => bot.receiveTriggerEvent({ eventId: "evt_1" } as never)],
      ["codingRunEvent", (bot) => bot.codingRunEvent({ runId: "run_bot_1" } as never)],
      ["onExecutorOnline", (bot) => bot.onExecutorOnline()],
      ["startSurfaceRun", (bot) => bot.startSurfaceRun(surfaceRun)],
      ["startCodingRun", (bot) => bot.startCodingRun({ agent: "codex", prompt: "private" })],
      ["exportBot", (bot) => bot.exportBot("bot-1")],
      ["addLongTerm", (bot) => bot.addLongTerm("private late fact")],
    ];
    for (const [name, call] of late) {
      // Before the Durable Object restarts, and after it.
      for (const restart of [false, true]) {
        if (restart) w.crash("BotAgent", "user_1:bot_1");
        await call(w.bot(VICTIM)).catch(() => undefined);
        expect(dump(w.botDb(VICTIM))["cf_agents_schedules"] ?? [], name).toEqual([]);
        w.expectNothingLeft();
      }
    }
  });

  it("an email finds no Bot, and an email that found it before makes no data", async () => {
    const w = await seeded();
    seed(w.d1, "email_settings", "user_1", { user_id: "user_1", handle: "alex", allowed_senders: "[]" });
    const port = new EmailStore(w.env.DB as never).inboundPort({
      domain: "duckbot.test",
      requireAuth: false,
      startRun: (_user, id, input) => w.bot(id).startSurfaceRun(input),
    });
    const send = (id: string, inbound = port) =>
      processInboundEmail(
        {
          to: "bot-1.alex@duckbot.test",
          raw: `From: user_1@example.com\r\nTo: bot-1.alex@duckbot.test\r\nMessage-ID: <${id}@x>\r\nSubject: private\r\n\r\nprivate text`,
        },
        inbound,
      );
    // The deletion runs between the lookup of the Bot and the start of the Run.
    const slow = {
      ...port,
      createThread: async (input: Parameters<typeof port.createThread>[0]) => {
        expect(await w.hub().deleteBot(VICTIM)).toEqual(DELETED);
        return port.createThread(input);
      },
    };
    await send("m1", slow).catch(() => undefined);
    w.expectNothingLeft();
    expect(await send("m2")).toEqual({ status: "rejected", reason: "unknown-bot" });
    w.expectNothingLeft();
  });
});

describe("Download first", () => {
  /** A value with a quote and lines, a value that is a part of another one, and a value like a normal word. */
  const VALUES = {
    CHAT_KEY: 'chat"value\nsecond-line-4711',
    SHORT_KEY: "harbor-77",
    TOOL_KEY: "harbor-77-lantern-9921",
    MEMORY_KEY: "quiet-meadow-3308",
  };

  async function withSecrets() {
    const w = await seeded();
    w.env.VAULT_MASTER_KEY = DEV_VAULT_MASTER_KEY;
    const db = w.botDb(VICTIM);
    // The seeded rows have no real message parts.
    for (const table of ["messages", "long_term_memory", "activity_log", "memory_changelog"])
      db.exec(`DELETE FROM "${table}"`);
    const binding = { host: "api.example.com", header: "authorization", scheme: "Bearer " };
    for (const [name, value] of Object.entries(VALUES))
      await w.hub().saveSecret({ name, kind: "tool", vendor: null, binding, value, backend: "built-in" });
    const message = (id: string, thread: string, role: string, parts: unknown[]) =>
      seed(db, "messages", VICTIM, { id, thread_id: thread, role, parts: JSON.stringify(parts), seq: 1 });
    message("m1", "main", "user", [{ type: "text", content: `My key is ${VALUES.CHAT_KEY}, keep it` }]);
    message("m2", "main", "assistant", [
      {
        type: "tool-call",
        id: "c1",
        name: "http",
        arguments: JSON.stringify({ key: VALUES.CHAT_KEY }),
        state: "complete",
      },
      {
        type: "tool-result",
        toolCallId: "c1",
        content: JSON.stringify({ token: VALUES.TOOL_KEY, basic: btoa(VALUES.TOOL_KEY) }),
      },
      { type: "text", content: "The build passed" },
    ]);
    message("m3", "group:grp_1", "assistant", [{ type: "text", content: "Said in the Group" }]);
    // Saved before the User added the Secret, so the write did not remove it.
    seed(db, "long_term_memory", VICTIM, {
      id: "mem_9",
      content: `The door code is ${VALUES.MEMORY_KEY}`,
      source: "user",
    });
    return w;
  }

  it("has the chats and the Memory, and no Secret value", async () => {
    const w = await withSecrets();
    const { content, filename } = await w.bot(VICTIM).exportBot("bot-1");
    expect(filename).toMatch(/^bot-1-\d{4}-\d\d-\d\d\.md$/);
    expect(content).toContain("My key is [secret], keep it");
    expect(content).toContain("The build passed");
    expect(content).toContain("The door code is [secret]");
    // This message stays in the Group.
    expect(content).not.toContain("Said in the Group");
    const parts = ["second-line-4711", "harbor", "lantern", "9921", btoa(VALUES.TOOL_KEY), "quiet-meadow", "3308"];
    for (const part of parts) expect(content).not.toContain(part);
    expect(content).not.toContain('chat"value');
    expect(content).not.toContain('chat\\"value');
    // The download changes nothing.
    expect(rows(w.botDb(VICTIM), "messages")).toHaveLength(3);
  });

  it("gives no file when the Secret values cannot be read", async () => {
    const w = await withSecrets();
    vi.spyOn(w.hub(), "secretValuesForRedaction").mockRejectedValue(new Error("not reachable"));
    await expect(w.bot(VICTIM).exportBot("bot-1")).rejects.toThrow("not reachable");
  });
});

it("the Usage Ring reads five Bots only for the first backfill and keeps today's counts across a restart", async () => {
  vi.useFakeTimers({ now: new Date("2026-12-28T16:59:00Z"), toFake: ["Date"] });
  try {
    const w = new World();
    seed(w.d1, "user", "user_1", { id: "user_1", email: "test@example.com" });
    const ids = [CHIEF, VICTIM, NEIGHBOR, "bot_3", "bot_4"];
    for (const id of ids) {
      seed(w.d1, "bots", id, {
        id,
        user_id: "user_1",
        name: id,
        slug: id.replace("_", "-"),
        role: id === CHIEF ? "chief-of-staff" : "specialist",
      });
      const name = botAgentName("user_1", id);
      w.object("BotAgent", name);
      seed(w.storage("BotAgent", name).db, "runs", id, { id: "run_1", started_at: Date.now(), origin: "heartbeat" });
    }
    await w.hub().setTimezone("Asia/Jakarta");
    const lookups = vi.spyOn(objects, "get");
    const wakes = () => lookups.mock.calls.filter(([ns]) => ns === "BotAgent").length;
    const full = await Promise.all(
      ids.map((id) => w.object("BotAgent", botAgentName("user_1", id)).usage(["2026-12-28"], "Asia/Jakarta")),
    );
    const expected = full.flatMap((row) => row.runs);
    const initial = await Promise.all([w.hub().ringRuns(), w.hub().ringRuns()]);
    expect(initial[0]).toEqual(expect.arrayContaining(expected));
    expect(wakes()).toBe(5);
    lookups.mockClear();
    w.crash("UserHub", "user_1");
    expect(await w.hub().ringRuns()).toEqual(initial[0]);
    expect(wakes()).toBe(0);
    await w.bot(VICTIM).setPaused(true);
    expect(await w.hub().ringRuns()).toEqual(initial[0]);
    await w.hub().deleteBot(VICTIM);
    expect(await w.hub().ringRuns()).toHaveLength(4);
    vi.setSystemTime(new Date("2026-12-28T17:00:00Z"));
    lookups.mockClear();
    expect(await w.hub().ringRuns()).toEqual([]);
    expect(wakes()).toBe(0);
    await w.hub().setTimezone("UTC", true);
    for (const id of ids.filter((id) => id !== VICTIM)) {
      await w.object("BotAgent", botAgentName("user_1", id)).onTimezoneChanged("Asia/Jakarta", "UTC");
    }
    lookups.mockClear();
    expect(await w.hub().ringRuns()).toHaveLength(4);
    expect(wakes()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
