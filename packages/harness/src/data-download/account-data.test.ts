import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { botAgentName, withChatFiles, type DataDownload } from "@duckbot/domain";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { HarnessEnv } from "../env";
import { DEV_VAULT_MASTER_KEY, importMasterKey, sealSecret, secretAad } from "../permissions/vault-crypto";
import { fakeDoStorage, tableNames } from "../testing/do-sqlite";
import { FakeR2 } from "../testing/fake-r2";
import { createFakeServices } from "../testing/fake-services";
import { escapeHtml } from "../team/report";
import { unzip } from "../testing/unzip";

/**
 * `Download your data` on the real `UserHub`, `BotAgent`, `GroupDO`, and `ChannelDO`, with the real migrations. Each
 * column of each table has its own text, so the test sees which columns come into the file.
 */

const objects = vi.hoisted(() => ({ get: (_kind: unknown, _name: string): unknown => undefined }));
vi.mock("../rpc", () => ({
  agentStub: async (kind: unknown, name: string) => objects.get(kind, name),
}));
vi.mock("agents", () => ({
  Agent: class {
    alarms = new Map<string, { callback: string; payload: unknown }>();
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
    broadcast() {}
    getConnections() {
      return [];
    }
    keepAliveWhile<T>(work: () => Promise<T>) {
      return work();
    }
    async schedule(_when: unknown, callback: string, payload: unknown) {
      const id = crypto.randomUUID();
      this.alarms.set(id, { callback, payload });
      return { id };
    }
    async listSchedules() {
      return [];
    }
    async getSchedules() {
      return [];
    }
    async cancelSchedule(id: string) {
      return this.alarms.delete(id);
    }
  },
}));
const { BotAgent } = await import("../bot/bot-agent");
const { UserHub } = await import("../hub/user-hub");
const { GroupDO } = await import("../groups/group-do");
const { ChannelDO } = await import("../channels/channel-do");
const CLASSES = { BotAgent, UserHub, GroupDO, ChannelDO };
type Kind = keyof typeof CLASSES;

/**
 * Each column whose text can be in the file. A new name here is a decision: it must never have a Secret value, a
 * token, a key, or an address of a device (ADR 0008).
 */
const PERMITTED = [
  "bot.activity_log: day detail kind summary",
  "bot.long_term_memory: content id source",
  "bot.memory_changelog: after before layer op reason source",
  "bot.messages: id role thread_id",
  "bot.profile_entries: key value",
  "bot.reactions: author emoji message_id",
  "bot.routines: catch_up coding_agent execution id prompt schedule status timezone title",
  "bot.tasks: depends_on detail id labels link notes status title",
  "bot.triggers: app event id prompt status title",
  "channel.channel_posts: author_kind bot_id id markdown thread_id",
  "channel.channel_reactions: author emoji message_id",
  "channel.channel_threads: id labels opening_post_id",
  "d1.bots: description name role slug status",
  "d1.channels: description name slug",
  "d1.groups: name",
  "d1.reports: title",
  "group.group_messages: author_kind bot_id id text",
  "group.group_reactions: author emoji message_id",
  "hub.shared_profile: key value",
];

const VAULT = "vault-canary-0001";
const INFISICAL = "infisical-canary-0002";
const TOKENS = {
  access_token: "mcp-access-canary-0003",
  refresh_token: "mcp-refresh-canary-0004",
  id_token: "mcp-id-canary-0005",
};
const CLIENT_SECRET = "mcp-client-canary-0006";
const SHAPED = `sk-${"a1".repeat(12)}`;
const SECRETS = [VAULT, INFISICAL, ...Object.values(TOKENS), CLIENT_SECRET, SHAPED, 'quo"ted-canary-0007'];
const LEAK = `Values: ${SECRETS.join(" and ")}.`;

type Row = Record<string, unknown>;
const skip = (table: string) =>
  table.startsWith("__") || /migrations|^cf_|^messages_fts_/.test(table);

/** One row where each text is the name of its column. `values`: the columns that the code needs to find the row. */
function seed(db: DatabaseSync, store: string, table: string, values: Row = {}) {
  const columns = db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string; type: string }>;
  const row = columns.map(({ name, type }) => {
    if (name in values) return values[name];
    // A JSON string, so that the code can read each JSON column.
    return /int/i.test(type) ? 1 : JSON.stringify(`<${store}.${table}.${name}>`);
  });
  db.prepare(
    `INSERT INTO "${table}" (${columns.map((c) => `"${c.name}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
  ).run(...(row as string[]));
}

