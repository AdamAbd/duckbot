import { API } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { publishedBots } from "#/server/ready-bots";
import { addReadyBot } from "#/server/sharing";

export const Route = createFileRoute("/api/ready-bots")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, API.readyBots.path, async () => {
          const response = json(await publishedBots());
          response.headers.set("Cache-Control", "private, no-store");
          return response;
        }),
      POST: ({ request }) =>
        withUser(request, API.addReadyBot.path, async ({ userId }) => {
          const input = await parseBody(request, API.addReadyBot.body);
          if (input instanceof Response) return input;
          return addReadyBot(userId, input);
        }),
    },
  },
});
