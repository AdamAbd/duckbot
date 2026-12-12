import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { apiError, json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/desk/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/desk/:id", async (s) => {
          const item = await (await hubStub(s.userId)).getDeskItem(params.id);
          return item ? json(item) : apiError("not_found", "Not found");
        }),
    },
  },
});
