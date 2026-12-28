import { McpSignInAgainInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { mcpSignInStart } from "#/server/mcp-sign-in";

export const Route = createFileRoute("/api/mcp/$id/sign-in")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/mcp/:id/sign-in", async (s) => {
          const input = await parseBody(request, McpSignInAgainInput);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).signInToMcpServer(params.id, input, mcpSignInStart(s)));
        }),
    },
  },
});
