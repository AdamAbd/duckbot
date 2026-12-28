import { createFileRoute } from "@tanstack/react-router";
import { preflight, withUser } from "#/server/http";
import { readReplyOfBot } from "#/server/speech";
import { channelStub, findChannel } from "#/server/surfaces";

/** `Read aloud` (#216). The Bot that wrote the reply reads it. */
export const Route = createFileRoute("/api/channels/$channel/messages/$id/speech")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/channels/:channel/messages/:id/speech", async (s) => {
          const channel = await findChannel(s.userId, params.channel);
          return readReplyOfBot(s.userId, await (await channelStub(s.userId, channel.id)).savedReply(params.id));
        }),
    },
  },
});
