import { ACCOUNT_REMOVED_SOON, API, type RouteResponse } from "@duckbot/data";
import { ACCOUNT_DELETION_DAYS } from "@duckbot/domain";
import { logEvent, registerAccountAccess, type AccountAccess, type AccountDates } from "@duckbot/harness";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { accountEmailSender } from "./account-email";
import { endAgentAccess } from "./agent-access";
import { findSession } from "./auth";
import { hubStub, listBots } from "./bots";
import { publicOrigin } from "./control-plane-config";
import { db, schema } from "./db";
import { env } from "./env";
import { apiError, json, parseBody, withGuest, withRecentUser, withUser } from "./http";
import { signUpTimezone } from "./sign-up-timezone";

/**
 * `Delete account` (M42). The `UserHub` runs the steps (`AccountDeletion` in `@duckbot/harness`), and this file has the
 * parts that need the Worker: the sessions, the access of Coding Agents, and the email of the operator.
 */

const { desktops, session, user } = schema;
const PATH = API.accountDeletion.path;

/** Only new requests use this switch. */
export const accountDeletionOn = () => env.ACCOUNT_DELETION === "on";

export const accountAccess: AccountAccess = {
  async end(userId, { startedAt, deleteAt }) {
    await db.batch([
      db
        .update(user)
        .set({ deletionStartedAt: new Date(startedAt), deletionAt: new Date(deleteAt) })
        .where(eq(user.id, userId)),
      db
        .delete(schema.verification)
        .where(
          sql`${schema.verification.id} IN (SELECT 'password-tries:session:' || id FROM session WHERE user_id = ${userId})`,
        ),
      db.delete(session).where(eq(session.userId, userId)),
      db
        .update(desktops)
        .set({ revokedAt: new Date() })
        .where(and(eq(desktops.userId, userId), isNull(desktops.revokedAt))),
      ...endAgentAccess(userId, sql`1`),
    ]);
  },

  async open(userId, now) {
    await db
      .update(user)
      .set({ deletionStartedAt: null, deletionAt: null })
      .where(and(eq(user.id, userId), now === undefined ? undefined : gt(user.deletionAt, new Date(now))));
    return !(await isAccountStopped(userId));
  },

  async sendDate(userId, dates) {
    const send = accountEmailSender();
    if (!send) return;
    const owner = await db
      .select({ email: user.email, timezone: user.timezone })
      .from(user)
      .where(eq(user.id, userId))
      .get();
    if (owner) await send({ to: owner.email, ...finalDateEmail(dates, owner.timezone) });
  },
};

export function finalDateEmail({ deleteAt }: Pick<AccountDates, "deleteAt">, timezone: string) {
  const date = (year?: "numeric") =>
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "long",
      ...(year ? { year } : {}),
      timeZone: signUpTimezone(timezone),
    }).format(deleteAt);
  return {
    subject: `Your Duck Bot account will be deleted on ${date()}`,
    text: `You asked to delete your Duck Bot account. Your Bots stopped, and all your devices are logged out.

On ${date("numeric")}, all your Bots and data are deleted. To keep your account, sign in before that date:
${publicOrigin()}/sign-in

If you did not ask for this, sign in before that date to keep your account. Then change your password.
`,
  };
}

/** For an entry point that finds the User without a session, for example a webhook. */
export async function isAccountStopped(userId: string): Promise<boolean> {
  const row = await db.select({ startedAt: user.deletionStartedAt }).from(user).where(eq(user.id, userId)).get();
  return !row || row.startedAt !== null;
}

/** `server.ts` calls it. The `UserHub` runs in the same Worker, so its steps find it. */
export const registerAccountDeletion = () => registerAccountAccess(accountAccess);

const finalDateFromNow = () => new Date(Date.now() + ACCOUNT_DELETION_DAYS * 86_400_000).toISOString();

/** Step 1 of the dialog: what goes away, and the final date of a deletion that starts now. */
export const readAccountDeletion = (request: Request) =>
  withUser(request, PATH, async ({ userId }) => {
    if (!accountDeletionOn()) return apiError("not_found", "Not found");
    const hub = await hubStub(userId);
    const [bots, secrets] = await Promise.all([listBots(userId), hub.listSecrets()]);
    const state: RouteResponse<"accountDeletion"> = {
      bots: bots.length,
      secrets: secrets.length,
      finalDate: finalDateFromNow(),
    };
    return json(state);
  });

/** Step 2. The email is the confirmation of the User, so the server compares it, as the sign-in does. */
export const deleteAccount = (request: Request) =>
  withRecentUser(request, PATH, async (s) => {
    if (!accountDeletionOn()) return apiError("not_found", "Not found");
    const body = await parseBody(request, API.deleteAccount.body);
    if (body instanceof Response) return body;
    if (body.email.trim().toLowerCase() !== s.user.email.toLowerCase())
      return apiError("bad_request", "This is not the email of your account.");
    const { deleteAt } = await (await hubStub(s.userId)).startAccountDeletion();
    return json({ finalDate: new Date(deleteAt).toISOString() });
  });

/**
 * `Keep account` (#236): the only action of a User in a stopped account, so it reads the session without the gate of
 * `getSession`. It needs no `Confirm it's you`: all sessions ended with the deletion, so this sign-in is a new one. It
 * works also with the switch off, so nobody stays locked out. The `UserHub` decides with its own clock.
 */
export const keepAccount = (request: Request) =>
  withGuest(request, API.keepAccount.path, async () => {
    const found = await findSession(request.headers, false);
    if (!found) return apiError("unauthorized", "Sign in to continue");
    const kept = await (await hubStub(found.session.userId)).keepAccount();
    return kept
      ? json({ ok: true })
      : apiError("conflict", "The time to keep this account is over.", { reason: ACCOUNT_REMOVED_SOON });
  });

/** Recover old accounts without an alarm. A failed call must not block the next User. */
export async function wakeDueAccounts() {
  const now = Date.now();
  let cursor = "";
  for (;;) {
    const { results } = await env.DB.prepare(
      `SELECT id, 0 AS cleanup FROM user WHERE deletion_at <= ?1 AND id > ?2
       UNION ALL SELECT user_id AS id, 1 AS cleanup FROM pending_hub_removal WHERE user_id > ?2
       AND NOT EXISTS (SELECT 1 FROM user WHERE id = pending_hub_removal.user_id) ORDER BY id LIMIT 25`,
    )
      .bind(now, cursor)
      .all<{ id: string; cleanup: number }>();
    if (!results.length) break;
    for (const { id, cleanup } of results) {
      try {
        const hub = await hubStub(id);
        if (cleanup) {
          await hub.finishAccountRemoval();
          await env.DB.prepare("DELETE FROM pending_hub_removal WHERE user_id = ?").bind(id).run();
        } else await hub.wakeAccountDeletion();
      } catch {
        logEvent("warn", "account.wake_failed", { userId: id });
      }
      cursor = id;
    }
    if (results.length < 25) break;
  }
}
