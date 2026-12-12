import { createFileRoute } from "@tanstack/react-router";
import { forEachBot } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

/**
 * Kill switch. Stops every active turn and Run of every Bot of the User. M3 Runs (Computer,
 * Desktop) plug in through `BotAgent.pauseAll`, which owns all Runs of one Bot.
 */
export const Route = createFileRoute("/api/runs/pause-all")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) =>
        withUser(request, "/api/runs/pause-all", async (s) => {
          const results = await forEachBot(s.userId, (stub) => stub.pauseAll());
          return json({ stopped: results.reduce((n, r) => n + r.stopped, 0) });
        }),
    },
  },
});
