import type { Bot } from "@duckbot/domain";
import { beforeEach, expect, it, vi } from "vite-plus/test";

const bots: Record<string, string[]> = {};
let failing: string | null = null;
let onFail = () => {};
const asked: string[] = [];
const listBots = async (userId: string) => (bots[userId] ?? []).map((id) => ({ id }) as Bot);
vi.mock("./bots", () => ({
  listBots: (userId: string) => listBots(userId),
  forEachBot: async (userId: string, fn: (stub: unknown, bot: Bot) => Promise<unknown>) =>
    Promise.all(
      (await listBots(userId)).map((bot) =>
        fn(
          {
            usage: async (days: string[], timezone: string) => {
              asked.push(`${userId} ${bot.id} ${days.join()} ${timezone}`);
              if (bot.id === failing) {
                onFail();
                throw new Error("Bot deleted");
              }
              return { rows: [], runs: [{ botId: bot.id, day: days[0], runs: 2 }] };
            },
          },
          bot,
        ),
      ),
    ),
}));
const { botsUsage } = await import("./usage");

const read = () => botsUsage("user_1", ["2026-12-28"], "Asia/Jakarta");
const runs = (id: string) => ({ botId: id, day: "2026-12-28", runs: 2 });

beforeEach(() => {
  Object.assign(bots, { user_1: ["bot_1", "bot_2"], user_2: ["bot_3"] });
  failing = null;
  onFail = () => {};
  asked.length = 0;
});

it("reads only the Bots of this User, with the days of the account", async () => {
  expect((await read()).runs).toEqual([runs("bot_1"), runs("bot_2")]);
  expect(asked).toEqual(["user_1 bot_1 2026-12-28 Asia/Jakarta", "user_1 bot_2 2026-12-28 Asia/Jakarta"]);
});

it("leaves out a Bot that the User deletes during the request", async () => {
  failing = "bot_2";
  onFail = () => void (bots["user_1"] = ["bot_1"]);
  expect((await read()).runs).toEqual([runs("bot_1")]);
});

it("fails when a Bot that exists does not answer, and shows no wrong total", async () => {
  failing = "bot_2";
  await expect(read()).rejects.toThrow("Bot deleted");
});

it("the full period still reads all five Bots", async () => {
  bots.user_1 = ["a", "b", "c", "d", "e"];
  expect((await read()).runs).toHaveLength(5);
  expect(asked).toHaveLength(5);
});
