import type { BotSettings } from "@duckbot/domain";
import { errorFields, logEvent } from "@duckbot/harness";
import { and, eq, isNull } from "drizzle-orm";
import { botStub, listBots } from "./bots";
import { db, schema } from "./db";

const { user } = schema;

async function savedValue(userId: string): Promise<boolean | null | undefined> {
  const row = await db.select({ on: user.advancedMode }).from(user).where(eq(user.id, userId)).get();
  return row?.on;
}

/**
 * Advanced Mode of the User. Before #71 each Bot had its own. The first read after the update moves the old values:
 * if one Bot had it on, it is on for all Bots. Two reads at the same time, or a read that stops halfway, are safe:
 * only an empty account value is written, and a Bot forgets its value after that.
 */
export async function advancedMode(userId: string, saved?: boolean | null): Promise<boolean> {
  const now = saved ?? (await savedValue(userId));
  if (typeof now === "boolean") return now;
  const bots = await Promise.all(
    (await listBots(userId)).map(async (bot) => {
      try {
        const stub = await botStub(userId, bot.id);
        return { stub, on: await stub.oldAdvancedMode() };
      } catch (error) {
        logEvent("error", "advanced_mode.read_failed", { botId: bot.id, ...errorFields(error) });
        return null;
      }
    }),
  );
  const on = bots.some((b) => b?.on);
  // A Bot that did not answer can have it on: the next read asks again.
  if (!on && bots.includes(null)) return false;
  await db
    .update(user)
    .set({ advancedMode: on })
    // A choice that the User made in the meantime stays.
    .where(and(eq(user.id, userId), isNull(user.advancedMode)))
    .run();
  // A value that stays in a Bot after a failure here has no effect: nothing reads it again.
  await Promise.allSettled(bots.map((b) => b?.stub.forgetOldMode()));
  return (await savedValue(userId)) ?? on;
}

/**
 * Older Desktop and mobile apps read Advanced Mode as `mode` of the Bot. They get the value of the User. The `mode`
 * that they send is ignored.
 */
export async function withModeForOldApps(userId: string, settings: BotSettings) {
  return { ...settings, mode: (await advancedMode(userId)) ? "advanced" : "simple" };
}
