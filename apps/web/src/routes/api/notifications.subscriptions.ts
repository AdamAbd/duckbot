import { createFileRoute } from "@tanstack/react-router";
import { PushSubscriptionInput, RemovePushSubscriptionInput } from "@duckbot/domain";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/notifications/subscriptions")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) =>
        withUser(request, "/api/notifications/subscriptions", async (s) => {
          const input = await parseBody(request, PushSubscriptionInput);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).savePushSubscription(input, s.sessionId));
        }),
      DELETE: ({ request }) =>
        withUser(request, "/api/notifications/subscriptions", async (s) => {
          const input = await parseBody(request, RemovePushSubscriptionInput);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).removePushSubscription(input.endpoint));
        }),
    },
  },
});
