import type { PauseAllResponse } from "@duckbot/data";
import { errorFields, logEvent } from "@duckbot/harness";
import type { z } from "zod";
import { botStub, listBots } from "./bots";

/**
 * Kill switch for every Bot of the User. One Bot or computer that does not answer never hides the
 * result of the others: the answer has its name.
 */
export async function pauseAllRuns(userId: string): Promise<z.infer<typeof PauseAllResponse>> {
  const bots = await listBots(userId);
  const botsNotAnswered: string[] = [];
  const results = await Promise.all(
    bots.map(async (bot) => {
      try {
        return await (await botStub(userId, bot.id)).pauseAll();
      } catch (error) {
        logEvent("error", "runs.pause_all_failed", { botId: bot.id, ...errorFields(error) });
        botsNotAnswered.push(bot.name);
        return { stopped: 0, unanswered: [] };
      }
    }),
  );
  return {
    stopped: results.reduce((n, r) => n + r.stopped, 0),
    computersNotAnswered: [...new Set(results.flatMap((r) => r.unanswered))],
    botsNotAnswered,
  };
}
