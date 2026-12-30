import { InstallSkillInput, SharedSkill } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub, botBySlug } from "#/server/bots";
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
          if (input.copyBot) {
            const { stub } = await botBySlug(s.userId, input.copyBot);
            const pending = (await stub.getSettings()).copy?.skills.find((skill) => skill.slug === payload.review.slug);
            const review = SharedSkill.safeParse(payload.review);
            if (
              !pending ||
              !review.success ||
              pending.repo !== review.data.repo ||
              pending.path !== review.data.path ||
              pending.source !== review.data.source ||
              pending.commitSha !== review.data.commitSha
            )
              return apiError("conflict", "Check the source of this Skill again.");
            const skill = await installSkill(s.userId, payload, false, true);
            if (!skill) return apiError("conflict", "You already have another version of this Skill.");
            await stub.allowCopiedSkill(review.data);
            return json(skill, 201);
          }
          const skill = await installSkill(s.userId, payload, input.confirmSourceChange);
          return skill
            ? json(skill, 201)
            : apiError("conflict", "This Skill changed after the review. Review it again.");
        }),
    },
  },
});
