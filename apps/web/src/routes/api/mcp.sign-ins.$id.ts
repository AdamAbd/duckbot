import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/mcp/sign-ins/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/mcp/sign-ins/:id", async (s) =>
          json(await (await hubStub(s.userId)).mcpSignInStatus(params.id)),
        ),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/mcp/sign-ins/:id", async (s) => {
          await (await hubStub(s.userId)).cancelMcpSignIn(params.id);
          return json({ ok: true });
        }),
    },
  },
});