const fake = createFakeServices();

class World {
  readonly d1 = new DatabaseSync(":memory:");
  readonly r2 = new FakeR2();
  private readonly storages = new Map<string, ReturnType<typeof fakeDoStorage>>();
  private readonly instances = new Map<string, unknown>();
  private readonly env = {
    BotAgent: "BotAgent",
    UserHub: "UserHub",
    GroupDO: "GroupDO",
    ChannelDO: "ChannelDO",
    ENVIRONMENT: "test",
    VAULT_MASTER_KEY: DEV_VAULT_MASTER_KEY,
    R2: this.r2,
    DB: {
      prepare: (query: string) => {
        const statement = (values: unknown[]) => ({
          bind: (...next: unknown[]) => statement(next),
          all: async () => ({ results: this.d1.prepare(query).all(...(values as string[])) }),
          first: async () => this.d1.prepare(query).all(...(values as string[]))[0] ?? null,
          run: async () => ({ results: this.d1.prepare(query).all(...(values as string[])) }),
        });
        return statement([]);
      },
    },
  } as unknown as HarnessEnv;

  constructor() {
    const folder = join(import.meta.dirname, "../../../db/migrations/d1");
    for (const file of readdirSync(folder).sort())
      if (file.endsWith(".sql")) this.d1.exec(readFileSync(join(folder, file), "utf8"));
    this.d1.exec("PRAGMA foreign_keys = OFF");
    objects.get = (kind, name) => this.object(kind as Kind, name);
  }

  storage(kind: Kind, name: string) {
    const key = `${kind} ${name}`;
    if (!this.storages.has(key)) this.storages.set(key, fakeDoStorage());
    return this.storages.get(key)!;
  }
  object<K extends Kind>(kind: K, name: string): InstanceType<(typeof CLASSES)[K]> {
    const key = `${kind} ${name}`;
    if (!this.instances.has(key)) {
      const ctx = { storage: this.storage(kind, name), waitUntil: () => undefined };
      const instance = new (CLASSES[kind] as unknown as new (ctx: unknown, env: unknown) => { onStart(): void })(
        ctx,
        this.env,
      );
      Object.assign(instance, { name });
      this.instances.set(key, instance);
      instance.onStart();
    }
    return this.instances.get(key) as InstanceType<(typeof CLASSES)[K]>;
  }
  /** The migrated database of one object. */
  db(kind: Kind, name: string) {
    this.object(kind, name);
    return this.storage(kind, name).db;
  }
  hub(user = "user_1") {
    return this.object("UserHub", user);
  }

  /** A row in each table of each store of one User. */
  async seedAll(user: string, bot: string) {
    for (const table of tableNames(this.d1)) {
      if (skip(table)) continue;
      const ids: Record<string, Row> = {
        user: { id: user },
        bots: { id: bot, user_id: user, deleting_at: null },
        groups: { id: `grp_${user}`, user_id: user, archived_at: null },
        channels: { id: `chn_${user}`, user_id: user },
        group_members: { group_id: `grp_${user}`, bot_id: bot },
        channel_members: { channel_id: `chn_${user}`, bot_id: bot },
        reports: { user_id: user, bot_id: bot, revoked_at: null, r2_key: `reports/${user}.html` },
      };
      seed(this.d1, "d1", table, ids[table] ?? { user_id: user });
    }
    for (const [store, kind, name] of [
      ["hub", "UserHub", user],
      ["bot", "BotAgent", botAgentName(user, bot)],
      ["group", "GroupDO", `${user}:grp_${user}`],
      ["channel", "ChannelDO", `${user}:chn_${user}`],
    ] as const) {
      const db = this.db(kind, name);
      for (const table of tableNames(db)) if (!skip(table)) seed(db, store, table);
    }

    // Keep the column markers for the Secret metadata. Seal the value with the seeded identity.
    const hub = this.db("UserHub", user);
    const { id, name } = hub.prepare("SELECT id, name FROM secrets").get() as { id: string; name: string };
    const master = await importMasterKey(DEV_VAULT_MASTER_KEY);
    const sealed = await sealSecret(master, VAULT, secretAad(user, id, name));
    hub
      .prepare("UPDATE secrets SET ciphertext = ?, iv = ?, wrapped_key = ?, wrap_iv = ? WHERE id = ?")
      .run(sealed.ciphertext, sealed.iv, sealed.wrappedKey, sealed.wrapIv, id);
    return sealed;
  }

