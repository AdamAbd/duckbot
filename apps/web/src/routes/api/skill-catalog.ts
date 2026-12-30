import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { listCatalog } from "#/server/skill-catalog";

export const Route = createFileRoute("/api/skill-catalog")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/skill-catalog", async () => {
          const response = json(await listCatalog());
          response.headers.set("Cache-Control", "private, no-store");
          return response;
        }),
    },
  },
});
