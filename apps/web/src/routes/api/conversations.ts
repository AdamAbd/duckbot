import { createFileRoute } from "@tanstack/react-router";
import { listConversations } from "#/server/conversations";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/conversations")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/conversations", async (s) => json(await listConversations(s.userId))),
    },
  },
});
