import { createFileRoute } from "@tanstack/react-router";
import { revokeAgent } from "#/server/control-plane";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/control-plane/agents/$clientId")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      // Remove an agent: consent and tokens are deleted; `/mcp` refuses it at once.
      DELETE: ({ request, params }) =>
        withUser(request, "/api/control-plane/agents/:clientId", async (s) => {
          await revokeAgent(s.userId, params.clientId);
          return json({ ok: true });
        }),
    },
  },
});
