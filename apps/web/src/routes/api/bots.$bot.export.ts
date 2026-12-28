import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/export")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/export", async (s) => {
          const { bot, stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.exportBot(bot.slug));
        }),
    },
  },
});
