import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { apiError, json, preflight, withUser } from "#/server/http";

const TOOLKIT = /^[a-z0-9_-]{1,64}$/;

export const Route = createFileRoute("/api/apps/$toolkit")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/apps/:toolkit", async (s) => {
          if (!TOOLKIT.test(params.toolkit)) return apiError("bad_request", "Unknown App");
          const app = await (await hubStub(s.userId)).appDetails(params.toolkit);
          return app ? json(app) : apiError("not_found", "Duck Bot does not have this App");
        }),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/apps/:toolkit", async (s) => {
          if (!TOOLKIT.test(params.toolkit)) return apiError("bad_request", "Unknown App");
          const hub = await hubStub(s.userId);
          await hub.disconnectApp(params.toolkit);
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
