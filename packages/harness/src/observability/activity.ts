import { createHash } from "node:crypto";
import { logEvent } from "./log";

/** Keep only the original UTC date and the same Run fields as D1 in an alarm. */
export type PendingActivity = { date: string } | { date: string; digest: string; failed: boolean };

export function activity(at = Date.now(), run?: { botId: string; runId: string; failed: boolean }): PendingActivity {
  const date = new Date(at).toISOString().slice(0, 10);
  if (!run) return { date };
  const digest = createHash("sha256")
    .update(JSON.stringify([run.botId, run.runId]))
    .digest("hex");
  return { date, digest, failed: run.failed };
}

async function writeActivity(db: D1Database, userId: string, event: PendingActivity) {
  // A delayed write for a removed account must do nothing.
  if (!("digest" in event)) {
    await db
      .prepare("INSERT OR IGNORE INTO admin_activity(user_id,date) SELECT id,? FROM user WHERE id=?")
      .bind(event.date, userId)
      .run();
    return;
  }
  const run = db
    .prepare(`INSERT INTO admin_runs(user_id,digest,date,failed) SELECT id,?,?,? FROM user WHERE id=?
 ON CONFLICT(user_id,digest) DO UPDATE SET failed=1 WHERE excluded.failed=1`)
    .bind(event.digest, event.date, Number(event.failed), userId);
  const day = db
    .prepare(`INSERT OR IGNORE INTO admin_activity(user_id,date)
 SELECT user_id,date FROM admin_runs WHERE user_id=? AND digest=?`)
    .bind(userId, event.digest);
  await db.batch([run, day]);
}

/** Retry short interruptions here. The owning Durable Object schedules a retry for a longer outage. */
export async function deliverActivity(
  db: D1Database,
  userId: string,
  event: PendingActivity,
  defer: () => Promise<unknown>,
) {
  for (const delay of [0, 100, 500]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      await writeActivity(db, userId, event);
      return;
    } catch {
      // D1 can lose a response after the commit. Both writes are idempotent.
    }
  }
  try {
    await defer();
  } catch {
    logEvent("warn", "admin.activity_retry_failed");
  }
}
