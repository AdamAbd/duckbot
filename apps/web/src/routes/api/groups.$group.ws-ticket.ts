import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { findGroup } from "#/server/surfaces";
import { issueWsTicket } from "#/server/ws";

export const Route = createFileRoute("/api/groups/$group/ws-ticket")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/groups/:group/ws-ticket", async (s) => {
          const group = await findGroup(s.userId, params.group);
          return json(await issueWsTicket(s, `group:${group.id}`));
        }),
    },
  },
});
