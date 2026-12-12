import { UpdateChannelInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { deleteChannel, findChannel, updateChannel } from "#/server/surfaces";

export const Route = createFileRoute("/api/channels/$channel")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/channels/:channel", async (s) => json(await findChannel(s.userId, params.channel))),
      PATCH: ({ request, params }) =>
        withUser(request, "/api/channels/:channel", async (s) => {
          const input = await parseBody(request, UpdateChannelInput);
          if (input instanceof Response) return input;
          return json(await updateChannel(s.userId, params.channel, input));
        }),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/channels/:channel", async (s) => {
          await deleteChannel(s.userId, params.channel);
          return json({ ok: true });
        }),
    },
  },
});
