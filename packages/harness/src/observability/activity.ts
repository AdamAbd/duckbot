import { createHash } from "node:crypto";

type Activity = { userId: string } | { userId: string; botId: string; runId: string; failed: boolean };

/** One UTC day per active User. A late failure belongs to the original Run date. */
export async function recordActivity(db: D1Database, event: Activity, at: number) {
  const date = new Date(at).toISOString().slice(0, 10);
  if (!("runId" in event)) {
    await db.prepare("INSERT OR IGNORE INTO admin_activity(user_id,date) VALUES (?,?)").bind(event.userId, date).run();
    return;
  }
  const digest = createHash("sha256")
    .update(JSON.stringify([event.botId, event.runId]))
    .digest("hex");
  const run = db
    .prepare(`INSERT INTO admin_runs(user_id,digest,date,failed) VALUES (?,?,?,?)
 ON CONFLICT(user_id,digest) DO UPDATE SET failed=1 WHERE excluded.failed=1`)
    .bind(event.userId, digest, date, Number(event.failed));
  // A retry on another day still uses the first recorded date.
  const day = db
    .prepare(`INSERT OR IGNORE INTO admin_activity(user_id,date)
 SELECT user_id,date FROM admin_runs WHERE user_id=? AND digest=?`)
    .bind(event.userId, digest);
  await db.batch([run, day]);
}

/** A failed analytics write must not interrupt a message or a Run. */
export async function trackActivity(db: D1Database, event: Activity, at = Date.now()) {
  await recordActivity(db, event, at).catch(() => undefined);
}
