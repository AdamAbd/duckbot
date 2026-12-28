import { TurnsQuery } from "@duckbot/data";
import { DEFAULT_THREAD_ID } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { json, parseQuery, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/turns")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/turns", async (s) => {
          const query = parseQuery(request, TurnsQuery);
          if (query instanceof Response) return query;
          const { stub } = await botBySlug(s.userId, params.bot);
          if (query.run) return json(await stub.listRunTurns(query.run));
          return json(await stub.listTurns(query.thread ?? DEFAULT_THREAD_ID));
        }),
    },
  },
});
