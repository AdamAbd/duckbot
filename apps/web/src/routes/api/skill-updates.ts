import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { listSkillUpdates } from "#/server/skills";

/** Only for installed apps from before `/api/skill-checks`. */
export const Route = createFileRoute("/api/skill-updates")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/skill-updates", async (s) => json(await listSkillUpdates(s.userId))),
    },
  },
});
