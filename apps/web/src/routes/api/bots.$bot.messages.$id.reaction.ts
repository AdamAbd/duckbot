import { SetReactionInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/messages/$id/reaction")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PUT: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/messages/:id/reaction", async (s) => {
          const input = await parseBody(request, SetReactionInput);
          if (input instanceof Response) return input;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.setReaction(params.id, input));
        }),
    },
  },
});
