import type { BotRuns, BotUsage } from "@duckbot/domain";
import { forEachBot, listBots } from "./bots";

/** Runs and tokens of all Bots of this User. `userId` comes from the session. */
export async function botsUsage(
  userId: string,
  days: string[],
  timezone: string,
): Promise<{ rows: BotUsage[]; runs: BotRuns[] }> {
  const parts = await forEachBot(userId, async (stub, bot) => {
    try {
      return await stub.usage(days, timezone);
    } catch (error) {
      // The User deleted the Bot during this request. Any other failure must not look like fewer Runs.
      if ((await listBots(userId)).some((b) => b.id === bot.id)) throw error;
      return { rows: [], runs: [] };
    }
  });
  return { rows: parts.flatMap((p) => p.rows), runs: parts.flatMap((p) => p.runs) };
}
