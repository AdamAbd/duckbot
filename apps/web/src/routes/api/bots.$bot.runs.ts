import { createFileRoute } from "@tanstack/react-router";
import { RunsQuery } from "@duckbot/data";
import { botBySlug } from "#/server/bots";
import { json, parseQuery, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/runs")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/runs", async (s) => {
          const query = parseQuery(request, RunsQuery);
          if (query instanceof Response) return query;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(
            await stub.listRuns({
              ...(query.routine ? { routineId: query.routine } : {}),
              ...(query.limit ? { limit: query.limit } : {}),
            }),
          );
        }),
    },
  },
});
