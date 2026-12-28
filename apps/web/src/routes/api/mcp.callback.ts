import { createFileRoute } from "@tanstack/react-router";
import { getSession } from "#/server/auth";
import { hubStub } from "#/server/bots";
import { mcpCallback } from "#/server/mcp-sign-in";

/** The authorization server of an MCP server returns here, in the browser of the User. */
export const Route = createFileRoute("/api/mcp/callback")({
  server: {
    handlers: {
      GET: ({ request }) =>
        mcpCallback(request, {
          session: () => getSession(request.headers),
          finish: async (userId, answer, sessionId) => (await hubStub(userId)).finishMcpSignIn(answer, sessionId),
        }),
    },
  },
});
