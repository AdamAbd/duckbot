import { createFileRoute } from "@tanstack/react-router";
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
          const { newlyConnected } = await hub.refreshApps();
          if (newlyConnected.length > 0) await forEachBot(s.userId, (stub) => stub.elevateFromReadOnly());
          const [configured, catalog, connections] = await Promise.all([
            hub.appsConfigured(),
            hub.appCatalog(),
            hub.listApps(),
          ]);
          return json({ configured, catalog, connections });
        }),
    },
  },
});
