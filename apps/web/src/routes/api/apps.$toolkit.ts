import { createFileRoute } from "@tanstack/react-router";
import { appsResponse } from "#/server/apps";
import { hubStub } from "#/server/bots";
import { apiError, json, preflight, withUser } from "#/server/http";
import { keepComposioAppOff } from "#/server/mcp-app-bots";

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
          const app = (await hub.listApps()).find((a) => a.toolkit === params.toolkit);
          if (app) await keepComposioAppOff(s.userId, app);
          await hub.disconnectApp(params.toolkit);
          return json(await appsResponse(s.userId));
        }),
    },
  },
});
