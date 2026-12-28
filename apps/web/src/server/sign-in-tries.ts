import { and, eq, notExists, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { networkOf, startTry, tryId } from "./tries";

const WINDOW_MS = 15 * 60_000;

const networkId = (network: string) => tryId("sign-in-tries:network", network);

/** The count of one email on one network. */
export const signInTriesId = (email: string, network: string) =>
  tryId("sign-in-tries:email", email.toLowerCase(), network);

/**
 * The limits of the email sign-in form. The limit of Better Auth is in the memory of one Worker isolate, so it does not
 * stop a person who guesses passwords. An email has no limit over all networks: a stranger could then lock the User
 * out. The answer is the time to wait, or null. An email without an account has the same limits.
 */
export async function startSignInTry(email: string, headers: Headers | undefined): Promise<number | null> {
  const network = networkOf(headers);
  return startTry([
    { id: await signInTriesId(email, network), max: 10, windowMs: WINDOW_MS },
    { id: await networkId(network), max: 100, windowMs: WINDOW_MS },
  ]);
}

/** The password hash of now, or an empty text. `finishSignIn` compares it. */
export async function passwordHashOf(email: string): Promise<string> {
  const row = await db
    .select({ hash: schema.account.password })
    .from(schema.account)
    .innerJoin(schema.user, eq(schema.user.id, schema.account.userId))
    .where(and(eq(schema.user.email, email.toLowerCase()), eq(schema.account.providerId, "credential")))
    .get();
  return row?.hash ?? "";
}

/**
 * The password was correct, and Better Auth made a session. If a reset or a change wrote a different password during
 * the sign-in, it could not end this session, so the session ends here. False: the sign-in failed.
 *
 * The count of the email starts again. The count of the network only loses this try, so a
 * person cannot use an own account to start it again.
 */
export async function finishSignIn(
  { email, headers, hash }: { email: string; headers: Headers | undefined; hash: string },
  session: { id: string; userId: string },
): Promise<boolean> {
  const network = networkOf(headers);
  const { id, value } = schema.verification;
  const { account } = schema;
  const samePassword = db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, session.userId), eq(account.providerId, "credential"), eq(account.password, hash)));
  const [ended] = await db.batch([
    db
      .delete(schema.session)
      .where(and(eq(schema.session.id, session.id), notExists(samePassword)))
      .returning({ id: schema.session.id }),
    db.delete(schema.verification).where(eq(id, await signInTriesId(email, network))),
    db
      .update(schema.verification)
      .set({ value: sql`cast(max(cast(${value} as integer) - 1, 0) as text)` })
      .where(eq(id, await networkId(network))),
  ]);
  return ended.length === 0;
}
