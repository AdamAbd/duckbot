import { createFileRoute } from "@tanstack/react-router";
import { chatJson, preflight, withUser } from "#/server/http";
import { channelState } from "#/server/surfaces";

export const Route = createFileRoute("/api/channels/$channel/state")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/channels/:channel/state", async (s) =>
          chatJson(await channelState(s.userId, params.channel)),
        ),
    },
  },
});
