import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

/** Stop one Coding Agent Run (within 5 seconds). */
export const Route = createFileRoute("/api/bots/$bot/coding-runs/$id/stop")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/coding-runs/:id/stop", async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          return json({ stopped: await stub.stopCodingRun(params.id) });
        }),
    },
  },
});
