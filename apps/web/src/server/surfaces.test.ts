import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { chatFileKey } from "@duckbot/domain";

/** The real queries and D1 migrations on `node:sqlite`. The Durable Objects are fakes that record each call. */
const h = vi.hoisted(() => ({
  env: { DB: null as unknown, BotAgent: "bot", GroupDO: "group", ChannelDO: "channel" },
  calls: [] as string[],
  fails: false,
  /** The Durable Object has no data. */
  empty: false,
  files: new Map<string, { size: number; httpMetadata: { contentType: string } }>(),
  /** Called for each list of the stored files, before it. */
  onList: () => {},
}));

vi.mock("./env", () => ({ env: h.env }));
vi.mock("./auth", () => ({ getSession: () => null }));
vi.mock("@duckbot/harness", async () => ({
  ...(await import("../../../../packages/harness/src/surfaces/stored-files")),
  ...(await import("../../../../packages/harness/src/hub/errors")),
  errorFields: () => ({}),
  logEvent: () => {},
}));
vi.mock("@duckbot/harness/rpc", () => ({
  agentStub: async (namespace: string, name: string) =>
    new Proxy(
      {},
      {
        get: (_t, method) =>
          method === "then"
            ? undefined
            : async () => {
                h.calls.push(`${namespace} ${name} ${String(method)}`);
                if (h.fails) throw new Error("Not reachable");
                if (h.empty && method === "getState") throw new Error("[not_found] Group not found");
                return { unanswered: ["Studio Mac"] };
              },
      },
    ),
}));

const D1_MIGRATIONS = join(import.meta.dirname, "../../../../packages/db/migrations/d1");
const d1 = new DatabaseSync(":memory:");
for (const file of readdirSync(D1_MIGRATIONS).sort()) {
  if (file.endsWith(".sql")) d1.exec(readFileSync(join(D1_MIGRATIONS, file), "utf8"));
}
const statement = (query: string, values: unknown[] = []) => {
  const all = () => d1.prepare(query).all(...(values as string[]));
  return {
    bind: (...next: unknown[]) => statement(query, next),
    all: async () => ({ results: all() }),
    run: async () => ({ results: all() }),
    raw: async () => {
      const prepared = d1.prepare(query);
      prepared.setReturnArrays(true);
      return prepared.all(...(values as string[]));
    },
  };
};
const prepare = vi.fn((query: string) => statement(query));
h.env.DB = { prepare };

Object.assign(h.env, {
  R2: {
    head: async (key: string) => h.files.get(key) ?? null,
    list: async ({ prefix }: { prefix: string }) => {
      h.onList();
      return { objects: [...h.files.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })) };
    },
    delete: async (keys: string[]) => keys.forEach((key) => h.files.delete(key)),
  },
});

const surfaces = await import("./surfaces");
const { botBySlug, findBot } = await import("./bots");
const { pauseBot } = await import("./team");
const { requireChatFiles } = await import("./chat-files");

beforeEach(() => {
  h.calls.length = 0;
  h.fails = false;
  h.empty = false;
  h.files.clear();
  h.onList = () => {};
  d1.exec("DELETE FROM user");
  for (const n of [1, 2]) {
    d1.exec(`
      INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
        VALUES ('user_${n}', 'A', 'u${n}@example.com', 1, 1, 1);
      INSERT INTO bots (id, user_id, slug, name, role, description, status, character, created_at)
        VALUES ('bot_${n}', 'user_${n}', 'bot', 'Bot', 'specialist', '', 'active', 'research-bot', 1);
      INSERT INTO groups (id, user_id, name, lead_bot_id, responder_mode, round_limit, created_at)
        VALUES ('grp_${n}', 'user_${n}', 'Team', 'bot_${n}', 'lead', 6, 1);
      INSERT INTO channels (id, user_id, slug, name, created_at)
        VALUES ('chn_${n}', 'user_${n}', 'prices-${n}', 'prices-${n}', 1), ('chn_${n}b', 'user_${n}', 'news', 'news', 2);
    `);
  }
});

it("a User cannot change a Group or a Channel of a different User", async () => {
  const rows = () => ["groups", "channels"].map((table) => d1.prepare(`SELECT * FROM ${table}`).all());
  const before = rows();
  for (const input of [{ name: "Mine" }, { archived: true }, { responderMode: "all", roundLimit: 1 }] as const)
    await expect(surfaces.updateGroup("user_1", "A", "grp_2", input)).rejects.toThrow("Group not found");
  await expect(surfaces.deleteGroup("user_1", "grp_2")).rejects.toThrow("Group not found");
  for (const input of [{ name: "mine" }, { archived: true }, { description: "x" }])
    await expect(surfaces.updateChannel("user_1", "prices-2", input)).rejects.toThrow("Channel not found");
  await expect(surfaces.deleteChannel("user_1", "prices-2")).rejects.toThrow("Channel not found");
  expect(rows()).toEqual(before);
  expect(h.calls).toEqual([]);
});

