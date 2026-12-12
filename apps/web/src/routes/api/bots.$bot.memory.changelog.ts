import { createFileRoute } from "@tanstack/react-router";
import { ChangelogQuery } from "@duckbot/data";
import { botBySlug } from "#/server/bots";
import { json, parseQuery, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/memory/changelog")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/memory/changelog", async (s) => {
          const query = parseQuery(request, ChangelogQuery);
          if (query instanceof Response) return query;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(
            await stub.memoryChangelog({
              ...(query.run ? { runId: query.run } : {}),
              ...(query.limit ? { limit: query.limit } : {}),
            }),
          );
        }),
    },
  },
});
