import { InstallSkillInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { apiError, json, parseBody, preflight, withUser } from "#/server/http";
import { installSkill, listSkills } from "#/server/skills";

export const Route = createFileRoute("/api/skills")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) => withUser(request, "/api/skills", async (s) => json(await listSkills(s.userId))),
      // Installs exactly the files of an unexpired review (taken once from the UserHub).
      POST: ({ request }) =>
        withUser(request, "/api/skills", async (s) => {
          const input = await parseBody(request, InstallSkillInput);
          if (input instanceof Response) return input;
          const payload = await (await hubStub(s.userId)).takeSkillReview(input.reviewId);
          if (!payload) return apiError("not_found", "This review expired. Review the Skill again.");
          return json(await installSkill(s.userId, payload), 201);
        }),
    },
  },
});