describe("Pause this Bot (#82)", () => {
  const statuses = () => d1.prepare("SELECT id, status FROM bots ORDER BY id").all();

  it("changes only the Bot of the signed-in User, and names a computer that did not answer", async () => {
    // Both Users have a Bot with this slug.
    const answer = await pauseBot("user_1", "bot", true);
    expect(answer).toMatchObject({ id: "bot_1", status: "paused", computersNotAnswered: ["Studio Mac"] });
    expect(h.calls).toEqual(["bot user_1:bot_1 setPaused"]);
    expect(statuses()).toEqual([
      { id: "bot_1", status: "paused" },
      { id: "bot_2", status: "active" },
    ]);
    d1.exec("UPDATE bots SET slug = 'other' WHERE id = 'bot_2'");
    h.calls.length = 0;
    await expect(pauseBot("user_1", "other", true)).rejects.toThrow("Bot not found");
    expect(await findBot("user_1", "bot_1", "id")).toMatchObject({ id: "bot_1" });
    await expect(findBot("user_1", "bot_2", "id")).rejects.toThrow("Bot not found");
    // A Policy change finds its Bot here.
    await expect(botBySlug("user_1", "other")).rejects.toThrow("Bot not found");
    expect(h.calls).toEqual([]);
  });

  it("a pause that fails does not show as paused, and a resume that fails can be tried again", async () => {
    h.fails = true;
    await expect(pauseBot("user_1", "bot", true)).rejects.toThrow("Not reachable");
    expect(statuses()[0]).toMatchObject({ status: "active" });
    h.fails = false;
    await pauseBot("user_1", "bot", true);
    expect((await pauseBot("user_1", "bot", false)).status).toBe("active");
  });
});

it("a new Channel name keeps the address and is different from the other Channels", async () => {
  expect(await surfaces.updateChannel("user_1", "prices-1", { name: "Deal Desk" })).toMatchObject({
    slug: "prices-1",
    name: "deal-desk",
  });
  expect((await surfaces.updateChannel("user_1", "news", { name: "deal desk" })).name).toBe("deal-desk-2");
  // An old address is not free: a Bot can still use it.
  expect((await surfaces.updateChannel("user_1", "news", { name: "prices-1" })).name).toBe("prices-1-2");
  expect((await surfaces.updateChannel("user_1", "news", { name: "news" })).name).toBe("news");
});

it("keeps the old values when the conversation does not get the change", async () => {
  h.fails = true;
  const change = { name: "New", responderMode: "all", roundLimit: 2, archived: true } as const;
  await expect(surfaces.updateGroup("user_1", "A", "grp_1", change)).rejects.toThrow("Not reachable");
  await expect(surfaces.updateChannel("user_1", "news", { name: "new", archived: true })).rejects.toThrow();
  expect(await surfaces.findGroup("user_1", "grp_1")).toMatchObject({
    name: "Team",
    responderMode: "lead",
    roundLimit: 6,
    archived: false,
  });
  expect(await surfaces.findChannel("user_1", "news")).toMatchObject({ name: "news", archived: false });
});

const FILE = { id: "00000000-0000-4000-8000-000000000001", name: "a.txt", mime: "text/plain" as const, size: 5 };
const store = (user: string, owner: string) => {
  const key = chatFileKey(user, owner, FILE.id);
  h.files.set(key, { size: 5, httpMetadata: { contentType: "text/plain" } });
  return key;
};

it("refuses a file of another User or of another conversation (#51)", async () => {
  store("user_1", "grp_1");
  await requireChatFiles("user_1", "grp_1", [FILE]);
  await requireChatFiles("user_1", "chn_1");
  const refused = "[bad_request] A file is not in this conversation";
  await expect(requireChatFiles("user_2", "grp_1", [FILE])).rejects.toThrow(refused);
  await expect(requireChatFiles("user_1", "chn_1", [FILE])).rejects.toThrow(refused);
  await expect(requireChatFiles("user_1", "grp_1", [{ ...FILE, size: 6 }])).rejects.toThrow(refused);
  await expect(requireChatFiles("user_1", "grp_1", [{ ...FILE, mime: "image/png" }])).rejects.toThrow(refused);
});

it.each([
  ["Group", "grp_1", () => surfaces.deleteGroup("user_1", "grp_1"), () => surfaces.findGroup("user_1", "grp_1")],
  [
    "Channel",
    "chn_1",
    () => surfaces.deleteChannel("user_1", "prices-1"),
    () => surfaces.findChannel("user_1", "prices-1"),
  ],
] as const)("deletes the files of a %s, also when the first try fails (#51)", async (_kind, id, remove, find) => {
  store("user_1", id);
  const others = [store("user_1", `${id}0`), store("user_1", "bot_1"), store("user_2", id)];
  // Storage does not answer: the work stopped, but nothing is deleted, so the User can select Delete again.
  h.onList = () => {
    throw new Error("No storage");
  };
  await expect(remove()).rejects.toThrow("No storage");
  expect(h.calls).toEqual([expect.stringContaining("stopWork")]);
  h.onList = () => {};
  // The conversation does not answer: it stays in the list.
  h.fails = true;
  await expect(remove()).rejects.toThrow("Not reachable");
  expect(await find()).toMatchObject({ id });
  h.fails = false;

  // An upload ends while the conversation goes away.
  h.onList = () => {
    if (h.calls.at(-1)?.includes("destroy") && !h.files.has("late")) h.files.set("late", store("user_1", id) as never);
  };
  await remove();
  h.files.delete("late");
  expect([...h.files.keys()].sort()).toEqual(others.sort());
  await expect(find()).rejects.toThrow("not found");
});

