import { ContinueRoundsInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { channelStub, findChannel } from "#/server/surfaces";

export const Route = createFileRoute("/api/channels/$channel/threads/$thread/continue")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/channels/:channel/threads/:thread/continue", async (s) => {
          const input = await parseBody(request, ContinueRoundsInput);
          if (input instanceof Response) return input;
          const channel = await findChannel(s.userId, params.channel);
          return json(await (await channelStub(s.userId, channel.id)).continueRounds(params.thread, input.rounds));
        }),
    },
  },
});
