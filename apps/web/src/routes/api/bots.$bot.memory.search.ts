import { createFileRoute } from "@tanstack/react-router";
import { LongTermQuery } from "@duckbot/data";
import { botBySlug } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/memory/search")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/memory/search", async (s) => {
          const query = await parseBody(request, LongTermQuery);
          if (query instanceof Response) return query;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.listLongTerm(query.q));
        }),
    },
  },
});