it.each([
  [
    "Group",
    "grp_1",
    "groups",
    () => surfaces.deleteGroup("user_1", "grp_1"),
    async () => (await surfaces.groupState("user_1", "grp_1")).group,
    () => surfaces.listGroups("user_1"),
  ],
  [
    "Channel",
    "chn_1",
    "channels",
    () => surfaces.deleteChannel("user_1", "prices-1"),
    async () => (await surfaces.channelState("user_1", "prices-1")).channel,
    () => surfaces.listChannels("user_1"),
  ],
] as const)(
  "stops the work of a %s first, and a second Delete finishes after a failed last step (#189)",
  async (_kind, id, table, remove, open, list) => {
    const file = store("user_1", id);
    let filesAtStop: boolean | undefined;
    h.onList = () => {
      if (h.calls.length === 1) filesAtStop ??= h.files.has(file);
    };
    d1.exec(`CREATE TRIGGER broken BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT, 'no database'); END`);
    try {
      await expect(remove()).rejects.toThrow();
    } finally {
      d1.exec("DROP TRIGGER broken");
    }
    expect(filesAtStop).toBe(true);
    expect(h.calls.map((c) => c.split(" ")[2])).toEqual([
      "stopWork",
      table === "groups" ? "destroyGroup" : "destroyChannel",
    ]);
    // The messages are gone, but the page opens with its menu, so the User can select Delete again.
    h.empty = true;
    expect(await open()).toMatchObject({ id, archived: true });
    expect((await list()).map((c) => c.id)).toContain(id);
    await remove();
    expect((await list()).map((c) => c.id)).not.toContain(id);
    await expect(open()).rejects.toThrow("not found");
  },
);

it("shows other errors of a conversation as they are (#189)", async () => {
  h.fails = true;
  await expect(surfaces.groupState("user_1", "grp_1")).rejects.toThrow("Not reachable");
  await expect(surfaces.channelState("user_1", "prices-1")).rejects.toThrow("Not reachable");
  await expect(surfaces.groupState("user_1", "grp_2")).rejects.toThrow("Group not found");
});

it.each(["Groups", "Channels"] as const)("lists 1 and 50 %s with the same D1 query count", async (kind) => {
  const list = kind === "Groups" ? surfaces.listGroups : surfaces.listChannels;
  expect(await list("unknown")).toEqual([]);
  d1.exec(`
    DELETE FROM channels WHERE id = 'chn_1b';
    INSERT INTO group_members VALUES ('grp_1', 'bot_1');
    INSERT INTO channel_members (channel_id, bot_id, subscriptions) VALUES ('chn_1', 'bot_1', '["mention"]');
  `);
  const first =
    kind === "Groups" ? await surfaces.findGroup("user_1", "grp_1") : await surfaces.findChannel("user_1", "prices-1");
  expect(first.members).toMatchObject([
    { id: "bot_1", ...(kind === "Channels" ? { subscriptions: ["mention"] } : {}) },
  ]);
  d1.exec(`
    INSERT INTO group_members VALUES ('grp_1', 'bot_2');
    INSERT INTO channel_members (channel_id, bot_id) VALUES ('chn_1', 'bot_2');
  `);
  prepare.mockClear();
  expect(await list("user_1")).toEqual([first]);
  const count = prepare.mock.calls.length;
  expect(count).toBe(2);
  for (let i = 50; i >= 2; i--) {
    d1.exec(`
      INSERT INTO groups (id, user_id, name, lead_bot_id, responder_mode, round_limit, created_at, archived_at)
        VALUES ('item_${i}', 'user_1', 'Team', 'bot_1', 'lead', 6, ${i}, 1);
      INSERT INTO channels (id, user_id, slug, name, created_at, archived_at)
        VALUES ('item_${i}', 'user_1', 'prices-${i}', 'Prices', ${i}, 1);
    `);
  }
  prepare.mockClear();
  const rows = await list("user_1");
  expect(prepare).toHaveBeenCalledTimes(count);
  expect(rows[0]).toEqual(first);
  expect(rows.slice(1)).toEqual(
    Array.from({ length: 49 }, (_, i) =>
      expect.objectContaining({
        id: `item_${i + 2}`,
        archived: true,
        members: [],
      }),
    ),
  );
});
