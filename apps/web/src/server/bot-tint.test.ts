import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { BotTint } from "@duckbot/domain";
import { beforeEach, expect, it, vi } from "vite-plus/test";

/** The real queries and D1 migrations on `node:sqlite`. The Durable Objects are fakes. */
const h = vi.hoisted(() => ({
  env: { DB: null as unknown, BotAgent: "bot", GroupDO: "group", ChannelDO: "channel" },
}));

vi.mock("./env", () => ({ env: h.env }));
vi.mock("@duckbot/harness", () => ({
  codedError: (code: string, message: string) => new Error(`[${code}] ${message}`),
  logEvent: () => {},
}));
vi.mock("agents", () => ({ getAgentByName: async () => ({ configure: async () => {} }) }));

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
h.env.DB = { prepare: (query: string) => statement(query) };

const { createBot } = await import("./team");
const { listBots } = await import("./bots");

beforeEach(() => {
  d1.exec("DELETE FROM user");
  for (const n of [1, 2])
    d1.exec(`INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
      VALUES ('user_${n}', 'A', 'u${n}@example.com', 1, 1, 1)`);
});

const add = (user: string, name: string) => createBot(user, { name });

it("gives a new Bot the tint that the Bots of the User use least, and saves it", async () => {
  await add("user_2", "Other");
  const tints = [];
  for (let n = 1; n <= 9; n += 1) tints.push((await add("user_1", `Bot ${n}`)).tint);
  expect(tints).toEqual([...BotTint.options, BotTint.options[0]]);
  // A free tint comes first. A Bot in deletion does not use its tint.
  d1.exec("DELETE FROM bots WHERE slug = 'bot-4'");
  d1.exec("UPDATE bots SET deleting_at = 1 WHERE slug = 'bot-6'");
  expect((await add("user_1", "Next")).tint).toBe("blue");
  expect((await add("user_1", "Last")).tint).toBe("pink");
  expect((await listBots("user_1")).find((b) => b.slug === "bot-5")?.tint).toBe("violet");
});

it("gives different tints to Bots that the User makes at the same time", async () => {
  const bots = await Promise.all(["A", "B", "C"].map((name) => add("user_1", name)));
  expect(new Set(bots.map((b) => b.tint)).size).toBe(3);
});

it("returns only the share marker to the owner in the Bot list", async () => {
  const bot = await add("user_1", "Reports");
  await add("user_2", "Reports");
  d1.prepare("INSERT INTO bot_shares(id, bot_id, snapshot, copies) VALUES (?, ?, ?, 1)").run(
    "private-link",
    bot.id,
    "private-snapshot",
  );
  const owned = await listBots("user_1");
  expect(owned).toEqual([expect.objectContaining({ id: bot.id, isShared: true })]);
  expect(JSON.stringify(owned)).not.toContain("private-");
  expect((await listBots("user_2")).some((item) => item.isShared)).toBe(false);
  d1.exec("DELETE FROM bot_shares");
  expect((await listBots("user_1")).some((item) => item.isShared)).toBe(false);
});
