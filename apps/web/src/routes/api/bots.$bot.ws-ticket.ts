import { createFileRoute } from "@tanstack/react-router";
import { findBot } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";
import { issueWsTicket } from "#/server/ws";

export const Route = createFileRoute("/api/bots/$bot/ws-ticket")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/ws-ticket", async (s) => {
          const bot = await findBot(s.userId, params.bot);
          return json(await issueWsTicket(s.userId, bot.id));
        }),
    },
  },
});
