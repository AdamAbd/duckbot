import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { apiError, json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/vault/requests/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/vault/requests/:id", async (s) => {
          const req = await (await hubStub(s.userId)).getSecretRequest(params.id);
          return req ? json(req) : apiError("not_found", "Not found");
        }),
    },
  },
});
