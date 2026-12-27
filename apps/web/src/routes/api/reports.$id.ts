import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { findReport, revokeReport } from "#/server/surfaces";

export const Route = createFileRoute("/api/reports/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/reports/:id", async (s) => json(await findReport(s.userId, params.id))),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/reports/:id", async (s) => {
          return json(await revokeReport(s.userId, params.id));
        }),
    },
  },
});
