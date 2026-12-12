import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/mcp/$id/refresh")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/mcp/:id/refresh", async (s) =>
          json(await (await hubStub(s.userId)).refreshCustomMcpServer(params.id)),
        ),
    },
  },
});
