import { createFileRoute } from "@tanstack/react-router";
import { isOwner } from "#/server/admin";
import { adminAnalytics } from "#/server/admin-analytics";
import { env } from "#/server/env";
import { apiError, json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/admin/analytics/$period")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/admin/analytics/:period", async (session) => {
          if (!isOwner(session.userId)) return apiError("not_found", "Not found");
          const { period } = params;
          if (period !== "7" && period !== "30" && period !== "90")
            return apiError("bad_request", "Select 7, 30 or 90 days.");
          const response = json(await adminAnalytics(env.DB, Number(period) as 7 | 30 | 90));
          response.headers.set("Cache-Control", "private, no-store");
          return response;
        }),
    },
  },
});
