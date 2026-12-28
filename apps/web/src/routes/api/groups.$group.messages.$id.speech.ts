import { createFileRoute } from "@tanstack/react-router";
import { preflight, withUser } from "#/server/http";
import { readReplyOfBot } from "#/server/speech";
import { findGroup, groupStub } from "#/server/surfaces";

/** `Read aloud` (#216). The Bot that wrote the reply reads it. */
export const Route = createFileRoute("/api/groups/$group/messages/$id/speech")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/groups/:group/messages/:id/speech", async (s) => {
          const group = await findGroup(s.userId, params.group);
          return readReplyOfBot(s.userId, await (await groupStub(s.userId, group.id)).savedReply(params.id));
        }),
    },
  },
});
