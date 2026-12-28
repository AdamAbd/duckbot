import { waitUntil } from "cloudflare:workers";
import { readModelCatalog } from "@duckbot/harness";
import { createFileRoute } from "@tanstack/react-router";
import { env } from "#/server/env";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/settings/models/catalog")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/settings/models/catalog", async () => json(await readModelCatalog(env, waitUntil))),
    },
  },
});
