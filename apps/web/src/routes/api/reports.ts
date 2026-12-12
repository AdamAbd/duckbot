import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { listReports } from "#/server/surfaces";

export const Route = createFileRoute("/api/reports")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) => withUser(request, "/api/reports", async (s) => json(await listReports(s.userId))),
    },
  },
});
