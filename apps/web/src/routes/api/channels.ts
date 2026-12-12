import { CreateChannelInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { createChannel, listChannels } from "#/server/surfaces";

export const Route = createFileRoute("/api/channels")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) => withUser(request, "/api/channels", async (s) => json(await listChannels(s.userId))),
      POST: ({ request }) =>
        withUser(request, "/api/channels", async (s) => {
          const input = await parseBody(request, CreateChannelInput);
          if (input instanceof Response) return input;
          return json(await createChannel(s.userId, input), 201);
        }),
    },
  },
});
