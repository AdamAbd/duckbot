import { createFileRoute } from "@tanstack/react-router";
import { MissedRunAction } from "@duckbot/domain";
import { botBySlug } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/missed-runs/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/missed-runs/:id", async (s) => {
          const input = await parseBody(request, MissedRunAction);
          if (input instanceof Response) return input;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.resolveMissedRun(params.id, input.action));
        }),
    },
  },
});
