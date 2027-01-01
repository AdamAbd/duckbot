import { createFileRoute } from "@tanstack/react-router";
import { chatJson, preflight, withUser } from "#/server/http";
import { channelStub, findChannel } from "#/server/surfaces";

export const Route = createFileRoute("/api/channels/$channel/threads/$thread")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/channels/:channel/threads/:thread", async (s) => {
          const channel = await findChannel(s.userId, params.channel);
          return chatJson(await (await channelStub(s.userId, channel.id)).getThread(params.thread));
        }),
    },
  },
});
