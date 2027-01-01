import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import * as schema from "@duckbot/db/bot-agent";
import { botAgentName, type ChannelView, type GroupView, type MemberBot } from "@duckbot/domain";
import { drizzle } from "drizzle-orm/durable-sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { HarnessEnv } from "../env";
import type { StartSurfaceRunInput, SurfaceRunEvent } from "../team/surface";
import { fakeDoStorage, tableNames } from "../testing/do-sqlite";
import { echoModel } from "../turn/echo-model";
import { STOP_LIMIT_MS } from "./surface-work";
import type { TurnModel } from "../turn/run-turn";

/** Archive and Delete of a Group or Channel on the real `GroupDO`, `ChannelDO`, `BotAgent`, and D1 migrations (#189). */

const objects = vi.hoisted(() => ({ get: (_namespace: unknown, _name: string): unknown => undefined }));

vi.mock("../rpc", () => ({
  agentStub: async (namespace: unknown, name: string) => objects.get(namespace, name),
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
    async listSchedules() {
      return [];
    }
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
type Instance<K extends Kind> = InstanceType<(typeof CLASSES)[K]>;

const D1_MIGRATIONS = join(import.meta.dirname, "../../../db/migrations/d1");
const BOTS = ["bot_a", "bot_b", "bot_c"] as const;
type BotId = (typeof BOTS)[number];
const slugOf = (id: BotId) => id.replace("_", "-");
const MEMBERS: MemberBot[] = BOTS.map((id) => ({
  id,
  slug: slugOf(id),
  name: `Bot ${id.at(-1)!.toUpperCase()}`,
  character: "research-bot",
  description: "",
}));

/** Only Bot A is a member: the other Bots get their work from a Handoff. */
const GROUP: GroupView = {
  id: "grp_1",
  name: "Launch",
  members: [MEMBERS[0]!],
  leadBotId: "bot_a",
  responderMode: "lead",
  roundLimit: 6,
  archived: false,
  createdAt: "2026-12-28T00:00:00.000Z",
};
const CHANNEL: ChannelView = {
  id: "chn_1",
  slug: "launch",
  name: "launch",
  description: "",
  members: [{ ...MEMBERS[0]!, subscriptions: ["new-thread"] }],
  archived: false,
  createdAt: "2026-12-28T00:00:00.000Z",
};

class World {
  readonly d1 = new DatabaseSync(":memory:");
  readonly deskStates: Array<[string, string]> = [];
  readonly cancelledRuns: string[] = [];
  private readonly storages = new Map<string, ReturnType<typeof fakeDoStorage>>();
  private readonly instances = new Map<string, unknown>();
  private readonly env: HarnessEnv;

  constructor() {
    for (const file of readdirSync(D1_MIGRATIONS).sort())
      if (file.endsWith(".sql")) this.d1.exec(readFileSync(join(D1_MIGRATIONS, file), "utf8"));
    this.d1.exec(`
      INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
        VALUES ('user_1', 'A', 'a@example.com', 1, 1, 1);
    `);
    for (const { id, slug, name } of MEMBERS)
      this.d1.exec(`INSERT INTO bots (id, user_id, slug, name, role, description, status, character, created_at)
        VALUES ('${id}', 'user_1', '${slug}', '${name}', 'specialist', '', 'active', 'research-bot', 1)`);
    this.d1.exec(`
      INSERT INTO groups (id, user_id, name, lead_bot_id, responder_mode, round_limit, created_at)
        VALUES ('grp_1', 'user_1', 'Launch', 'bot_a', 'lead', 6, 1);
      INSERT INTO channels (id, user_id, slug, name, created_at) VALUES ('chn_1', 'user_1', 'launch', 'launch', 1);
    `);
    const statement = (query: string, values: unknown[] = []) => {
      const all = () => this.d1.prepare(query).all(...(values as string[]));
      return {
        bind: (...next: unknown[]) => statement(query, next),
        all: async () => ({ results: all() }),
        first: async () => all()[0] ?? null,
        run: async () => ({ results: all() }),
      };
    };
    this.env = {
      BotAgent: "BotAgent",
      UserHub: "UserHub",
      GroupDO: "GroupDO",
      ChannelDO: "ChannelDO",
      DesktopRelay: {
        idFromName: (name: string) => name,
        get: () => ({
          cancelRun: async (runId: string) => {
            this.cancelledRuns.push(runId);
            return { ok: true, payload: {} };
          },
        }),
      },
      DB: {
        prepare: (query: string) => statement(query),
        batch: (list: Array<{ run(): Promise<unknown> }>) => Promise.all(list.map((s) => s.run())),
      },
      ENVIRONMENT: "test",
      ECHO_MODEL: "on",
    } as unknown as HarnessEnv;
    const hub = new Proxy(
      {
        getTimezone: async () => "UTC",
        appsConfigured: async () => false,
        secretValuesForRedaction: async () => [],
        redactVaultValues: async (text: string) => text,
        customMcpToolsForTurn: async () => [],
        setDeskItemState: async (_type: string, id: string, state: string) => void this.deskStates.push([id, state]),
      },
      { get: (target, key) => (key === "then" ? undefined : (Reflect.get(target, key) ?? (async () => undefined))) },
    );
    objects.get = (kind, name) => (kind === "UserHub" ? hub : this.object(kind as Kind, name));
  }

  storage(kind: Kind, name: string) {
    const key = `${kind} ${name}`;
    if (!this.storages.has(key)) this.storages.set(key, fakeDoStorage());
    return this.storages.get(key)!;
  }

  object<K extends Kind>(kind: K, name: string): Instance<K> {
    const key = `${kind} ${name}`;
    let instance = this.instances.get(key) as Instance<K> | undefined;
    if (!instance) {
      const ctx = { storage: this.storage(kind, name) };
      instance = new (CLASSES[kind] as unknown as new (ctx: unknown, env: unknown) => Instance<K>)(ctx, this.env);
      Object.assign(instance, { name });
      this.instances.set(key, instance);
      instance.onStart();
    }
    return instance;
  }

  /** The Durable Object loses its memory. The next call starts it again. */
  restart(kind: Kind, name: string) {
    this.instances.delete(`${kind} ${name}`);
  }

  bot(id: BotId) {
    return this.object("BotAgent", botAgentName("user_1", id));
  }
  botDb(id: BotId) {
    const storage = this.storage("BotAgent", botAgentName("user_1", id));
    return drizzle(storage as unknown as DurableObjectStorage, { schema });
  }
  /** The status of each turn of this Bot, without the traces of Handoffs. */
  turns(id: BotId) {
    const turns = this.botDb(id).select().from(schema.turns).all();
    return turns.filter((t) => !t.runId.startsWith("dlg_")).map((t) => t.status);
  }
  async pending(id: BotId) {
    return this.bot(id).listApprovals("pending");
  }
}

const SURFACES = {
  Group: {
    name: "user_1:grp_1",
    kind: "GroupDO",
    table: "groups",
    open: (w: World) => w.object("GroupDO", "user_1:grp_1").configure(GROUP, "Alex", false),
    say: (w: World, text: string) => w.object("GroupDO", "user_1:grp_1").postMessage(text),
    archive: (w: World) => w.object("GroupDO", "user_1:grp_1").configure({ ...GROUP, archived: true }, "Alex", false),
    stop: (w: World) => w.object("GroupDO", "user_1:grp_1").stopWork(),
    destroy: (w: World) => w.object("GroupDO", "user_1:grp_1").destroyGroup(),
    event: (w: World, event: SurfaceRunEvent) => w.object("GroupDO", "user_1:grp_1").surfaceEvent(event),
  },
  Channel: {
    name: "user_1:chn_1",
    kind: "ChannelDO",
    table: "channels",
    open: (w: World) => w.object("ChannelDO", "user_1:chn_1").configure(CHANNEL, false),
    say: (w: World, markdown: string) => w.object("ChannelDO", "user_1:chn_1").postThread({ markdown }),
    archive: (w: World) => w.object("ChannelDO", "user_1:chn_1").configure({ ...CHANNEL, archived: true }, false),
    stop: (w: World) => w.object("ChannelDO", "user_1:chn_1").stopWork(),
    destroy: (w: World) => w.object("ChannelDO", "user_1:chn_1").destroyChannel(),
    event: (w: World, event: SurfaceRunEvent) => w.object("ChannelDO", "user_1:chn_1").surfaceEvent(event),
  },
} as const;
type SurfaceName = keyof typeof SURFACES;
const NAMES = ["Group", "Channel"] as const satisfies readonly SurfaceName[];

const handoff = (bot: BotId, task: string) => `/tool delegate_task ${JSON.stringify({ bot: slugOf(bot), task })}`;
const SEND = "/send bob@example.com hi";

async function setup(name: SurfaceName) {
  const w = new World();
  for (const id of BOTS) await w.bot(id).updatePolicy({ preset: "ask-for-changes" });
  await SURFACES[name].open(w);
  return { w, s: SURFACES[name] };
}

beforeEach(() => {
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe.each(NAMES)("the work of a %s (#189)", (name) => {
  it.each(["archive", "stop"] as const)("%s closes the Approval of a Run that a Bot handed on", async (action) => {
    const { w, s } = await setup(name);
    await s.say(w, handoff("bot_b", SEND));
    // Bot A handed the work on, and its own Run ended.
    await vi.waitFor(async () => expect(await w.pending("bot_b")).toHaveLength(1));
    await vi.waitFor(() => expect(w.turns("bot_a")).toEqual(["done"]));
    const [approval] = await w.pending("bot_b");
    await s[action](w);
    await vi.waitFor(() => expect(w.turns("bot_b")).toEqual(["stopped"]));
    expect(await w.pending("bot_b")).toEqual([]);
    await vi.waitFor(() => expect(w.deskStates).toContainEqual([approval!.id, "resolved"]));
    expect(await w.bot("bot_a").listDelegations()).toMatchObject([{ status: "paused" }]);
    // A late answer starts nothing.
    await expect(w.bot("bot_b").resolveApproval(approval!.id, true)).rejects.toThrow();
    await settle();
    expect(w.turns("bot_b")).toEqual(["stopped"]);
  });

  it("stops work that passed two Bots whose Runs ended", async () => {
    const { w, s } = await setup(name);
    await s.say(w, handoff("bot_b", handoff("bot_c", SEND)));
    await vi.waitFor(async () => expect(await w.pending("bot_c")).toHaveLength(1));
    await vi.waitFor(() => expect([w.turns("bot_a"), w.turns("bot_b")]).toEqual([["done"], ["done"]]));
    await s.stop(w);
    expect(await w.pending("bot_c")).toEqual([]);
    expect(w.turns("bot_c")).toEqual(["stopped"]);
  });

  it("stops a Coding Agent Run whose turn ended", async () => {
    const { w, s } = await setup(name);
    await s.say(w, "Hello");
    await vi.waitFor(() => expect(w.turns("bot_a")).toEqual(["done"]));
    const db = w.botDb("bot_a");
    const { runId } = db.select().from(schema.turns).get()!;
    const run = { kind: "coding-agent", executor: "desktop", desktopId: "dsk_1", mode: "interactive" } as const;
    const more = { title: "Fix it", status: "running", budgetSeconds: 60, startedAt: 1 } as const;
    db.insert(schema.codingRuns)
      .values([
        { id: "crn_1", ...run, ...more, turnRunId: runId },
        { id: "crn_2", ...run, ...more, turnRunId: "run_chat" },
      ])
      .run();
    await s.stop(w);
    expect(w.cancelledRuns).toEqual(["crn_1"]);
  });

  it("stops the active Run before the data goes away, and a Run in a different place continues", async () => {
    const { w, s } = await setup(name);
    const other: StartSurfaceRunInput = {
      kind: name === "Group" ? "group" : "channel",
      runId: "run_other",
      targetId: "other_1",
      threadId: "other_1",
      prompt: SEND,
      systemPrompt: "",
      meta: {},
    };
    await w.bot("bot_a").startSurfaceRun(other);
    await vi.waitFor(async () => expect(await w.pending("bot_a")).toHaveLength(1));
    await s.say(w, SEND);
    await vi.waitFor(async () => expect(await w.pending("bot_a")).toHaveLength(2));
    await s.stop(w);
    expect(await w.pending("bot_a")).toMatchObject([{ runId: "run_other" }]);
    expect(w.turns("bot_a").sort()).toEqual(["stopped", "waiting"]);
    // The messages are still there, and nothing new starts.
    await expect(s.say(w, "Hello")).rejects.toThrow("[conflict]");
    expect(JSON.stringify(rowsOf(w, s))).toContain(SEND);
  });

  it("stops a Run that starts during the deletion", async () => {
    const { w, s } = await setup(name);
    const bot = w.bot("bot_a");
    const start = bot.startSurfaceRun.bind(bot);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const called = vi.spyOn(bot, "startSurfaceRun").mockImplementation(async (input) => {
      await held;
      return start(input);
    });
    await s.say(w, SEND);
    await vi.waitFor(() => expect(called).toHaveBeenCalled());
    const stopped = s.stop(w).then(() => s.destroy(w));
    await settle();
    release();
    await stopped;
    await vi.waitFor(() => expect(w.turns("bot_a")).toEqual(["stopped"]));
    expect(await w.pending("bot_a")).toEqual([]);
  });

  it("a Bot that does not answer does not block the deletion, and its late Run writes nothing", async () => {
    const { w, s } = await setup(name);
    await s.say(w, SEND);
    await vi.waitFor(async () => expect(await w.pending("bot_a")).toHaveLength(1));
    const { runId } = w.botDb("bot_a").select().from(schema.turns).get()!;
    vi.spyOn(w.bot("bot_a"), "stopSurfaceWork").mockImplementation(() => new Promise(() => {}));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let ended = false;
    const stopped = s.stop(w).then(() => (ended = true));
    await vi.advanceTimersByTimeAsync(STOP_LIMIT_MS - 1_000);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    await stopped;
    vi.useRealTimers();
    await s.destroy(w);
    // The last database step failed, so the row is still there.
    w.d1.exec(`UPDATE ${s.table} SET last_message_text = NULL, unread_count = 0`);
    const late = { runId, botId: "bot_a", botSlug: "bot-a", text: "Late", approvalIds: ["apr_1"], failedSteps: 0 };
    for (const lost of [false, true]) {
      if (lost) w.restart(s.kind, s.name);
      await s.event(w, { ...late, type: "files", states: { file_1: "unreadable" } } as unknown as SurfaceRunEvent);
      await s.event(w, { ...late, type: "waiting" });
      await s.event(w, { ...late, type: "ended", status: "done" });
      await settle();
      expect(Object.values(rowsOf(w, s)).flat()).toEqual([]);
      expect(w.d1.prepare(`SELECT last_message_text AS text, unread_count AS n FROM ${s.table}`).get()).toEqual({
        text: null,
        n: 0,
      });
    }
  });

  it("tries the stop again when a Bot restarts", async () => {
    const { w, s } = await setup(name);
    await s.say(w, handoff("bot_b", SEND));
    await vi.waitFor(async () => expect(await w.pending("bot_b")).toHaveLength(1));
    await vi.waitFor(() => expect(w.turns("bot_a")).toEqual(["done"]));
    const lost = new Error("The Durable Object restarted");
    vi.spyOn(w.bot("bot_a"), "stopSurfaceWork").mockRejectedValueOnce(lost);
    vi.spyOn(w.bot("bot_b"), "stopSurfaceRun").mockRejectedValueOnce(lost);
    await s.stop(w);
    expect(await w.pending("bot_b")).toEqual([]);
  });

  it.each(["archive", "delete"] as const)("%s: an Approval that no stop reached starts no work", async (action) => {
    const { w, s } = await setup(name);
    await s.say(w, handoff("bot_b", handoff("bot_c", SEND)));
    await vi.waitFor(async () => expect(await w.pending("bot_c")).toHaveLength(1));
    // A message during a reply is part of the next transcript, so first the reply of Bot A must end.
    await vi.waitFor(async () => expect((await w.object(s.kind, s.name).getState()).working).toEqual([]));
    await s.say(w, SEND);
    await vi.waitFor(async () => expect(await w.pending("bot_a")).toHaveLength(1));
    await vi.waitFor(() =>
      expect([...w.turns("bot_a"), ...w.turns("bot_c")].sort()).toEqual(["done", "waiting", "waiting"]),
    );
    // Bot A never got the stop, so it also did not pass it on.
    w.d1.exec(action === "delete" ? `DELETE FROM ${s.table}` : `UPDATE ${s.table} SET archived_at = 1`);
    for (const id of ["bot_a", "bot_c"] as const) {
      const [approval] = await w.pending(id);
      await expect(w.bot(id).resolveApproval(approval!.id, true)).rejects.toThrow("[conflict]");
      expect(await w.pending(id)).toEqual([]);
      expect(w.turns(id)).toContain("stopped");
      expect(w.turns(id)).not.toContain("working");
    }
  });

  it("an Approval in an open conversation still continues the work of the other Bot", async () => {
    const { w, s } = await setup(name);
    await s.say(w, handoff("bot_b", SEND));
    await vi.waitFor(async () => expect(await w.pending("bot_b")).toHaveLength(1));
    const [approval] = await w.pending("bot_b");
    await w.bot("bot_b").resolveApproval(approval!.id, true);
    await vi.waitFor(() => expect(w.turns("bot_b")).toEqual(["done", "done"]));
  });

  it("a second deletion after a failed step has no error", async () => {
    const { w, s } = await setup(name);
    await s.say(w, "Hello");
    await vi.waitFor(() => expect(w.turns("bot_a")).toEqual(["done"]));
    for (let i = 0; i < 2; i += 1) {
      await s.stop(w);
      await s.destroy(w);
    }
    expect(Object.values(rowsOf(w, s)).flat()).toEqual([]);
  });
});

/** Every row that the Group or Channel stores itself. */
function rowsOf(w: World, s: { kind: Kind; name: string }) {
  const { db } = w.storage(s.kind, s.name);
  const own = tableNames(db).filter((t) => !/migrations|^__/.test(t));
  return Object.fromEntries(own.map((t) => [t, db.prepare(`SELECT * FROM "${t}"`).all()]));
}
