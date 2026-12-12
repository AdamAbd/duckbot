import { SkillReviewInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { reviewSkill } from "#/server/skills";

export const Route = createFileRoute("/api/skills/review")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) =>
        withUser(request, "/api/skills/review", async (s) => {
          const input = await parseBody(request, SkillReviewInput);
          if (input instanceof Response) return input;
          return json(await reviewSkill(s.userId, input));
        }),
    },
  },
});
