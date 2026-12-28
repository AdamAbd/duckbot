import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { readSkillFile } from "#/server/skills";

/** A Skill file is outside text, so it goes out only inside JSON and never as a page. */
export const Route = createFileRoute("/api/skills/$slug/file")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/skills/:slug/file", async (s) =>
          json(await readSkillFile(s.userId, params.slug, new URL(request.url).searchParams.get("path") ?? "")),
        ),
    },
  },
});
