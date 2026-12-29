import { createFileRoute } from "@tanstack/react-router";
import { appsResponse } from "#/server/apps";
import { forEachBot, hubStub } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

/** Sync from Composio. The first connected App moves new Bots out of the read-only first look. */
export const Route = createFileRoute("/api/apps/refresh")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) =>
        withUser(request, "/api/apps/refresh", async (s) => {
          const hub = await hubStub(s.userId);
          const { newlyConnected, notAdded } = await hub.refreshApps();
          if (newlyConnected.length > 0) await forEachBot(s.userId, (stub) => stub.elevateFromReadOnly());
          return json({ ...(await appsResponse(s.userId)), notAdded });
        }),
    },
  },
});
