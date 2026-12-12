import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { apiError, json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/vault/secrets/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/vault/secrets/:id", async (s) =>
          (await (await hubStub(s.userId)).deleteSecret(params.id))
            ? json({ ok: true })
            : apiError("not_found", "Not found"),
        ),
    },
  },
});
