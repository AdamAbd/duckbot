import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { channelStub, findChannel } from "#/server/surfaces";

export const Route = createFileRoute("/api/channels/$channel/state")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/channels/:channel/state", async (s) => {
          const channel = await findChannel(s.userId, params.channel);
          return json(await (await channelStub(s.userId, channel.id)).getState());
        }),
    },
  },
});
