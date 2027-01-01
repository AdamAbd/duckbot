import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, expect, it, vi } from "vite-plus/test";

/** The real queries and D1 migrations on `node:sqlite`. The Durable Objects are fakes that record each call. */
const h = vi.hoisted(() => ({
  env: { DB: null as unknown, BotAgent: "bot", GroupDO: "group", ChannelDO: "channel" },
  calls: [] as string[],
  onCall: (_call: string) => {},
}));

vi.mock("./env", () => ({ env: h.env }));
vi.mock("./auth", () => ({ getSession: () => null }));
vi.mock("@duckbot/harness", () => ({}));
vi.mock("@duckbot/harness/rpc", () => ({
  agentStub: async (namespace: string, name: string) =>
    new Proxy(
      {},
      {
        get: (_t, method) =>
          method === "then"
            ? undefined
            : async (...args: unknown[]) => {
                const call = [namespace, name, String(method), ...args].join(" ");
                h.calls.push(call);
                h.onCall(call);
              },
      },
    ),
}));

const D1_MIGRATIONS = join(import.meta.dirname, "../../../../packages/db/migrations/d1");
const d1 = new DatabaseSync(":memory:");
for (const file of readdirSync(D1_MIGRATIONS).sort()) {
  if (file.endsWith(".sql")) d1.exec(readFileSync(join(D1_MIGRATIONS, file), "utf8"));
}
const statement = (query: string, values: unknown[] = []) => ({
  bind: (...next: unknown[]) => statement(query, next),
  all: async () => ({ results: d1.prepare(query).all(...(values as string[])) }),
});
h.env.DB = {
  prepare: (query: string) => statement(query),
  batch: (list: Array<ReturnType<typeof statement>>) => Promise.all(list.map((s) => s.all())),
};

const { listConversations, readConversation } = await import("./conversations");

const AT = Date.parse("2026-12-27T09:00:00Z");
beforeEach(() => {
  h.calls.length = 0;
  h.onCall = () => {};
  d1.exec("DELETE FROM user");
  for (const n of [1, 2]) {
    d1.exec(`
      INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
        VALUES ('user_${n}', 'A', 'u${n}@example.com', 1, 1, 1);
      INSERT INTO bots (id, user_id, slug, name, role, description, status, character, created_at, last_message_text, last_message_at, unread_count, read_at)
        VALUES ('bot_${n}', 'user_${n}', 'bot', 'Bot', 'specialist', '', 'active', 'research-bot', 1, 'Bot of ${n}', ${AT}, 3, 0);
      INSERT INTO groups (id, user_id, name, lead_bot_id, responder_mode, round_limit, created_at, last_message_text, last_message_at, read_at)
        VALUES ('grp_${n}', 'user_${n}', 'G', 'bot_${n}', 'lead', 6, 1, 'Group of ${n}', ${AT}, ${AT});
      INSERT INTO channels (id, user_id, slug, name, created_at, read_at)
        VALUES ('chn_${n}', 'user_${n}', 'c', 'C', 1, 0);
    `);
  }
});
const approval = (id: string, user: number, shownIn: string | null, expiresAt: number) =>
  d1
    .prepare("INSERT INTO open_approvals (approval_id, user_id, bot_id, shown_in, expires_at) VALUES (?, ?, ?, ?, ?)")
    .run(id, `user_${user}`, `bot_${user}`, shownIn, expiresAt);

it("lists only the conversations of the User and wakes no Durable Object", async () => {
  expect(await listConversations("user_1")).toEqual([
    {
      kind: "bot",
      id: "bot_1",
      lastMessage: { text: "Bot of 1", at: new Date(AT).toISOString() },
      readAt: null,
      unread: 3,
      needsApproval: false,
    },
    {
      kind: "group",
      id: "grp_1",
      lastMessage: { text: "Group of 1", at: new Date(AT).toISOString() },
      readAt: new Date(AT).toISOString(),
      unread: 0,
      needsApproval: false,
    },
    { kind: "channel", id: "chn_1", lastMessage: null, readAt: null, unread: 0, needsApproval: false },
  ]);
  expect(h.calls).toEqual([]);
});

it("shows an open Approval at the Bot and where its card is, until it expires", async () => {
  const waiting = async (user: string) =>
    (await listConversations(user)).filter((c) => c.needsApproval).map((c) => c.id);
  approval("apr_1", 1, "grp_1", Date.now() + 60_000);
  approval("apr_2", 1, "chn_1", Date.now() - 1);
  expect(await waiting("user_1")).toEqual(["bot_1", "grp_1"]);
  expect(await waiting("user_2")).toEqual([]);
  approval("apr_3", 2, null, Date.now() + 60_000);
  expect(await waiting("user_2")).toEqual(["bot_2"]);
  d1.exec("UPDATE bots SET deleting_at = 1 WHERE id = 'bot_1'");
  expect(await waiting("user_1")).toEqual([]);
});

it("asks the owner of a conversation from an earlier version one time", async () => {
  d1.exec("UPDATE bots SET read_at = NULL, unread_count = 0 WHERE id = 'bot_1'");
  h.onCall = () => d1.exec(`UPDATE bots SET read_at = ${AT} WHERE id = 'bot_1'`);
  expect((await listConversations("user_1"))[0]).toMatchObject({ unread: 0, readAt: new Date(AT).toISOString() });
  await listConversations("user_1");
  expect(h.calls).toEqual(["bot user_1:bot_1 syncConversation"]);
});

it("marks a conversation of the User as read, and no other one", async () => {
  h.onCall = () => d1.exec(`UPDATE bots SET read_at = ${AT}, unread_count = 0 WHERE id = 'bot_1'`);
  const upTo = new Date(AT).toISOString();
  expect(await readConversation("user_1", "bot", "bot_1", upTo)).toMatchObject({
    id: "bot_1",
    unread: 0,
    readAt: upTo,
  });
  expect(h.calls).toEqual([`bot user_1:bot_1 readConversation ${AT}`]);

  await expect(readConversation("user_1", "bot", "bot_2", upTo)).rejects.toThrow("Conversation not found");
  await expect(readConversation("user_1", "group", "bot_1", upTo)).rejects.toThrow("Conversation not found");
  expect(h.calls).toHaveLength(1);
});
