import { accountPictureId, ThemeChoice, UpdateAccountInput, type SendWith, type User } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { eq } from "drizzle-orm";
import { isOwner } from "#/server/admin";
import { accountDeletionOn } from "#/server/account-deletion";
import { advancedMode } from "#/server/advanced-mode";
import type { SessionInfo } from "#/server/auth";
import { forEachBot, hubStub, listBots } from "#/server/bots";
import { db, schema } from "#/server/db";
import { json, parseBody, preflight, withUser } from "#/server/http";

/** From D1, not the session cache: a change on one Surface shows on the others. */
interface Preferences {
  theme: string;
  sendWith: SendWith;
  advancedMode: boolean | null;
  image: string | null;
}

async function toUser(u: SessionInfo["user"], saved: Preferences | undefined): Promise<User> {
  const parsed = ThemeChoice.safeParse(saved?.theme ?? u.theme);
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    timezone: u.timezone ?? "UTC",
    theme: parsed.success ? parsed.data : "system",
    sendWith: saved?.sendWith ?? "enter",
    advancedMode: await advancedMode(u.id, saved?.advancedMode),
    picture: accountPictureId(saved?.image),
    createdAt: new Date(u.createdAt).toISOString(),
  };
}

export const Route = createFileRoute("/api/me")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      // Not a use: the browser page that only signs in an app also reads it.
      GET: ({ request }) =>
        withUser(
          request,
          "/api/me",
          async (s) => {
            const hub = await hubStub(s.userId);
            const [bots, state, row] = await Promise.all([
              listBots(s.userId),
              hub.onboardingState(),
              db
                .select({
                  theme: schema.user.theme,
                  sendWith: schema.user.sendWith,
                  advancedMode: schema.user.advancedMode,
                  image: schema.user.image,
                })
                .from(schema.user)
                .where(eq(schema.user.id, s.userId))
                .get(),
            ]);
            return json({
              user: await toUser(s.user, row),
              bots,
              hasModelKey: state.hasModelKey,
              onboardingDone: state.onboardingDone,
              ...(isOwner(s.userId) ? { canAdmin: true } : {}),
              canDeleteAccount: accountDeletionOn(),
            });
          },
          false,
        ),
      POST: ({ request }) =>
        withUser(request, "/api/me", async (s) => {
          await (await hubStub(s.userId)).userActivity("hourly");
          return json({ ok: true });
        }),
      PATCH: ({ request }) =>
        withUser(request, "/api/me", async (s) => {
          const input = await parseBody(request, UpdateAccountInput);
          if (input instanceof Response) return input;
          // The UserHub keeps its own copy for local days (Usage, Run budget, Routines).
          if (input.timezone) {
            const previous = s.user.timezone ?? "UTC";
            const hub = await hubStub(s.userId);
            await hub.setTimezone(input.timezone, true);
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
          return json(await toUser(row, row));
        }),
    },
  },
});
