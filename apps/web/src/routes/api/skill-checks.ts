import { SkillReviewInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { checkSkills, repositorySkills } from "#/server/skills";

/** Not below `/api/skills/`: a Skill can have the name `checks`. */
export const Route = createFileRoute("/api/skill-checks")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) =>
        withUser(request, "/api/skill-checks", async () => {
          const input = await parseBody(request, SkillReviewInput);
          if (input instanceof Response) return input;
          return json(await repositorySkills(input));
        }),
      GET: ({ request }) => withUser(request, "/api/skill-checks", async (s) => json(await checkSkills(s.userId))),
    },
  },
});
