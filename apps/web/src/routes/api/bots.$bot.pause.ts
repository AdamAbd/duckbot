import { PauseBotInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { pauseBot } from "#/server/team";

export const Route = createFileRoute("/api/bots/$bot/pause")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/pause", async (s) => {
          const input = await parseBody(request, PauseBotInput);
          if (input instanceof Response) return input;
          return json(await pauseBot(s.userId, params.bot, input.paused));
        }),
    },
  },
});
