import { AddCustomProviderInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, readableProviders, withUser } from "#/server/http";

export const Route = createFileRoute("/api/settings/custom-providers")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) =>
        withUser(request, "/api/settings/custom-providers", async (s) => {
          const input = await parseBody(request, AddCustomProviderInput);
          if (input instanceof Response) return input;
          const { vendors, ...result } = {
            vendors: undefined,
            ...(await (await hubStub(s.userId)).addCustomProvider(input)),
          };
          return json(vendors ? { ...result, vendors: readableProviders(request, vendors) } : result);
        }),
    },
  },
});
