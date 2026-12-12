import { createFileRoute } from "@tanstack/react-router";
import { listAgents } from "#/server/control-plane";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/control-plane/agents")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      // Coding Agents with access through the MCP Control Plane (M7).
      GET: ({ request }) =>
        withUser(request, "/api/control-plane/agents", async (s) => json(await listAgents(s.userId))),
    },
  },
});
