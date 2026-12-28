import { SetReactionInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { findGroup, groupStub } from "#/server/surfaces";

export const Route = createFileRoute("/api/groups/$group/messages/$id/reaction")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PUT: ({ request, params }) =>
        withUser(request, "/api/groups/:group/messages/:id/reaction", async (s) => {
          const input = await parseBody(request, SetReactionInput);
          if (input instanceof Response) return input;
          const group = await findGroup(s.userId, params.group);
          return json(await (await groupStub(s.userId, group.id)).setReaction(params.id, input.emoji));
        }),
    },
  },
});
