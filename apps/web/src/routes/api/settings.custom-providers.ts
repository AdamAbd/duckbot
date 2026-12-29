import { AddCustomProviderInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { connectionAnswer, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/settings/custom-providers")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) =>
        withUser(request, "/api/settings/custom-providers", async (s) => {
          const input = await parseBody(request, AddCustomProviderInput);
          if (input instanceof Response) return input;
          return connectionAnswer(request, await (await hubStub(s.userId)).addCustomProvider(input));
        }),
    },
  },
});
