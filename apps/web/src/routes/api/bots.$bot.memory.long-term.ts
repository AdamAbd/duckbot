import { createFileRoute } from "@tanstack/react-router";
import { LongTermQuery } from "@duckbot/data";
import { MemoryContentInput } from "@duckbot/domain";
import { botBySlug } from "#/server/bots";
import { json, parseBody, parseQuery, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/memory/long-term")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/memory/long-term", async (s) => {
          const query = parseQuery(request, LongTermQuery);
          if (query instanceof Response) return query;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.listLongTerm(query.q));
        }),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/memory/long-term", async (s) => {
          const input = await parseBody(request, MemoryContentInput);
          if (input instanceof Response) return input;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.addLongTerm(input.content));
        }),
    },
  },
});
