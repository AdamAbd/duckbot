import { createFileRoute } from "@tanstack/react-router";
import { ActivityQuery } from "@duckbot/domain";
import { botBySlug } from "#/server/bots";
import { json, parseQuery, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/memory/activity")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/memory/activity", async (s) => {
          const query = parseQuery(request, ActivityQuery);
          if (query instanceof Response) return query;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.activityLog(query));
        }),
    },
  },
});
