import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

async function appsResponse(userId: string) {
  const hub = await hubStub(userId);
  const [configured, catalog, connections] = await Promise.all([
    hub.appsConfigured(),
    hub.appCatalog(),
    hub.listApps(),
  ]);
  return { configured, catalog, connections };
}

export const Route = createFileRoute("/api/apps")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) => withUser(request, "/api/apps", async (s) => json(await appsResponse(s.userId))),
    },
  },
});
