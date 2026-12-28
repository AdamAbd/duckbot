import { and, eq, exists, inArray, ne, sql } from "drizzle-orm";
import { auth, type SessionInfo } from "./auth";
import { db, schema } from "./db";
import { apiError } from "./http";

type Session = Pick<SessionInfo, "userId" | "sessionId">;

const TRY_WINDOW_MS = 15 * 60_000;
/**
 * A person with a stolen session can use only the tries of that session, so the User can still change the password on
 * another device. The limit of the User is higher. It stops many sessions together.
 */
const limitsOf = ({ userId, sessionId }: Session) => [
  { id: `password-tries:session:${sessionId}`, max: 5 },
  { id: `password-tries:user:${userId}`, max: 20 },
];

/**
 * Counts one try of a password of a signed-in User, before the check of the password. One D1 statement for each limit,
 * so tries at the same time cannot pass it. The answer is the time to wait, or null. The rows are in the table for
 * temporary values of Better Auth, which deletes rows that expired.
 */
export async function startPasswordTry(session: Session, now = Date.now()): Promise<number | null> {
  const { value, expiresAt } = schema.verification;
  for (const { id, max } of limitsOf(session)) {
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
    // A try above the limit of the session does not count for the User.
    if (Number(row.tries) > max) return row.until.getTime() - now;
  }
  return null;
}

/** The password was correct. */
async function forgetPasswordTries(session: Session): Promise<void> {
  const ids = limitsOf(session).map((limit) => limit.id);
  await db.delete(schema.verification).where(inArray(schema.verification.id, ids));
}

const tooManyTries = (waitMs: number) => {
  const minutes = Math.ceil(waitMs / 60_000);
  return apiError("rate_limited", `Too many tries. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`, {
    retryAfterSeconds: Math.ceil(waitMs / 1000),
  });
};

/** The password account of the User if `password` is correct, or the answer for the client. */
export async function checkPassword(
  session: Session,
  password: string,
): Promise<{ accountId: string; hash: string } | Response> {
  const waitMs = await startPasswordTry(session);
  if (waitMs !== null) return tooManyTries(waitMs);
  const account = await db
    .select({ id: schema.account.id, hash: schema.account.password })
    .from(schema.account)
    .where(and(eq(schema.account.userId, session.userId), eq(schema.account.providerId, "credential")))
    .get();
  if (!account?.hash) return apiError("bad_request", "Your account has no password.", { reason: "no_password" });
  const { password: hasher } = await auth.$context;
  if (!(await hasher.verify({ hash: account.hash, password })))
    return apiError("bad_request", "This password is not correct.", { reason: "wrong_password" });
  await forgetPasswordTries(session);
  return { accountId: account.id, hash: account.hash };
}

/**
 * Better Auth deletes all sessions first and then writes the password, in separate steps on D1: a failure between them
 * logs out each device and keeps the old password. It also makes a new session for this device. Here one transaction
 * writes the password and ends the other sessions, and this session stays. False: the password changed a moment ago.
 */
export async function changePassword(
  session: Session,
  account: { accountId: string; hash: string },
  newPassword: string,
  logOutOthers: boolean,
): Promise<boolean> {
  const hash = await (await auth.$context).password.hash(newPassword);
  const mine = eq(schema.account.id, account.accountId);
  const update = db
    .update(schema.account)
    .set({ password: hash, updatedAt: new Date() })
    .where(and(mine, eq(schema.account.password, account.hash)))
    .returning({ id: schema.account.id });
  if (!logOutOthers) return (await update).length > 0;
  const changed = db
    .select({ id: schema.account.id })
    .from(schema.account)
    .where(and(mine, eq(schema.account.password, hash)));
  const [updated] = await db.batch([
    update,
    db
      .delete(schema.session)
      .where(and(eq(schema.session.userId, session.userId), ne(schema.session.id, session.sessionId), exists(changed))),
  ]);
  return updated.length > 0;
}
