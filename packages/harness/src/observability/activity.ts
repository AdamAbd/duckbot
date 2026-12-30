import { RunOrigin } from "@duckbot/domain";
import { createHash } from "node:crypto";
import { logEvent } from "./log";

/** These labels are fixed. A queued event must contain no private name or tool input. */
export type Feature = "Chat" | "Apps" | "Skills" | "Coding Agents" | "Computers" | "Shared Bots";
export type PendingActivity =
  | { date: string }
  | { date: string; digest: string; failed: boolean; origin?: RunOrigin; code?: string }
  | { date: string; digest: string; failed: boolean; features: Feature[]; catalogs: string[] };

export function activity(
  at = Date.now(),
  run?: { botId: string; runId: string; failed: boolean; origin?: RunOrigin; code?: string },
): PendingActivity {
  const date = new Date(at).toISOString().slice(0, 10);
  if (!run) return { date };
  const digest = createHash("sha256")
    .update(JSON.stringify([run.botId, run.runId]))
    .digest("hex");
  const origin = RunOrigin.safeParse(run.origin);
  const code = run.failed ? failureCode(run.code) : undefined;
  return {
    date,
    digest,
    failed: run.failed,
    ...(code ? { code } : {}),
    ...(origin.success ? { origin: origin.data } : {}),
  };
}

// Only these server codes can leave the Bot. Never queue or bind the error message.
function failureCode(code?: string) {
  switch (code) {
    case "model_rate_limit":
    case "app_sign_in":
    case "agent_computer":
    case "model_server":
    case "model_key_missing":
    case "model_access":
    case "model_stopped":
    case "model_request":
    case "model_error":
      return code;
    default:
      return "other";
  }
}

async function writeActivity(db: D1Database, userId: string, event: PendingActivity) {
  // A delayed write for a removed account must do nothing.
  const feature = (name: Feature) =>
    db
      .prepare("INSERT OR IGNORE INTO admin_features(user_id,date,feature) SELECT id,?,? FROM user WHERE id=?")
      .bind(event.date, name, userId);
  if ("catalogs" in event) {
    const writes = event.features.map(feature);
    if (event.catalogs.length)
      writes.push(
        db
          .prepare(`INSERT INTO admin_skill_events(user_id,catalog_id,action,date,digest,failed)
 SELECT u.id,c.id,'used',?,?,? FROM user u,skill_catalog c
 WHERE u.id=? AND c.id IN (SELECT value FROM json_each(?)) AND c.status<>'draft'
 ON CONFLICT(user_id,catalog_id,action,digest) DO UPDATE SET failed=1 WHERE excluded.failed=1`)
          .bind(event.date, event.digest, Number(event.failed), userId, JSON.stringify(event.catalogs)),
      );
    if (writes.length) await db.batch(writes);
    return;
  }
  if (!("digest" in event)) {
    const day = db
      .prepare("INSERT OR IGNORE INTO admin_activity(user_id,date) SELECT id,? FROM user WHERE id=?")
      .bind(event.date, userId);
    await db.batch([day, feature("Chat")]);
    return;
  }
  const run = db
    .prepare(`INSERT INTO admin_runs(user_id,digest,date,failed,origin,reason) SELECT id,?,?,?,?,? FROM user WHERE id=?
 ON CONFLICT(user_id,digest) DO UPDATE SET failed=1,reason=excluded.reason WHERE excluded.failed=1 AND admin_runs.failed=0`)
    .bind(
      event.digest,
      event.date,
      Number(event.failed),
      event.origin ?? null,
      event.failed ? failureCode(event.code) : null,
      userId,
    );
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
