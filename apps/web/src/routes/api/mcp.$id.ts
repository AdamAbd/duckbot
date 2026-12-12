import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { apiError, json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/mcp/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/mcp/:id", async (s) => {
          const removed = await (await hubStub(s.userId)).removeCustomMcpServer(params.id);
          return removed ? json({ ok: true }) : apiError("not_found", "Not found");
        }),
    },
  },
});
