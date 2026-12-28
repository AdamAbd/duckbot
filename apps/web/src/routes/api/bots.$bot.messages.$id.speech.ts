import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { preflight, withUser } from "#/server/http";
import { spokenReply } from "#/server/speech";

/** `Read aloud` (#216). The client sends the ID of a saved reply, never a text. */
export const Route = createFileRoute("/api/bots/$bot/messages/$id/speech")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/messages/:id/speech", async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          return spokenReply(await stub.readMessage(params.id));
        }),
    },
  },
});
