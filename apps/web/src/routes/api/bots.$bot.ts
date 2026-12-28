import { DeleteBotQuery } from "@duckbot/data";
import { UpdateBotInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { findBot } from "#/server/bots";
import { json, parseBody, parseQuery, preflight, withUser } from "#/server/http";
import { deleteBot, updateBot } from "#/server/team";

export const Route = createFileRoute("/api/bots/$bot")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot", async (s) => json(await findBot(s.userId, params.bot))),
      PATCH: ({ request, params }) =>
        withUser(request, "/api/bots/:bot", async (s) => {
          const input = await parseBody(request, UpdateBotInput);
          if (input instanceof Response) return input;
          return json(await updateBot(s.userId, params.bot, input));
        }),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/bots/:bot", async (s) => {
          const query = parseQuery(request, DeleteBotQuery);
          if (query instanceof Response) return query;
          const deletion = await deleteBot(s.userId, params.bot, query.id);
          return json(deletion, deletion.status === "deleted" ? 200 : 202);
        }),
    },
  },
});
