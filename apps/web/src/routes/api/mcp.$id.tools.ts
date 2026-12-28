import { ConfirmMcpToolsInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { forEachBot, hubStub } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { hasConfirmedTool, keepAppOff } from "#/server/mcp-app-bots";

export const Route = createFileRoute("/api/mcp/$id/tools")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PUT: ({ request, params }) =>
        withUser(request, "/api/mcp/:id/tools", async (s) => {
          const input = await parseBody(request, ConfirmMcpToolsInput);
          if (input instanceof Response) return input;
          const hub = await hubStub(s.userId);
          const before = (await hub.listCustomMcpServers()).find((m) => m.id === params.id);
          const isFirst = before?.app && !hasConfirmedTool(before);
          if (isFirst) await keepAppOff(s.userId, before);
          const server = await hub.confirmCustomMcpTools(params.id, input);
          // The first tools of a catalog App move new Bots out of the read-only first look, as with Composio.
          if (isFirst && hasConfirmedTool(server)) await forEachBot(s.userId, (stub) => stub.elevateFromReadOnly());
          return json(server);
        }),
    },
  },
});
