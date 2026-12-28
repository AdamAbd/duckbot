import { ThemeChoice, UpdateAccountInput, type User } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { eq } from "drizzle-orm";
import type { SessionInfo } from "#/server/auth";
import { forEachBot, hubStub, listBots } from "#/server/bots";
import { db, schema } from "#/server/db";
import { json, parseBody, preflight, withUser } from "#/server/http";

function toUser(u: SessionInfo["user"], theme?: string | null): User {
  const parsed = ThemeChoice.safeParse(theme ?? u.theme);
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    timezone: u.timezone ?? "UTC",
    theme: parsed.success ? parsed.data : "system",
    createdAt: new Date(u.createdAt).toISOString(),
  };
}

export const Route = createFileRoute("/api/me")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/me", async (s) => {
          const hub = await hubStub(s.userId);
          const [bots, state, row] = await Promise.all([
            listBots(s.userId),
            hub.onboardingState(),
            // Theme from D1, not the session cache: a change on one Surface shows on the others.
            db.select({ theme: schema.user.theme }).from(schema.user).where(eq(schema.user.id, s.userId)).get(),
          ]);
          return json({ user: toUser(s.user, row?.theme), bots, hasModelKey: state.hasModelKey });
        }),
      PATCH: ({ request }) =>
        withUser(request, "/api/me", async (s) => {
          const input = await parseBody(request, UpdateAccountInput);
          if (input instanceof Response) return input;
          // The UserHub keeps its own copy for local days (Usage, Run budget, Routines).
          if (input.timezone) {
            const previous = s.user.timezone ?? "UTC";
            const hub = await hubStub(s.userId);
            await hub.setTimezone(input.timezone);
            // Heartbeat, Dreaming, and Routines in the old zone move to local times of the new one.
            try {
              await forEachBot(s.userId, (stub) => Promise.resolve(stub.onTimezoneChanged(previous, input.timezone!)));
            } catch (error) {
              await hub.setTimezone(previous);
              throw error;
            }
          }
          // Last: after a failure above, the old zone stays here and `Try again` moves every Routine.
          const row = await db
            .update(schema.user)
            .set({ ...input, updatedAt: new Date() })
            .where(eq(schema.user.id, s.userId))
            .returning()
            .get();
          return json(toUser(row, row.theme));
        }),
    },
  },
});
