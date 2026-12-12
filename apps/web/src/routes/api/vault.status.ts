import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/vault/status")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/vault/status", async (s) => json(await (await hubStub(s.userId)).vaultStatus())),
    },
  },
});
