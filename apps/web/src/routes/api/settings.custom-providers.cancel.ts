import { CancelCustomProviderInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/settings/custom-providers/cancel")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) =>
        withUser(request, "/api/settings/custom-providers/cancel", async (s) => {
          const input = await parseBody(request, CancelCustomProviderInput);
          if (input instanceof Response) return input;
          return json({ cancelled: await (await hubStub(s.userId)).cancelCustomProvider(input.attempt) });
        }),
    },
  },
});
