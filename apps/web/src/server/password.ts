import { and, eq, exists, ne } from "drizzle-orm";
import { auth, type SessionInfo } from "./auth";
import { db, schema } from "./db";
import { apiError } from "./http";
import { forgetPasswordTries, startPasswordTry } from "./confirm-session";

const tooManyTries = (waitMs: number) => {
  const minutes = Math.ceil(waitMs / 60_000);
  return apiError("rate_limited", `Too many tries. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`, {
    retryAfterSeconds: Math.ceil(waitMs / 1000),
  });
};

/** The password account of the User if `password` is correct, or the answer for the client. */
export async function checkPassword(
  { userId }: Pick<SessionInfo, "userId">,
  password: string,
): Promise<{ accountId: string; hash: string } | Response> {
  const waitMs = await startPasswordTry(userId);
  if (waitMs !== null) return tooManyTries(waitMs);
  const account = await db
    .select({ id: schema.account.id, hash: schema.account.password })
    .from(schema.account)
    .where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, "credential")))
    .get();
  if (!account?.hash) return apiError("bad_request", "Your account has no password.", { reason: "no_password" });
  const { password: hasher } = await auth.$context;
  if (!(await hasher.verify({ hash: account.hash, password })))
    return apiError("bad_request", "This password is not correct.", { reason: "wrong_password" });
  await forgetPasswordTries(userId);
  return { accountId: account.id, hash: account.hash };
}

/**
 * Better Auth deletes all sessions first and then writes the password, in separate steps on D1: a failure between them
 * logs out each device and keeps the old password. It also makes a new session for this device. Here one transaction
 * writes the password and ends the other sessions, and this session stays. False: the password changed a moment ago.
 */
export async function changePassword(
  session: Pick<SessionInfo, "userId" | "sessionId">,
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
