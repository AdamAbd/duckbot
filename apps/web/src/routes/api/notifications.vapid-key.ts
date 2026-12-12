import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/notifications/vapid-key")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/notifications/vapid-key", async (s) => {
          return json({ publicKey: await (await hubStub(s.userId)).vapidPublicKey() });
        }),
    },
  },
});