  async download(user = "user_1"): Promise<{ zip: Record<string, string>; view: DataDownload }> {
    const hub = this.hub(user);
    await hub.startDataDownload();
    const { alarms } = hub as unknown as { alarms: Map<string, { callback: string; payload: { id: string } }> };
    for (let i = 0; (await hub.getDataDownload()).status === "preparing"; i += 1) {
      const [next] = [...alarms].filter(([, a]) => a.callback === "continueDataDownload");
      if (i > 100 || !next) throw new Error("The work does not end");
      alarms.delete(next[0]);
      await hub.continueDataDownload(next[1].payload);
    }
    const view = await hub.getDataDownload();
    if (view.status !== "ready") throw new Error(`The download is ${view.status}`);
    const file = await hub.dataDownloadFile(view.id);
    return { view, zip: unzip(this.r2.objects.get(file!.key)!.bytes) };
  }
}

const logged: string[] = [];
beforeEach(() => {
  Object.assign(fake, createFakeServices());
  vi.stubGlobal("fetch", (input: RequestInfo, init?: RequestInit) => fake.fetch(input, init));
  logged.length = 0;
  for (const method of ["log", "info", "warn", "error"] as const)
    vi.spyOn(console, method).mockImplementation((...args) => void logged.push(JSON.stringify(args)));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("has only the permitted columns of all tables in all stores", async () => {
  const w = new World();
  const sealed = await w.seedAll("user_1", "bot_1");
  // The tests below use fake Infisical services for external Secrets.
  w.db("UserHub", "user_1").exec("DELETE FROM external_secrets; DELETE FROM data_downloads");
  await w.r2.put("reports/user_1.html", "<p>report</p>");
  const { zip } = await w.download();
  const everything = Object.entries(zip).flat().join("\n");
  for (const value of [VAULT, ...Object.values(sealed)]) expect(everything).not.toContain(value);
  // A path has other characters than a value.
  const found = new Set([...everything.matchAll(/[<_](\w+\.\w+\.\w+)[>_]/g)].map((m) => m[1]!.replace(/^_+|_+$/g, "")));
  const permitted = PERMITTED.flatMap((line) => {
    const [table, columns] = line.split(": ") as [string, string];
    return columns.split(" ").map((column) => `${table}.${column}`);
  });
  expect([...found].sort()).toEqual(permitted.sort());
});

/** A User with content in each place, and each Secret value in each text. */
async function leaky(): Promise<World> {
  const w = new World();
  const hub = w.hub();
  const insert = (kind: Kind, name: string, table: string, values: Row) => seed(w.db(kind, name), "x", table, values);
  const binding = { host: "api.example.com", header: "authorization", scheme: "Bearer " };
  const secret = { kind: "tool", vendor: null, binding } as const;
  await hub.saveSecret({ ...secret, name: "ONE", value: VAULT, backend: "built-in" });
  await hub.saveSecret({ ...secret, name: "QUOTED", value: 'quo"ted-canary-0007', backend: "built-in" });
  await hub.connectInfisical({
    siteUrl: "https://infisical.example",
    clientId: "fake-client-id",
    clientSecret: "fake-client-secret-123",
    projectId: "project-a",
  });
  await hub.saveSecret({ ...secret, name: "TWO", value: INFISICAL, backend: "infisical" });
  const sealed = await (hub as unknown as { seal(value: unknown, id: string, purpose: string): Promise<unknown> }).seal(
    { tokens: TOKENS, client: { client_secret: CLIENT_SECRET } },
    "mcp_1",
    "mcp-oauth",
  );
  insert("UserHub", "user_1", "mcp_servers", { id: "mcp_1", oauth: JSON.stringify(sealed), tools: "[]" });
  insert("UserHub", "user_1", "shared_profile", { key: LEAK, value: LEAK });

  const bots = { user_id: "user_1", deleting_at: null, copy_of: null, name: LEAK };
  seed(w.d1, "x", "bots", { ...bots, id: "bot_1", slug: "chief", role: "chief-of-staff", created_at: 1 });
  seed(w.d1, "x", "bots", { ...bots, id: "bot_2", slug: "writer", role: "specialist", created_at: 2 });
  seed(w.d1, "x", "groups", { id: "grp_1", user_id: "user_1", name: "Launch" });
  seed(w.d1, "x", "channels", { id: "chn_1", user_id: "user_1", slug: "news", description: LEAK });
  seed(w.d1, "x", "group_members", { group_id: "grp_1", bot_id: "bot_2" });
  seed(w.d1, "x", "reports", {
    user_id: "user_1",
    bot_id: "bot_2",
    revoked_at: null,
    title: LEAK,
    r2_key: "reports/1",
  });
  await w.r2.put("reports/1", `<p>${escapeHtml(LEAK)}</p><a href="https://duck.example/api/r/live-report-link">`, {
    httpMetadata: { contentType: "text/html" },
  });

  const file = { id: "att_1", name: `${LEAK}.txt`, mime: "text/plain", size: 5 };
  const parts = [
    { type: "text", content: withChatFiles(LEAK, [file as never]), quote: { text: LEAK } },
    { type: "thinking", content: "private thinking" },
    { type: "tool-call", id: "c1", name: "read_page", arguments: JSON.stringify({ key: LEAK }), signature: "private" },
    {
      type: "tool-result",
      toolCallId: "c1",
      content: JSON.stringify({ [LEAK]: LEAK, url: "https://duck.example/api/r/live-report-link" }),
      state: "output-available",
    },
    { type: "ui-resource", url: "https://duck.example/r/private-token" },
  ];
  for (const id of ["bot_1", "bot_2"]) {
    const name = botAgentName("user_1", id);
    for (const [i, thread] of ["main", "main", "group:grp_1", "channel:chn_1:t1", "delegation:d1"].entries())
      insert("BotAgent", name, "messages", { id: `m${i}`, thread_id: thread, parts: JSON.stringify(parts) });
    insert("BotAgent", name, "long_term_memory", { content: LEAK });
    insert("BotAgent", name, "activity_log", { detail: LEAK });
    insert("BotAgent", name, "tasks", { id: "t1", notes: LEAK, labels: JSON.stringify([LEAK]), depends_on: "[]" });
    insert("BotAgent", name, "tasks", { id: "t2", labels: "[]", depends_on: "[]" });
    insert("BotAgent", name, "routines", { prompt: LEAK });
    for (const table of ["work_steps", "coding_run_output", "approvals"]) insert("BotAgent", name, table, {});
  }
  await w.r2.put("attachments/user_1/bot_2/att_1", LEAK, {
    httpMetadata: { contentType: "text/plain;charset=utf-8" },
    customMetadata: { name: encodeURIComponent(file.name) },
  });
  insert("GroupDO", "user_1:grp_1", "group_messages", {
    text: withChatFiles(LEAK, [file as never]),
    quote: JSON.stringify({ text: LEAK }),
    pictures: "[]",
  });
  insert("ChannelDO", "user_1:chn_1", "channel_posts", {
    markdown: LEAK,
    attachments: "[]",
    quote: null,
    pictures: null,
  });
  await w.r2.put("attachments/user_1/grp_1/att_2", "of the Group");
  await w.r2.put("attachments/user_1/grp_1/att_3", `"${LEAK.replaceAll('"', '""')}"`, {
    httpMetadata: { contentType: "text/csv" },
  });
  return w;
}

it("has no Secret value, also when a text has one", async () => {
  const w = await leaky();
  const { zip } = await w.download();
  const everything = Object.entries(zip).flat().join("\n");
  for (const value of SECRETS) {
    const inPath = value.replace('"', "_");
    const inCsv = value.replace('"', '""');
    for (const form of [
      value,
      inPath,
      inCsv,
      escapeHtml(value),
      encodeURIComponent(value),
      JSON.stringify(value).slice(1, -1),
      btoa(value),
    ])
      expect(everything).not.toContain(form);
  }
  expect(everything).toContain("/api/r/[secret]");
  expect(everything).not.toMatch(/canary|private|live-report|<x\.(work_steps|approvals|coding_run_output)/);
  for (const place of [
    "memory/profile.json",
    "bots/writer/bot.json",
    "bots/writer/messages.json",
    "bots/writer/memory/long-term.json",
    "bots/writer/tasks.json",
    "bots/writer/routines.json",
    "groups/Launch-grp_1/messages.json",
    "channels/news/messages.json",
  ])
    expect(zip[place], place).toContain("[secret]");
  const files = Object.keys(zip).filter((path) => /att_1|reports/.test(path));
  expect(files).toHaveLength(2);
  for (const path of files) {
    expect(path).toContain("[secret]");
    expect(zip[path]).toContain("[secret]");
  }
  // The result of the tool is there, without the values.
  expect(zip["bots/writer/messages.json"]).toContain('"type":"tool-result"');
  expect(logged.join()).not.toMatch(/canary/);
});

it("has the same number of records as the account", async () => {
  const w = await leaky();
  const { zip } = await w.download();
  const records = (path: string) => (JSON.parse(zip[path]!) as unknown[]).length;
  const count = (kind: Kind, name: string, table: string, where = "1") =>
    w.db(kind, name).prepare(`SELECT count(*) AS n FROM "${table}" WHERE ${where}`).get()!["n"];
  for (const [id, slug] of [
    ["bot_1", "chief"],
    ["bot_2", "writer"],
  ] as const) {
    const name = botAgentName("user_1", id);
    expect(records(`bots/${slug}/messages.json`)).toBe(count("BotAgent", name, "messages", "thread_id = 'main'"));
    for (const [file, table] of [
      ["tasks", "tasks"],
      ["routines", "routines"],
      ["memory/long-term", "long_term_memory"],
      ["memory/activity", "activity_log"],
    ] as const)
      expect(records(`bots/${slug}/${file}.json`)).toBe(count("BotAgent", name, table));
  }
  expect(records("bots/chief/messages.json")).toBe(2);
  expect(records("bots/chief/tasks.json")).toBe(2);
  expect(records("groups/Launch-grp_1/messages.json")).toBe(1);
  expect(records("channels/news/messages.json")).toBe(1);
  expect(zip["groups/Launch-grp_1/files/att_2.bin"]).toBe("of the Group");
  const { files } = JSON.parse(zip["contents.json"]!) as { files: Array<{ path: string; records?: number }> };
  for (const f of files) if (f.records !== undefined) expect(records(f.path), f.path).toBe(f.records);
});

it.each(["built-in", "Infisical"])("makes no file when the %s Vault cannot read a Secret", async (backend) => {
  const w = await leaky();
  if (backend === "built-in")
    w.db("UserHub", "user_1").exec("UPDATE secrets SET ciphertext = 'invalid' WHERE name = 'ONE'");
  else fake.state.infisicalMode = "down";
  await expect(w.download()).rejects.toThrow("failed");
  expect([...w.r2.objects.keys()].filter((k) => k.startsWith("exports/"))).toEqual([]);
  const { doneWhileAway } = await w.hub().listDesk();
  expect(doneWhileAway).toMatchObject([
    { type: "data-download", title: "Could not prepare your file", botId: "bot_1", meta: { result: "failed" } },
  ]);
});

it("has nothing of a different User, and gives them no file", async () => {
  const w = await leaky();
  await w.seedAll("user_2", "bot_9");
  const { zip, view } = await w.download();
  expect(Object.keys(zip).filter((path) => /^bots\/[^/]+\/bot\.json$/.test(path))).toEqual([
    "bots/chief/bot.json",
    "bots/writer/bot.json",
  ]);
  expect(Object.values(zip).join()).not.toMatch(/user_2|bot_9|<d1\.|<bot\./);
  if (view.status !== "ready") throw new Error("Not ready");
  expect(await w.hub("user_2").dataDownloadFile(view.id)).toBeNull();
  const desk = await w.hub().listDesk();
  expect(desk.doneWhileAway).toMatchObject([
    { type: "data-download", refId: view.id, title: "Your file is ready", body: "You can download it for 7 days." },
  ]);
  await w.hub().deleteDataDownloads();
  expect([...w.r2.objects.keys()].filter((k) => k.startsWith("exports/"))).toEqual([]);
  expect(await w.hub().getDataDownload()).toEqual({ status: "none" });
  expect((await w.hub().listDesk()).doneWhileAway).toEqual([]);
});
