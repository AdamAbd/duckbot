import { SkillReviewRequest } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { apiError, json, parseBody, preflight, readLimited, withUser } from "#/server/http";
import { removeSkill, reviewSkill } from "#/server/skills";

export const Route = createFileRoute("/api/skills/review")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) =>
        withUser(request, "/api/skills/review", async (s) => {
          const body = await readLimited(request, 2 * 1024 * 1024);
          if (!body) return apiError("bad_request", "Choose a Skill up to 1 MB.");
          const input = await parseBody(new Request(request.url, { method: "POST", body }), SkillReviewRequest);
          if (input instanceof Response) return input;
          return json(await reviewSkill(s.userId, input));
        }),
      // This route also gets the address of a Skill with the name `review` (`/api/skills/$slug`).
      DELETE: ({ request }) =>
        withUser(request, "/api/skills/:slug", async (s) =>
          (await removeSkill(s.userId, "review")) ? json({ ok: true }) : apiError("not_found", "Not found"),
        ),
    },
  },
});
