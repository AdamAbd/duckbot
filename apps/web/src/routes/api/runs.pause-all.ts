import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { pauseAllRuns } from "#/server/pause-all";

/**
 * Kill switch. Stops every active turn and Run of every Bot of the User. M3 Runs (Computer,
 * Desktop) plug in through `BotAgent.pauseAll`, which owns all Runs of one Bot.
 */
export const Route = createFileRoute("/api/runs/pause-all")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) => withUser(request, "/api/runs/pause-all", async (s) => json(await pauseAllRuns(s.userId))),
    },
  },
});
