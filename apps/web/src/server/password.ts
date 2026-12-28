import { and, eq, exists, inArray, ne } from "drizzle-orm";
import { auth, type SessionInfo } from "./auth";
import { db, schema } from "./db";
import { apiError } from "./http";
import { closeSockets } from "./session-sockets";
import { startTry, tooManyTries } from "./tries";

type Session = Pick<SessionInfo, "userId" | "sessionId">;

const TRY_WINDOW_MS = 15 * 60_000;
/**
 * A person with a stolen session can use only the tries of that session, so the User can still change the password on
 * another device. The limit of the User is higher. It stops many sessions together.
 */
const limitsOf = ({ userId, sessionId }: Session) => [
  { id: `password-tries:session:${sessionId}`, max: 5, windowMs: TRY_WINDOW_MS },
  { id: `password-tries:user:${userId}`, max: 20, windowMs: TRY_WINDOW_MS },
];

/** Counts one try of a password of a signed-in User, before the check of the password. */
export const startPasswordTry = (session: Session, now?: number) => startTry(limitsOf(session), now);

/** The password was correct. */
async function forgetPasswordTries(session: Session): Promise<void> {
  const ids = limitsOf(session).map((limit) => limit.id);
  await db.delete(schema.verification).where(inArray(schema.verification.id, ids));
}

/** All reset links of a User have this identifier. */
export const resetLinksId = (userId: string) => `password-reset:${userId}`;

/**
 * The first password. A link from a password that the User removed must not change the new one. The links end first:
 * a User without a password gets no new link.
 */
export async function addPassword(session: Session, headers: Headers, newPassword: string): Promise<void> {
  await db.delete(schema.verification).where(eq(schema.verification.identifier, resetLinksId(session.userId)));
  await auth.api.setPassword({ headers, body: { newPassword } });
}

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
  const changed = db
    .select({ id: schema.account.id })
    .from(schema.account)
    .where(and(mine, eq(schema.account.password, hash)));
  // A reset link from before must not change the new password.
  const endLinks = db
    .delete(schema.verification)
    .where(and(eq(schema.verification.identifier, resetLinksId(session.userId)), exists(changed)));
  if (!logOutOthers) return (await db.batch([update, endLinks]))[0].length > 0;
  const [updated, , ended] = await db.batch([
    update,
    endLinks,
    db
      .delete(schema.session)
      .where(and(eq(schema.session.userId, session.userId), ne(schema.session.id, session.sessionId), exists(changed)))
      .returning({ id: schema.session.id }),
  ]);
  await closeSockets(
    session.userId,
    ended.map((row) => row.id),
  );
  return updated.length > 0;
}
