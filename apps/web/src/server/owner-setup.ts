import { timingSafeEqual } from "node:crypto";
import { API } from "@duckbot/data";
import { and, eq, exists, sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { health } from "./health";
import { auth, initializeOwner, trustedCallback } from "./auth";
import { isSameOrigin, readLimited } from "./http";
import { db, schema } from "./db";
import { env } from "./env";
import { sha256Hex } from "./hash";
import { signUpTimezone } from "./sign-up-timezone";
import { closeSockets } from "./session-sockets";
import { endAgentAccess } from "./agent-access";
import { resetLinksId } from "./password";
import { networkOf } from "./tries";
import { signInTriesId } from "./sign-in-tries";

// Only the installer creates this singleton. Rotation never clears used_at.
// NULL means unclaimed. Zero means the credential exists but the Bot needs initialization.
const setup = sqliteTable("owner_setup", {
  id: integer("id").primaryKey(),
  hash: text("code_hash").notNull(),
  expires: integer("expires_at").notNull(),
  attempts: integer("attempts_left").notNull(),
  used: integer("used_at"),
});

/** An owner never goes away, so each Worker instance reads D1 only until the first `true`. */
const claimed = new WeakSet<D1Database>();
export async function registered() {
  if (!env.DB) return false;
  if (claimed.has(env.DB)) return true;
  const row = await env.DB.prepare("SELECT used_at FROM owner_setup WHERE id=1").first<{ used_at: number | null }>();
  if (row?.used_at == null) return false;
  claimed.add(env.DB);
  return true;
}

function reply(status: number, body: unknown = { ok: false }) {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export async function ownerSetup(request: Request, now = Date.now) {
  if (!env.OWNER_SETUP) return reply(404);
  if (request.method === "GET") return reply(200, { registered: await registered() });
  if (
    request.method !== "POST" ||
    !isSameOrigin(request) ||
    (env.BETTER_AUTH_URL && env.BETTER_AUTH_URL !== new URL(request.url).origin)
  )
    return reply(403);
  const bytes = await readLimited(request, 4096);
  if (!bytes) return reply(400);
  const parsed = API.setupOwner.body.safeParse(await new Response(bytes).json().catch(() => null));
  if (!parsed.success) return reply(400);
  const { email, code, password, timezone } = parsed.data;
  const current = await db.select().from(setup).where(eq(setup.id, 1)).get();
  const seconds = () => Math.floor(now() / 1000);
  if (!current?.hash || current.expires <= seconds()) return reply(410);
  const digest = await sha256Hex(code);
  const active = () => and(eq(setup.id, 1), eq(setup.hash, current.hash), sql`expires_at>${seconds()}`);
  // The limit counts wrong codes only. A code has 160 random bits, so a stranger cannot guess it, and
  // wrong codes from a stranger must not block the correct code of the owner.
  if (!timingSafeEqual(Buffer.from(current.hash), Buffer.from(digest))) {
    if (!current.attempts) return reply(429);
    const [left] = await db
      .update(setup)
      .set({ attempts: sql`attempts_left-1` })
      .where(and(active(), sql`attempts_left>0`))
      .returning({ count: setup.attempts });
    return reply(!left?.count ? 429 : 410);
  }
  if ((current.used === null) !== !!email) return reply(410);
  const hash = await (await auth.$context).password.hash(password);
  if (email) {
    const id = crypto.randomUUID();
    const zone = signUpTimezone(timezone);
    // One D1 transaction. Only the winning insert can create a credential or consume the code.
    const [created] = await env.DB.batch([
      env.DB.prepare(`INSERT INTO user(id,name,email,timezone)
        SELECT ?,?,?,? FROM owner_setup WHERE id=1 AND used_at IS NULL AND code_hash=?
        AND expires_at>? AND NOT EXISTS(SELECT 1 FROM user) RETURNING id`).bind(
        id,
        email.split("@")[0],
        email,
        zone,
        current.hash,
        seconds(),
      ),
      env.DB.prepare(`INSERT INTO account(id,account_id,provider_id,user_id,password,updated_at)
        SELECT ?,id,'credential',id,?,? FROM user WHERE id=?`).bind(crypto.randomUUID(), hash, now(), id),
      env.DB.prepare(
        "UPDATE owner_setup SET code_hash='',used_at=0 WHERE id=1 AND EXISTS(SELECT 1 FROM account WHERE user_id=?)",
      ).bind(id),
    ]);
    if (!created?.results.length) return reply(410);
    await initializeOwner(id, zone);
  } else {
    const { account, user, session, verification } = schema;
    const owner = await db.select({ id: user.id, email: user.email }).from(user).get();
    if (!owner) return reply(410);
    const mine = and(eq(account.userId, owner.id), eq(account.providerId, "credential"));
    // Only this reset can have written this salted password hash.
    const changed = exists(
      db
        .select({ id: account.id })
        .from(account)
        .where(and(mine, eq(account.password, hash))),
    );
    const tries = await signInTriesId(owner.email, networkOf(request.headers));
    const [updated, ended] = await db.batch([
      db
        .update(account)
        .set({ password: hash, updatedAt: new Date(now()) })
        .where(and(mine, exists(db.select({ id: setup.id }).from(setup).where(active()))))
        .returning({ id: account.id }),
      db
        .delete(session)
        .where(and(eq(session.userId, owner.id), changed))
        .returning({ id: session.id }),
      db.update(setup).set({ hash: "" }).where(changed),
      db.delete(verification).where(and(eq(verification.identifier, resetLinksId(owner.id)), changed)),
      db.delete(verification).where(and(eq(verification.id, tries), changed)),
      ...endAgentAccess(owner.id, changed),
    ]);
    if (!updated.length) return reply(410);
    await closeSockets(
      owner.id,
      ended.map((row) => row.id),
    );
  }
  return reply(200, { ok: true });
}

export async function pendingSetup(request: Request): Promise<Response> {
  const refused = () => new Response(null, { status: 403 });
  if (request.method !== "GET" || new URL(request.url).pathname !== "/api/health") return refused();
  if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
    const pair = new WebSocketPair();
    pair[1].accept();
    pair[1].close(1000);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  const callback = request.headers.get("Duckbot-Callback");
  if (callback !== null) return (await trustedCallback(callback)) ? new Response(null, { status: 204 }) : refused();
  return Response.json(await health(), { headers: { "cache-control": "no-store" } });
}
