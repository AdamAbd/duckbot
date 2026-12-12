import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { revokeReport } from "#/server/surfaces";

export const Route = createFileRoute("/api/reports/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/reports/:id", async (s) => {
          return json(await revokeReport(s.userId, params.id));
        }),
    },
  },
});
