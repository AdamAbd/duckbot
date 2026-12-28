import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { groupState } from "#/server/surfaces";

export const Route = createFileRoute("/api/groups/$group/state")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/groups/:group/state", async (s) => json(await groupState(s.userId, params.group))),
    },
  },
});
