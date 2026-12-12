import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { findChannel, issueSurfaceTicket } from "#/server/surfaces";

export const Route = createFileRoute("/api/channels/$channel/ws-ticket")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/channels/:channel/ws-ticket", async (s) => {
          const channel = await findChannel(s.userId, params.channel);
          return json(await issueSurfaceTicket(s.userId, "channel", channel.id));
        }),
    },
  },
});
