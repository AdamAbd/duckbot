import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { findChannel } from "#/server/surfaces";
import { issueWsTicket } from "#/server/ws";

export const Route = createFileRoute("/api/channels/$channel/ws-ticket")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/channels/:channel/ws-ticket", async (s) => {
          const channel = await findChannel(s.userId, params.channel);
          return json(await issueWsTicket(s, `channel:${channel.id}`));
        }),
    },
  },
});
