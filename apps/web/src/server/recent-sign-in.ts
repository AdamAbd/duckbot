import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "./db";

/**
 * `Confirm it's you` (docs/roadmap/phase-3-account.md). A sensitive action needs a sign-in from the last day. Better
 * Auth takes the time of the sign-in from `session.createdAt`, and so does this check. A confirmation writes the time
 * of now there, so the library and Duck Bot always agree. It changes one session, and no other.
 */
export const RECENT_SIGN_IN_SECONDS = 24 * 60 * 60;

export function isRecentSignIn(signedInAt: Date, now = Date.now()): boolean {
  return now - signedInAt.getTime() < RECENT_SIGN_IN_SECONDS * 1000;
}

/**
 * Routes of Better Auth that change who can enter the account. The hook in `auth.ts` runs the same check before them,
 * also for a direct request.
 */
export const SENSITIVE_AUTH_PATHS: ReadonlySet<string> = new Set(["/link-social", "/unlink-account"]);

/**
 * Routes of Better Auth that Duck Bot does not use, and that skip its rules: no check of the sign-in, no limit on
 * wrong passwords, or session and provider tokens in the answer. They answer 404. Functions on `auth.api` still work.
 */
export const CLOSED_AUTH_PATHS = [
  "/change-password",
  "/verify-password",
  "/list-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/get-access-token",
  "/refresh-token",
];

/** This session counts as a new sign-in from now. */
export async function confirmSession(session: { userId: string; sessionId: string }): Promise<void> {
  await db
    .update(schema.session)
    .set({ createdAt: new Date() })
    .where(and(eq(schema.session.id, session.sessionId), eq(schema.session.userId, session.userId)));
}

const MAX_TRIES = 5;
const TRY_WINDOW_MS = 15 * 60_000;
const triesKey = (userId: string) => `password-tries:${userId}`;

/**
 * Counts one try of a password of a signed-in User, before the check of the password. One D1 statement, so tries at
 * the same time cannot pass the limit. The answer is the time to wait, or null. The row is in the table for temporary
 * values of Better Auth, which deletes rows that expired.
 */
export async function startPasswordTry(userId: string, now = Date.now()): Promise<number | null> {
  const id = triesKey(userId);
  const { value, expiresAt } = schema.verification;
  const row = await db
    .insert(schema.verification)
    .values({ id, identifier: id, value: "1", expiresAt: new Date(now + TRY_WINDOW_MS) })
    .onConflictDoUpdate({
      target: schema.verification.id,
      set: {
        value: sql`case when ${expiresAt} <= ${now} then '1' else cast(cast(${value} as integer) + 1 as text) end`,
        expiresAt: sql`case when ${expiresAt} <= ${now} then ${now + TRY_WINDOW_MS} else ${expiresAt} end`,
      },
    })
    .returning({ tries: value, until: expiresAt })
    .get();
  return Number(row.tries) > MAX_TRIES ? row.until.getTime() - now : null;
}

/** The password was correct. */
export async function forgetPasswordTries(userId: string): Promise<void> {
  await db.delete(schema.verification).where(eq(schema.verification.id, triesKey(userId)));
}
