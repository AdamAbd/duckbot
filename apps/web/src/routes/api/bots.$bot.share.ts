import { API, ShareInput } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { parseBody, preflight, withUser } from "#/server/http";
import { copyUpdate, changeShare, getShare } from "#/server/sharing";

export const Route = createFileRoute("/api/bots/$bot/share")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) => withUser(request, "/api/bots/:bot/share", (s) => getShare(s.userId, params.bot)),
      PATCH: ({ request, params }) =>
        withUser(request, API.copyUpdate.path, async (s) => {
          const input = await parseBody(request, API.copyUpdate.body);
          return input instanceof Response ? input : copyUpdate(s.userId, params.bot, input);
        }),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/share", async (s) => {
          const input = await parseBody(request, ShareInput);
          return input instanceof Response ? input : changeShare(s.userId, params.bot, input);
        }),
    },
  },
});
