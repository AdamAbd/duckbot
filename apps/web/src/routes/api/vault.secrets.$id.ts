import { DeleteSecretQuery } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { apiError, json, parseQuery, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/vault/secrets/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/vault/secrets/:id", async (s) => {
          const query = parseQuery(request, DeleteSecretQuery);
          if (query instanceof Response) return query;
          return (await (await hubStub(s.userId)).deleteSecret(params.id, query.keepValue === "1"))
            ? json({ ok: true })
            : apiError("not_found", "Not found");
        }),
    },
  },
});
