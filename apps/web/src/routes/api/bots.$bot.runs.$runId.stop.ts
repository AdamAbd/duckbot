import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/runs/$runId/stop")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/runs/:runId/stop", async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          return json({ stopped: await stub.stopRun(params.runId) });
        }),
    },
  },
});
