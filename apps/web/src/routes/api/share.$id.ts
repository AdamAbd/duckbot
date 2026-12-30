import { createFileRoute } from "@tanstack/react-router";
import { preflight, withUser } from "#/server/http";
import { readShare } from "#/server/sharing";

export const Route = createFileRoute("/api/share/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) => withUser(request, "/api/share/:id", () => readShare(params.id)),
    },
  },
});
