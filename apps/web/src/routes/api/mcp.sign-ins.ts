import { McpSignInCallback } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/mcp/sign-ins")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) =>
        withUser(request, "/api/mcp/sign-ins", async (s) => {
          const input = await parseBody(request, McpSignInCallback);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).finishMcpSignIn(input, s.sessionId));
        }),
    },
  },
});
