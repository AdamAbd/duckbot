import type { LoggedInDevice, NameDeviceInput, NotificationDevice } from "@duckbot/domain";
import type { z } from "zod";
import { logEvent } from "@duckbot/harness";
import { and, desc, eq, gt, ne, or } from "drizzle-orm";
import type { SessionInfo } from "./auth";
import { hubStub } from "./bots";
import { db, schema } from "./db";
import { appOfUserAgent, nameOfApp } from "./device-names";
import { closeSockets } from "./session-sockets";

/**
 * `Where you're logged in` (docs/roadmap/phase-3-account.md): the sessions of one User, without their tokens. Each
 * statement has the ID of the User from the session of the request.
 */

type Session = Pick<SessionInfo, "userId" | "sessionId">;
const { session } = schema;

const columns = {
  id: session.id,
  app: session.app,
  deviceName: session.deviceName,
  userAgent: session.userAgent,
  appSessionId: session.appSessionId,
  updatedAt: session.updatedAt,
};
function appAndName(row: Pick<typeof session.$inferSelect, "app" | "deviceName" | "userAgent">) {
  const userAgent = row.userAgent ?? "";
  const app = row.app ?? appOfUserAgent(userAgent);
  return { app, name: row.deviceName || nameOfApp(app, userAgent) };
}

/** This device first, then the last used one. */
export async function listDevices({ userId, sessionId }: Session): Promise<LoggedInDevice[]> {
  const rows = await db
    .select(columns)
    .from(session)
    .where(and(eq(session.userId, userId), gt(session.expiresAt, new Date())))
    .orderBy(desc(session.updatedAt), session.id);
  const live = new Set(rows.map((row) => row.id));
  return (
    rows
      // The browser that only signed in an app is not a second device. It ends together with the app.
      .filter((row) => row.id === sessionId || !row.appSessionId || !live.has(row.appSessionId))
      .map((row) => ({
        id: row.id,
        ...appAndName(row),
        lastUsedAt: row.updatedAt.toISOString(),
        current: row.id === sessionId,
      }))
      .sort((a, b) => Number(b.current) - Number(a.current))
  );
}

/**
 * `Devices` in Settings > Notifications, in the same order. The `UserHub` has the devices and D1 has their names. A
 * device also gets notifications after its session expired, so it is in this list and not in `listDevices`.
 */
export async function listNotificationDevices({ userId, sessionId }: Session): Promise<NotificationDevice[]> {
  const [saved, sessions] = await Promise.all([
    hubStub(userId).then((hub) => hub.notificationDevices()),
    db.select(columns).from(session).where(eq(session.userId, userId)).orderBy(desc(session.updatedAt), session.id),
  ]);
  const order = new Map(sessions.map((row, index) => [row.id, index]));
  const place = (id: string | null) => (id === sessionId ? -1 : (order.get(id ?? "") ?? sessions.length));
  return [...saved]
    .sort((a, b) => place(a.sessionId) - place(b.sessionId))
    .map(({ id, app, state, sessionId: owner }) => {
      const row = sessions[order.get(owner ?? "") ?? -1];
      // A Desktop says what it is. Its sign-in can look like the one of a browser.
      const known = row && appAndName(app === "desktop" ? { ...row, app } : row);
      return { id, state, ...(known ?? { app, name: nameOfApp(app, "") }), current: owner === sessionId };
    });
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
