import { createFileRoute } from "@tanstack/react-router";
import { appsResponse } from "#/server/apps";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/apps")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) => withUser(request, "/api/apps", async (s) => json(await appsResponse(s.userId))),
    },
  },
});
