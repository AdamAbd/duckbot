import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { checkSkills } from "#/server/skills";

/** Not below `/api/skills/`: a Skill can have the name `checks`. */
export const Route = createFileRoute("/api/skill-checks")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) => withUser(request, "/api/skill-checks", async (s) => json(await checkSkills(s.userId))),
    },
  },
});
