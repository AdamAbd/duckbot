import { PostThreadInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { channelStub, findChannel } from "#/server/surfaces";

export const Route = createFileRoute("/api/channels/$channel/threads")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/channels/:channel/threads", async (s) => {
          const input = await parseBody(request, PostThreadInput);
          if (input instanceof Response) return input;
          const channel = await findChannel(s.userId, params.channel);
          return json(await (await channelStub(s.userId, channel.id)).postThread(input), 201);
        }),
    },
  },
});
