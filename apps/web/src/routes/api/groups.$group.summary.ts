import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { findGroup, groupStub } from "#/server/surfaces";

export const Route = createFileRoute("/api/groups/$group/summary")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/groups/:group/summary", async (s) => {
          const group = await findGroup(s.userId, params.group);
          return json(await (await groupStub(s.userId, group.id)).requestSummary());
        }),
    },
  },
});
