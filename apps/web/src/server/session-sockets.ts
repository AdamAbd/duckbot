import { errorFields, logEvent, SESSION_HEADER } from "@duckbot/harness";
import { and, eq, gt, isNull } from "drizzle-orm";
import { botStub, channelStub, groupStub } from "./bots";
import { db, schema } from "./db";

/**
 * A chat socket keeps no session: the server examines the session only when the socket opens. So the end of a session
 * must also close its sockets (docs/roadmap/phase-3-account.md, `Where you're logged in`). A Run continues. The socket
 * of a Desktop Pairing is not here: it has its own key.
 */

interface SocketHost {
  fetch(request: Request): Promise<Response>;
  closeSessions(sessionIds: string[]): Promise<void>;
}

/** False also in a stopped account (`Delete account`). */
export async function sessionAlive(userId: string, sessionId: string): Promise<boolean> {
  const { session, user } = schema;
  const row = await db
    .select({ id: session.id })
    .from(session)
    .innerJoin(user, and(eq(user.id, session.userId), isNull(user.deletionStartedAt)))
    .where(and(eq(session.id, sessionId), eq(session.userId, userId), gt(session.expiresAt, new Date())))
    .get();
  return row !== undefined;
}

/** Sends only the upgrade itself: no cookies or tickets reach the Durable Object. */
export async function openSocket(
  request: Request,
  session: { userId: string; sessionId: string },
  stub: SocketHost,
): Promise<Response> {
  const headers = new Headers({ upgrade: "websocket", [SESSION_HEADER]: session.sessionId });
  for (const h of [
    "sec-websocket-key",
    "sec-websocket-version",
    "sec-websocket-protocol",
    "sec-websocket-extensions",
  ]) {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  }
  const answer = await stub.fetch(new Request("https://duckbot.internal/ws", { headers }));
  // A log out between the check of the session and this line did not see the new socket.
  if (!(await sessionAlive(session.userId, session.sessionId))) await stub.closeSessions([session.sessionId]);
  return answer;
}

/** Call it after the rows of the sessions are gone. The log out is then done, so a failure here only goes to the log. */
export async function closeSockets(userId: string, sessionIds: string[]): Promise<void> {
  if (sessionIds.length === 0) return;
  try {
    const { bots, groups, channels } = schema;
    const [botRows, groupRows, channelRows] = await Promise.all([
      db.select({ id: bots.id }).from(bots).where(eq(bots.userId, userId)),
      db.select({ id: groups.id }).from(groups).where(eq(groups.userId, userId)),
      db.select({ id: channels.id }).from(channels).where(eq(channels.userId, userId)),
    ]);
    const hosts: Array<() => Promise<SocketHost>> = [
      ...botRows.map(
        ({ id }) =>
          () =>
            botStub(userId, id) as Promise<SocketHost>,
      ),
      ...groupRows.map(
        ({ id }) =>
          () =>
            groupStub(userId, id) as Promise<SocketHost>,
      ),
      ...channelRows.map(
        ({ id }) =>
          () =>
            channelStub(userId, id) as Promise<SocketHost>,
      ),
    ];
    await Promise.all(
      hosts.map(async (host) => {
        const close = async () => (await host()).closeSessions(sessionIds);
        await close()
          .catch(close)
          .catch((error: unknown) => logEvent("warn", "ws.close_failed", { userId, ...errorFields(error) }));
      }),
    );
  } catch (error) {
    logEvent("warn", "ws.close_failed", { userId, ...errorFields(error) });
  }
}
