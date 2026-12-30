import { CatalogChange, SkillReviewInput } from "@duckbot/domain";
import { buildSkillReview } from "@duckbot/harness";
import { createFileRoute } from "@tanstack/react-router";
import { isOwner } from "#/server/admin";
import { compareSkill } from "#/server/skill-comparison";
import { env } from "#/server/env";
import { apiError, json, parseBody, preflight, withUser } from "#/server/http";
import { adminSkills, createDraft, hideSkill, publishSkill, saveSkill, stopSkill } from "#/server/skill-catalog";

async function change(input: CatalogChange) {
  switch (input.action) {
    case "create": {
      const { repo, path, commitSha } = input;
      const pin = SkillReviewInput.safeParse({
        source: "github",
        repo,
        path,
        ref: commitSha,
        expectedCommit: commitSha,
      });
      if (!pin.success) return null;
      const { review } = await buildSkillReview(pin.data, {
        exactPath: true,
        apiUrl: env.GITHUB_API_URL || undefined,
        rawUrl: env.GITHUB_RAW_URL || undefined,
      });
      return createDraft(review);
    }
    case "save":
      return saveSkill(input.id, input.revision, input.fields);
    case "stop":
      return stopSkill(input.id, input.revision, input.reason);
    case "hide":
      return hideSkill(input.id, input.revision);
    case "publish":
      return publishSkill(input.id, input.revision);
  }
}

function handle({ request }: { request: Request }) {
  return withUser(request, "/api/admin/skills", async (session) => {
    if (!isOwner(session.userId)) return apiError("not_found", "Not found");
    if (request.method === "POST") {
      const input = await parseBody(request, CatalogChange);
      if (input instanceof Response) return input;
      const updated = await change(input);
      if (!updated)
        return apiError("conflict", "Check the latest version and its safety checks. Open the Skill again.");
      return json(updated);
    }
    const params = new URL(request.url).searchParams;
    const compare = params.get("compare");
    const response = json(compare === null ? await adminSkills() : await compareSkill(compare, params.get("target")));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  });
}
export const Route = createFileRoute("/api/admin/skills")({
  server: { handlers: { OPTIONS: () => preflight(), GET: handle, POST: handle } },
});
