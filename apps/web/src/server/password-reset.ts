import { API } from "@duckbot/data";
import { errorFields, logEvent } from "@duckbot/harness";
import { and, eq, exists, gt, inArray } from "drizzle-orm";
import { AccountEmailError, accountEmailSender, type SendAccountEmail } from "./account-email";
import { endAgentAccess } from "./agent-access";
import { auth } from "./auth";
import { publicOrigin } from "./control-plane-config";
import { db, schema } from "./db";
import { env } from "./env";
import { sha256Hex } from "./hash";
import { apiError, json, parseBody, withGuest } from "./http";
import { resetLinksId } from "./password";
import { closeSockets } from "./session-sockets";
import { signInTriesId } from "./sign-in-tries";
import { networkOf, startTry, tooManyTries, tryId } from "./tries";

/**
 * `Forgot password?` (docs/roadmap/phase-3-account.md). The reset of Better Auth 1.7.30 is closed: it saves the token
 * as plain text, writes more for an email with an account before it answers, and on D1 it ends the sessions and writes
 * the password in separate steps.
 */
const LINK_MS = 60 * 60_000;
/** The same time as a link: when the limit stops new links, the last one in the inbox still works. */
const LIMIT_WINDOW_MS = LINK_MS;

const { verification, user, account, session } = schema;

const linkId = async (token: string) => `password-reset:${await sha256Hex(token)}`;
const requestsId = (email: string) => tryId("reset-tries:email", email);

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export const resetAvailable = () =>
  json(env.OWNER_SETUP ? { available: false, owner: true } : { available: accountEmailSender() !== null });

/**
 * The answer does not depend on the account: the server looks for the account after the answer. `later` is `waitUntil`
 * of the Worker.
 */
export function requestReset(request: Request, later: (work: Promise<void>) => void): Promise<Response> {
  return withGuest(request, API.requestPasswordReset.path, async () => {
    const send = accountEmailSender();
    if (!send) return apiError("not_found", "This server cannot send a reset link.");
    const body = await parseBody(request, API.requestPasswordReset.body);
    if (body instanceof Response) return body;
    const waitMs = await startTry([
      { id: await tryId("reset-tries:network", networkOf(request.headers)), max: 20, windowMs: LIMIT_WINDOW_MS },
      { id: await requestsId(body.email), max: 5, windowMs: LIMIT_WINDOW_MS },
    ]);
    if (waitMs !== null) return tooManyTries(waitMs);
    later(
      sendReset(body.email, send).catch((error: unknown) =>
        logEvent("error", "auth.reset_email_failed", {
          ...errorFields(error),
          ...(error instanceof AccountEmailError ? { code: error.code } : {}),
        }),
      ),
    );
    return json({ ok: true });
  });
}

const PROVIDER_NAMES: Record<string, string> = { google: "Google", github: "GitHub" };

async function sendReset(email: string, send: SendAccountEmail): Promise<void> {
  const methods = await db
    .select({ userId: user.id, email: user.email, provider: account.providerId, password: account.password })
    .from(user)
    .innerJoin(account, eq(account.userId, user.id))
    .where(eq(user.email, email));
  const [owner] = methods;
  if (!owner) return;
  const to = owner.email;
  if (!methods.some((m) => m.provider === "credential" && m.password)) {
    const names = methods.flatMap((m) => PROVIDER_NAMES[m.provider] ?? []);
    if (names.length === 0) return;
    await send({
      to,
      subject: "How to sign in to Duck Bot",
      text: `Someone asked to reset the password of your Duck Bot account.

Your account has no password. You sign in with ${names.join(" or ")}:
${publicOrigin()}/sign-in

If you did not ask for this, you can ignore this email. Nothing changed.
`,
    });
    return logEvent("info", "auth.reset_without_password", { userId: owner.userId });
  }
  const token = newToken();
  await db.insert(verification).values({
    id: await linkId(token),
    identifier: resetLinksId(owner.userId),
    value: owner.userId,
    expiresAt: new Date(Date.now() + LINK_MS),
  });
  await send({
    to,
    subject: "Reset your Duck Bot password",
    // After `#`: a browser sends this part to no server, so no log and no `Referer` gets the token.
    text: `Someone asked to reset the password of your Duck Bot account.

Open this link to choose a new password:
${publicOrigin()}/reset-password#token=${token}

The link works one time and for 1 hour. After the reset, all your devices are logged out, and Coding Agents must connect again.

If you did not ask for this, you can ignore this email. Your password stays the same.
`,
  });
  logEvent("info", "auth.reset_link_sent", { userId: owner.userId });
}

const expired = () => apiError("expired_code", "This link has expired.");

/** The link still works. It does not use the link. */
const validLink = (id: string) => and(eq(verification.id, id), gt(verification.expiresAt, new Date(Date.now())));

export function checkResetLink(request: Request): Promise<Response> {
  return withGuest(request, API.checkPasswordReset.path, async () => {
    const body = await parseBody(request, API.checkPasswordReset.body);
    if (body instanceof Response) return body;
    const link = await db
      .select({ id: verification.id })
      .from(verification)
      .where(validLink(await linkId(body.token)))
      .get();
    return link ? json({ ok: true }) : expired();
  });
}

/**
 * One transaction: it writes the password only if the link still works. Then it ends all sessions, all links, and the
 * access of all Coding Agents of the User. If one part fails, nothing changes and the link still works. The second of
 * two requests at the same time finds no link and changes nothing.
 */
export function saveNewPassword(request: Request): Promise<Response> {
  return withGuest(request, API.resetPassword.path, async () => {
    const body = await parseBody(request, API.resetPassword.body);
    if (body instanceof Response) return body;
    const id = await linkId(body.token);
    const owner = await db
      .select({ userId: user.id, email: user.email })
      .from(verification)
      .innerJoin(user, eq(user.id, verification.value))
      .where(validLink(id))
      .get();
    if (!owner) return expired();
    const hash = await (await auth.$context).password.hash(body.newPassword);
    const mine = and(eq(account.userId, owner.userId), eq(account.providerId, "credential"));
    // The hash has a random salt, so only this request can have written it.
    const changed = exists(
      db
        .select({ id: account.id })
        .from(account)
        .where(and(mine, eq(account.password, hash))),
    );
    const counts = [await requestsId(owner.email), await signInTriesId(owner.email, networkOf(request.headers))];
    const [updated, ended] = await db.batch([
      db
        .update(account)
        .set({ password: hash, updatedAt: new Date() })
        .where(and(mine, exists(db.select({ id: verification.id }).from(verification).where(validLink(id)))))
        .returning({ id: account.id }),
      db
        .delete(session)
        .where(and(eq(session.userId, owner.userId), changed))
        .returning({ id: session.id }),
      db.delete(verification).where(and(eq(verification.identifier, resetLinksId(owner.userId)), changed)),
      db.delete(verification).where(and(inArray(verification.id, counts), changed)),
      ...endAgentAccess(owner.userId, changed),
    ]);
    if (updated.length === 0) return expired();
    await closeSockets(
      owner.userId,
      ended.map((row) => row.id),
    );
    logEvent("info", "auth.password_reset", { userId: owner.userId });
    return json({ ok: true });
  });
}
