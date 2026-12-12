import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/desk/$id/dismiss")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/desk/:id/dismiss", async (s) => {
          await (await hubStub(s.userId)).dismissDeskItem(params.id);
          return json({ ok: true });
        }),
    },
  },
});
