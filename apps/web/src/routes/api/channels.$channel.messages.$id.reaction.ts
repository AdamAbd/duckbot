import { SetReactionInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { channelStub, findChannel } from "#/server/surfaces";

export const Route = createFileRoute("/api/channels/$channel/messages/$id/reaction")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PUT: ({ request, params }) =>
        withUser(request, "/api/channels/:channel/messages/:id/reaction", async (s) => {
          const input = await parseBody(request, SetReactionInput);
          if (input instanceof Response) return input;
          const channel = await findChannel(s.userId, params.channel);
          return json(await (await channelStub(s.userId, channel.id)).setReaction(params.id, input.emoji));
        }),
    },
  },
});
