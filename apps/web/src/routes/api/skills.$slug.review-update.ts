import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { reviewSkillUpdate } from "#/server/skills";

export const Route = createFileRoute("/api/skills/$slug/review-update")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/skills/:slug/review-update", async (s) =>
          json(await reviewSkillUpdate(s.userId, params.slug)),
        ),
    },
  },
});
