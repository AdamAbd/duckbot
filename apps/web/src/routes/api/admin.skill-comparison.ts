import { createFileRoute } from "@tanstack/react-router";
import { isOwner } from "#/server/admin";
import { apiError, json, preflight, withUser } from "#/server/http";
import { compareSkill } from "#/server/skill-comparison";

export const Route = createFileRoute("/api/admin/skill-comparison")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/admin/skill-comparison", async (session) => {
          if (!isOwner(session.userId)) return apiError("not_found", "Not found");
          const params = new URL(request.url).searchParams;
          const compare = params.get("compare");
          if (!compare) return apiError("bad_request", "Select a Skill to compare.");
          const response = json(await compareSkill(compare, params.get("target")));
          response.headers.set("Cache-Control", "private, no-store");
          return response;
        }),
    },
  },
});
