import { ConfirmMcpToolsInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/mcp/$id/tools")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PUT: ({ request, params }) =>
        withUser(request, "/api/mcp/:id/tools", async (s) => {
          const input = await parseBody(request, ConfirmMcpToolsInput);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).confirmCustomMcpTools(params.id, input));
        }),
    },
  },
});
