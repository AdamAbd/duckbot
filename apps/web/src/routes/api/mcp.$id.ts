import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { apiError, json, preflight, withUser } from "#/server/http";
import { keepNextAccountOff } from "#/server/app-account";

export const Route = createFileRoute("/api/mcp/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/mcp/:id", async (s) => {
          const hub = await hubStub(s.userId);
          const server = (await hub.listCustomMcpServers()).find((m) => m.id === params.id);
          if (server?.app && server.account) await keepNextAccountOff(s.userId, server.app, server.account.id);
          const removed = await hub.removeCustomMcpServer(params.id);
          return removed ? json({ ok: true }) : apiError("not_found", "Not found");
        }),
    },
  },
});
