import { InstallSource, CatalogChange, SkillReviewInput } from "@duckbot/domain";
import { buildSkillReview } from "@duckbot/harness";
import { createFileRoute } from "@tanstack/react-router";
import { isOwner } from "#/server/admin";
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
    if (request.method === "PATCH") {
      const source = await parseBody(request, InstallSource);
      if (source instanceof Response) return source;
      await env.DB.prepare(
        "INSERT INTO catalog_settings(id,counted) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET counted=excluded.counted",
      )
        .bind(Number(source.counted))
        .run();
      return json(source);
    }
    if (request.method === "POST") {
      const input = await parseBody(request, CatalogChange);
      if (input instanceof Response) return input;
      const updated = await change(input);
      if (!updated)
        return apiError("conflict", "Check the latest version and its safety checks. Open the Skill again.");
      return json(updated);
    }
    const response = json(await adminSkills());
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  });
}
export const Route = createFileRoute("/api/admin/skills")({
  server: { handlers: { OPTIONS: () => preflight(), GET: handle, POST: handle, PATCH: handle } },
});
