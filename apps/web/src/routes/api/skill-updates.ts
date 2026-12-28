import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { listSkillUpdates } from "#/server/skills";

/** Not below `/api/skills/`: a Skill can have the name `updates`. */
export const Route = createFileRoute("/api/skill-updates")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/skill-updates", async (s) => json(await listSkillUpdates(s.userId))),
    },
  },
});
