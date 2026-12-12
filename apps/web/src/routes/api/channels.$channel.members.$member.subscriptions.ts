import { SetSubscriptionsInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { setSubscriptions } from "#/server/surfaces";

export const Route = createFileRoute("/api/channels/$channel/members/$member/subscriptions")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PUT: ({ request, params }) =>
        withUser(request, "/api/channels/:channel/members/:member/subscriptions", async (s) => {
          const input = await parseBody(request, SetSubscriptionsInput);
          if (input instanceof Response) return input;
          return json(await setSubscriptions(s.userId, params.channel, params.member, input.subscriptions));
        }),
    },
  },
});
