import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/routines/$id/run")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/routines/:id/run", async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.runRoutineNow(params.id));
        }),
    },
  },
});
