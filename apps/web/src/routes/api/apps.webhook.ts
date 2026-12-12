import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { env } from "#/server/env";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/apps/webhook")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/apps/webhook", async (s) => {
          const { hookId } = await (await hubStub(s.userId)).ensureWebhookHook();
          const origin = (env.PUBLIC_URL || new URL(request.url).origin).replace(/\/$/, "");
          return json({ url: `${origin}/api/webhooks/composio/${hookId}` });
        }),
    },
  },
});
