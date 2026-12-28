import { AddMcpServerInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { mcpSignInStart } from "#/server/mcp-sign-in";

export const Route = createFileRoute("/api/mcp")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/mcp", async (s) => json(await (await hubStub(s.userId)).listCustomMcpServers())),
      POST: ({ request }) =>
        withUser(request, "/api/mcp", async (s) => {
          const input = await parseBody(request, AddMcpServerInput);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).addCustomMcpServer(input, mcpSignInStart(s)), 201);
        }),
    },
  },
});
