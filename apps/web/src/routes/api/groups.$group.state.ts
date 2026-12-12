import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { findGroup, groupStub } from "#/server/surfaces";

export const Route = createFileRoute("/api/groups/$group/state")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/groups/:group/state", async (s) => {
          const group = await findGroup(s.userId, params.group);
          return json(await (await groupStub(s.userId, group.id)).getState());
        }),
    },
  },
});
