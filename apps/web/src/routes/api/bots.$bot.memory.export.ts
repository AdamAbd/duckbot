import { createFileRoute } from "@tanstack/react-router";
import { ExportQuery } from "@duckbot/data";
import { botBySlug } from "#/server/bots";
import { json, parseQuery, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/memory/export")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/memory/export", async (s) => {
          const query = parseQuery(request, ExportQuery);
          if (query instanceof Response) return query;
          const { bot, stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.exportMemory(query.format, bot.slug));
        }),
    },
  },
});
