import { NewBotInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { listBots } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { createBot } from "#/server/team";

export const Route = createFileRoute("/api/bots")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) => withUser(request, "/api/bots", async (s) => json(await listBots(s.userId))),
      POST: ({ request }) =>
        withUser(request, "/api/bots", async (s) => {
          const input = await parseBody(request, NewBotInput);
          if (input instanceof Response) return input;
          return json(await createBot(s.userId, input), 201);
        }),
    },
  },
});
