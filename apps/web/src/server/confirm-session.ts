import { and, eq } from "drizzle-orm";
import { db, schema } from "./db";

/** This session counts as a new sign-in from now. */
export async function confirmSession(session: { userId: string; sessionId: string }): Promise<void> {
  await db
    .update(schema.session)
    .set({ createdAt: new Date() })
    .where(and(eq(schema.session.id, session.sessionId), eq(schema.session.userId, session.userId)));
}
