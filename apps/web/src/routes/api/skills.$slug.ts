import { createFileRoute } from "@tanstack/react-router";
import { apiError, json, preflight, withUser } from "#/server/http";
import { removeSkill } from "#/server/skills";

export const Route = createFileRoute("/api/skills/$slug")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/skills/:slug", async (s) =>
          (await removeSkill(s.userId, params.slug)) ? json({ ok: true }) : apiError("not_found", "Not found"),
        ),
    },
  },
});
