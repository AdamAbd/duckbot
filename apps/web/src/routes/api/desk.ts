import { DeskQuery } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { findBot, hubStub } from "#/server/bots";
import { json, parseQuery, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/desk")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/desk", async (s) => {
          const query = parseQuery(request, DeskQuery);
          if (query instanceof Response) return query;
          const botId = query.bot ? (await findBot(s.userId, query.bot)).id : undefined;
          return json(
            await (
              await hubStub(s.userId)
            ).listDesk({ bot: botId, type: query.type }, query.desktop ? s.sessionId : undefined),
          );
        }),
    },
  },
});
