import { InfisicalConfigInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

/** Infisical (Vault v2). The client secret is write-only: sealed in the UserHub, never echoed. */
export const Route = createFileRoute("/api/vault/infisical")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PUT: ({ request }) =>
        withUser(request, "/api/vault/infisical", async (s) => {
          const input = await parseBody(request, InfisicalConfigInput);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).connectInfisical(input));
        }),
      DELETE: ({ request }) =>
        withUser(request, "/api/vault/infisical", async (s) =>
          json(await (await hubStub(s.userId)).disconnectInfisical()),
        ),
    },
  },
});
