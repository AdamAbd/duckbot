import type { LoggedInDevice, NameDeviceInput } from "@duckbot/domain";
import type { z } from "zod";
import { logEvent } from "@duckbot/harness";
import { and, desc, eq, gt, ne, or } from "drizzle-orm";
import type { SessionInfo } from "./auth";
import { db, schema } from "./db";
import { appOfUserAgent, nameOfApp } from "./device-names";
import { closeSockets } from "./session-sockets";

/**
 * `Where you're logged in` (docs/roadmap/phase-3-account.md): the sessions of one User, without their tokens. Each
 * statement has the ID of the User from the session of the request.
 */

type Session = Pick<SessionInfo, "userId" | "sessionId">;
const { session } = schema;

/** This device first, then the last used one. */
export async function listDevices({ userId, sessionId }: Session): Promise<LoggedInDevice[]> {
  const rows = await db
    .select({
      id: session.id,
      app: session.app,
      deviceName: session.deviceName,
      userAgent: session.userAgent,
      appSessionId: session.appSessionId,
      updatedAt: session.updatedAt,
    })
    .from(session)
    .where(and(eq(session.userId, userId), gt(session.expiresAt, new Date())))
    .orderBy(desc(session.updatedAt), session.id);
  const live = new Set(rows.map((row) => row.id));
  return (
    rows
      // The browser that only signed in an app is not a second device. It ends together with the app.
      .filter((row) => row.id === sessionId || !row.appSessionId || !live.has(row.appSessionId))
      .map((row) => {
        const userAgent = row.userAgent ?? "";
        const app = row.app ?? appOfUserAgent(userAgent);
        return {
          id: row.id,
          name: row.deviceName || nameOfApp(app, userAgent),
          app,
          lastUsedAt: row.updatedAt.toISOString(),
          current: row.id === sessionId,
        };
      })
      .sort((a, b) => Number(b.current) - Number(a.current))
  );
}

/** Ends one other session, or all other sessions. A session that is gone already is also logged out. */
export async function logOutDevices({ userId, sessionId }: Session, id?: string): Promise<void> {
  const ended = await db
    .delete(session)
    .where(
      and(
        eq(session.userId, userId),
        ne(session.id, sessionId),
        id === undefined ? undefined : or(eq(session.id, id), eq(session.appSessionId, id)),
      ),
    )
    .returning({ id: session.id });
  await closeSockets(
    userId,
    ended.map((row) => row.id),
  );
  logEvent("info", "auth.devices_logged_out", { userId, count: ended.length });
}

export async function nameDevice(
  { userId, sessionId }: Session,
  { app, name }: z.output<typeof NameDeviceInput>,
): Promise<void> {
  await db
    .update(session)
    .set({ app, deviceName: name || null })
    .where(and(eq(session.id, sessionId), eq(session.userId, userId)));
}
