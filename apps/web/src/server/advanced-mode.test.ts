import { presetPolicy, type BotSettings } from "@duckbot/domain";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, expect, it, vi } from "vite-plus/test";

/** The real queries and D1 migrations on `node:sqlite`. The Bots are fakes with the old value of each one. */
const h = vi.hoisted(() => ({
  env: { DB: null as unknown, BotAgent: "bot" },
  old: {} as Record<string, boolean | "fails">,
  calls: [] as string[],
  onRead: () => {},
}));

vi.mock("./env", () => ({ env: h.env }));
vi.mock("@duckbot/harness", () => ({ logEvent: () => {}, errorFields: () => ({}) }));
vi.mock("@duckbot/harness/rpc", () => ({
  agentStub: async (_namespace: string, name: string) => {
    const bot = name.split(":")[1]!;
    return {
      oldAdvancedMode: async () => {
        h.calls.push(`read ${bot}`);
        h.onRead();
        if (h.old[bot] === "fails") throw new Error("Not reachable");
        return h.old[bot] ?? false;
      },
      forgetOldMode: async () => {
        h.calls.push(`forget ${bot}`);
        delete h.old[bot];
      },
    };
  },
}));

const D1_MIGRATIONS = join(import.meta.dirname, "../../../../packages/db/migrations/d1");
const d1 = new DatabaseSync(":memory:");
const NEW_MIGRATION = /_chat_settings\.sql$/;
const files = readdirSync(D1_MIGRATIONS)
  .filter((f) => f.endsWith(".sql"))
  .sort();
const migrate = (file: string) => d1.exec(readFileSync(join(D1_MIGRATIONS, file), "utf8"));
const addUser = (id: string) =>
  d1.exec(`INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
    VALUES ('${id}', 'A', '${id}@example.com', 1, 1, 1)`);
for (const file of files) {
  if (NEW_MIGRATION.test(file)) addUser("earlier");
  migrate(file);
}
const statement = (query: string, values: unknown[] = []) => ({
  bind: (...next: unknown[]) => statement(query, next),
  all: async () => ({ results: d1.prepare(query).all(...(values as string[])) }),
  run: async () => ({ results: d1.prepare(query).all(...(values as string[])) }),
  raw: async () => {
    const prepared = d1.prepare(query);
    prepared.setReturnArrays(true);
    return prepared.all(...(values as string[]));
  },
});
h.env.DB = { prepare: (query: string) => statement(query) };

const { advancedMode, withModeForOldApps } = await import("./advanced-mode");

const saved = (id = "user_1") =>
  (d1.prepare("SELECT advanced_mode AS v FROM user WHERE id = ?").get(id) as { v: number | null }).v;
const inBots = (values: typeof h.old) => {
  h.old = values;
  for (const id of Object.keys(values))
    d1.exec(
      `INSERT INTO bots (id, user_id, slug, name, role) VALUES ('${id}', 'user_1', '${id}', 'Bot', 'specialist')`,
    );
};

it("asks the Bots only for a User from before the update", () => {
  addUser("later");
  expect(saved("earlier")).toBeNull();
  expect(saved("later")).toBe(0);
});

beforeEach(() => {
  h.calls.length = 0;
  h.onRead = () => {};
  d1.exec("DELETE FROM user WHERE id = 'user_1'");
  addUser("user_1");
  d1.exec("UPDATE user SET advanced_mode = NULL WHERE id = 'user_1'");
});

it.each([
  ["one Bot had it on", { b1: false, b2: true }, true],
  ["no Bot had it on", { b1: false, b2: false }, false],
])("moves the old value one time when %s", async (_name, bots, on) => {
  inBots(bots);
  expect(await advancedMode("user_1")).toBe(on);
  expect(saved()).toBe(Number(on));
  expect(h.old).toEqual({});
  h.calls.length = 0;
  expect(await advancedMode("user_1")).toBe(on);
  expect(h.calls).toEqual([]);
});

it("asks again when a Bot did not answer and no other Bot had it on", async () => {
  inBots({ b1: false, b2: "fails" });
  expect(await advancedMode("user_1")).toBe(false);
  expect(saved()).toBeNull();
  expect(h.calls.filter((c) => c.startsWith("forget"))).toEqual([]);
  h.old["b2"] = true;
  expect(await advancedMode("user_1")).toBe(true);
  expect(saved()).toBe(1);
});

it("gives the same value to two reads at the same time", async () => {
  inBots({ b1: true });
  expect(await Promise.all([advancedMode("user_1"), advancedMode("user_1")])).toEqual([true, true]);
  expect(saved()).toBe(1);
});

it("keeps a choice that the User makes during the move", async () => {
  inBots({ b1: true });
  h.onRead = () => d1.exec("UPDATE user SET advanced_mode = 0 WHERE id = 'user_1'");
  expect(await advancedMode("user_1")).toBe(false);
  expect(saved()).toBe(0);
});

it("gives older apps the value of the User in the settings of each Bot, and the same Policy", async () => {
  const settings = { policy: presetPolicy("ask-for-changes") } as BotSettings;
  expect(await withModeForOldApps("user_1", settings)).toEqual({ ...settings, mode: "simple" });
  d1.exec("UPDATE user SET advanced_mode = 1 WHERE id = 'user_1'");
  expect(await withModeForOldApps("user_1", settings)).toEqual({ ...settings, mode: "advanced" });
});
