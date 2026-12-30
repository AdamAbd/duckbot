import { createFileRoute } from "@tanstack/react-router";
import { CodingRunsQuery, StartCodingRunInput } from "@duckbot/domain";
import { botBySlug } from "#/server/bots";
import { json, parseBody, parseQuery, preflight, withUser } from "#/server/http";

/** Coding Agent Runs of a Bot (Desktop or Computer). */
export const Route = createFileRoute("/api/bots/$bot/coding-runs")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/coding-runs", async (s) => {
          const query = parseQuery(request, CodingRunsQuery);
          if (query instanceof Response) return query;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json({
            runs: await stub.listCodingRuns(query.active ? "active" : (query.limit ?? 50), query.computerId),
          });
        }),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/coding-runs", async (s) => {
          const input = await parseBody(request, StartCodingRunInput);
          if (input instanceof Response) return input;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.startCodingRun(input), 201);
        }),
    },
  },
});
